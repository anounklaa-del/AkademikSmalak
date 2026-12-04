import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  authEmailToUsername,
  db,
  googleProvider,
  handleFirestoreError,
  isPermissionDeniedError,
  isSyntheticUsernameEmail,
  OperationType,
  provisionAuth,
  usernameToAuthEmail,
} from './firebase.ts';
import { deriveGradeLevel, ensureAdminSeeded } from './firebaseCsvSeed.ts';
import type {
  AcademicYear,
  AttendanceRow,
  AttitudeNote,
  CalendarEvent,
  ClassItem,
  CurriculumDoc,
  CurriculumDocType,
  DashboardData,
  EffectiveWeek,
  ExamBlueprint,
  GradeRow,
  JournalActivityType,
  LabDamageLog,
  LabGuide,
  LabInventoryItem,
  LabRule,
  LabSchedule,
  LearningMaterial,
  PendingTask,
  QuestionItem,
  RubricItem,
  Student,
  StudentAttendanceRecap,
  Subject,
  TeacherDocument,
  TeachingJournal,
  TeachingSchedule,
  User,
} from '../types.ts';

const JOURNAL_ACTIVITY_TYPES: JournalActivityType[] = [
  'Jurnal Mengajar',
  'Rapat Bulanan',
  'Kegiatan Pelatihan',
  'MGMP',
  'Dinas Luar',
];

function normalizeJournalActivityType(val: unknown): JournalActivityType {
  if (typeof val === 'string') {
    const found = JOURNAL_ACTIVITY_TYPES.find((t) => t === val.trim());
    if (found) return found;
  }
  return 'Jurnal Mengajar';
}

export interface AuthSessionPayload {
  token: string;
  user: User;
  activeYear?: AcademicYear;
  classes: ClassItem[];
}

interface SessionContext {
  uid: string;
  email: string;
  role: 'admin' | 'guru';
  teacherDocId: string;
  user: User;
  activeYear?: AcademicYear;
  classes: ClassItem[];
}

let cachedContext: SessionContext | null = null;
let sessionPromise: Promise<AuthSessionPayload | null> | null = null;
let sessionPromiseUid: string | null = null;

function asCleanStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function nextNumericId(): number {
  return Date.now() * 100 + Math.floor(Math.random() * 100);
}

function safeIdPart(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function timestampToIso(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export function computeGradeMetrics(
  f1: number,
  f2: number,
  f3: number,
  slm: number,
  sas: number,
  kktp: number,
  studentName: string,
  subjectName: string
) {
  const avgFormatif = (Number(f1) + Number(f2) + Number(f3)) / 3;
  const finalScore = Math.round((avgFormatif * 0.4 + Number(slm) * 0.3 + Number(sas) * 0.3) * 10) / 10;
  let predicate = 'D';
  if (finalScore >= 90) predicate = 'A';
  else if (finalScore >= 80) predicate = 'B';
  else if (finalScore >= kktp) predicate = 'C';

  let status: 'Tuntas' | 'Remedial' | 'Pengayaan' = 'Tuntas';
  if (finalScore < kktp) status = 'Remedial';
  else if (finalScore >= 88) status = 'Pengayaan';

  const desc =
    status === 'Pengayaan'
      ? `${studentName} menunjukkan penguasaan sangat baik pada mata pelajaran ${subjectName} dengan capaian nilai ${finalScore}. Disarankan mengikuti program pengayaan pendalaman materi.`
      : status === 'Tuntas'
      ? `${studentName} telah mencapai ketuntasan belajar pada mata pelajaran ${subjectName} (nilai ${finalScore}, KKM ${kktp}) dan mampu menerapkan konsep inti dengan baik.`
      : `${studentName} masih memerlukan pendampingan dan program remedial pada mata pelajaran ${subjectName} (nilai ${finalScore} di bawah KKM ${kktp}) terutama pada pemahaman konsep dasar.`;

  return { finalScore, predicate, status, reportDescription: desc };
}

function mapYearDoc(d: QueryDocumentSnapshot<DocumentData>): AcademicYear {
  const data = d.data();
  return {
    id: Number(data.numericId || 0),
    name: String(data.name || ''),
    semester: data.semester === 'Genap' ? 'Genap' : 'Ganjil',
    is_active: data.isActive ? 1 : 0,
    start_date: String(data.startDate || ''),
    end_date: String(data.endDate || ''),
  };
}

function mapSubjectDoc(d: QueryDocumentSnapshot<DocumentData>): Subject {
  const data = d.data();
  return {
    id: Number(data.numericId || 0),
    code: String(data.code || ''),
    name: String(data.name || ''),
    accent_color: String(data.accentColor || '#059669'),
    has_lab: data.hasLab ? 1 : 0,
  };
}

function isVerifiedBootstrapAdmin(): boolean {
  const fbUser = auth.currentUser;
  return Boolean(
    fbUser &&
      fbUser.emailVerified === true &&
      (fbUser.email || '').trim().toLowerCase() === ADMIN_BOOTSTRAP_EMAIL
  );
}

async function getAdminUidsFromMeta(fallbackUid?: string): Promise<string[]> {
  const set = new Set<string>();
  if (fallbackUid) set.add(fallbackUid);
  try {
    const metaSnap = await getDoc(doc(db, 'schoolMeta', 'seed'));
    if (metaSnap.exists()) {
      const list = metaSnap.data()?.adminUids;
      if (Array.isArray(list)) {
        for (const u of list) {
          const s = String(u || '').trim();
          if (s) set.add(s);
        }
      }
    }
  } catch {
    // ignore if meta does not exist yet
  }
  return Array.from(set).sort();
}

async function listCollectionForAdmin(colName: string, ctx: SessionContext, scopeField: 'adminUids' | 'memberUids') {
  if (isVerifiedBootstrapAdmin()) {
    return await getDocs(collection(db, colName));
  }
  return await getDocs(query(collection(db, colName), where(scopeField, 'array-contains', ctx.uid)));
}

function mapFirebaseAuthError(err: unknown, fallbackMessage: string): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'Metode login Email/Password belum diaktifkan di Firebase Console. Buka Firebase Console → Authentication → Sign-in method → aktifkan Email/Password.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Username/email atau kata sandi salah. Periksa kembali penulisan akun Anda.';
  }
  if (code === 'auth/invalid-email') {
    return 'Format username atau email tidak valid. Gunakan huruf, angka, titik, atau garis bawah.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Username atau email tersebut sudah terdaftar di sistem autentikasi.';
  }
  if (code === 'auth/weak-password') {
    return 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Terlalu banyak percobaan login gagal. Tunggu beberapa menit lalu coba lagi.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Demi keamanan, silakan keluar dan masuk ulang terlebih dahulu sebelum mengubah kata sandi.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Domain aplikasi belum terdaftar di Firebase Authorized Domains. Tambahkan domain Anda di Firebase Console → Authentication → Settings → Authorized domains.';
  }
  return err instanceof Error ? err.message : fallbackMessage;
}

async function resolveSessionInternal(): Promise<AuthSessionPayload | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    cachedContext = null;
    return null;
  }

  const uid = fbUser.uid;
  const email = fbUser.email.trim().toLowerCase();
  const bootstrapVerified =
    fbUser.emailVerified === true && email === ADMIN_BOOTSTRAP_EMAIL;

  // 1. Bootstrapped Admin or existing Admin document
  let isAdminUser = bootstrapVerified;
  let adminData: DocumentData | null = null;

  if (bootstrapVerified) {
    await ensureAdminSeeded(uid, email, fbUser.displayName);
    try {
      const snap = await getDoc(doc(db, 'admins', uid));
      adminData = snap.exists() ? snap.data() : null;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `admins/${uid}`);
    }
  } else {
    try {
      const snap = await getDoc(doc(db, 'admins', uid));
      if (snap.exists()) {
        isAdminUser = true;
        adminData = snap.data();
        await ensureAdminSeeded(uid, email, String(adminData?.name || fbUser.displayName || ''));
      }
    } catch {
      // Not an admin, proceed to teacher lookup
    }
  }

  if (isAdminUser) {
    if (bootstrapVerified) {
      // Ensure legacy pre-username/UID records are backfilled cleanly
      try {
        const metaSnap = await getDoc(doc(db, 'schoolMeta', 'seed'));
        const mAdminUids = Array.isArray(metaSnap.data()?.adminUids) ? metaSnap.data()?.adminUids : [];
        if (metaSnap.exists() && !mAdminUids.includes(uid)) {
          await syncAllMemberAndClassAccess(uid);
        }
      } catch {
        // ignore backfill error on bootstrap read
      }
    }

    let activeYear: AcademicYear | undefined;
    try {
      const ySnap = bootstrapVerified
        ? await getDocs(collection(db, 'academicYears'))
        : await getDocs(query(collection(db, 'academicYears'), where('memberUids', 'array-contains', uid)));
      const years = ySnap.docs.map(mapYearDoc);
      activeYear = years.find((y) => y.is_active === 1) || years[0];
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'academicYears');
    }

    const user: User = {
      id: 0,
      name: String(adminData?.name || fbUser.displayName || 'Admin SMA Negeri 1 Alalak'),
      username: authEmailToUsername(email),
      email,
      nip: String(adminData?.nip || 'ADM-SMAN1ALALAK'),
      role: 'admin',
      subject_id: null,
      subject_name: null,
      subject_code: null,
      accent_color: '#4F46E5',
      has_lab: false,
    };

    cachedContext = {
      uid,
      email,
      role: 'admin',
      teacherDocId: '',
      user,
      activeYear,
      classes: [],
    };

    return {
      token: uid,
      user,
      activeYear,
      classes: [],
    };
  }

  // 2. Teacher lookup via userBindings/{uid}, authUid, or verified email (Google fallback)
  let tDoc: QueryDocumentSnapshot<DocumentData> | null = null;
  let tData: DocumentData | null = null;

  try {
    const bindingSnap = await getDoc(doc(db, 'userBindings', uid));
    if (bindingSnap.exists() && bindingSnap.data()?.role === 'guru') {
      const teacherDocId = String(bindingSnap.data()?.teacherDocId || '');
      if (teacherDocId) {
        const directSnap = await getDoc(doc(db, 'teacherProfiles', teacherDocId));
        if (directSnap.exists()) {
          tDoc = directSnap as QueryDocumentSnapshot<DocumentData>;
          tData = directSnap.data();
        }
      }
    }
  } catch {
    // fallback to query below
  }

  if (!tDoc) {
    try {
      const uidSnap = await getDocs(query(collection(db, 'teacherProfiles'), where('authUid', '==', uid)));
      if (!uidSnap.empty) {
        tDoc = uidSnap.docs[0];
        tData = tDoc.data();
      } else if (fbUser.emailVerified) {
        const emailSnap = await getDocs(query(collection(db, 'teacherProfiles'), where('email', '==', email)));
        if (!emailSnap.empty) {
          tDoc = emailSnap.docs[0];
          tData = tDoc.data();
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'teacherProfiles');
    }
  }

  if (!tDoc || !tData) {
    cachedContext = null;
    await signOut(auth);
    throw new Error(
      `Akun (${authEmailToUsername(email)}) belum terdaftar di Data Guru atau telah dihapus oleh Admin Sekolah.`
    );
  }

  if (tData.isActive !== true) {
    cachedContext = null;
    await signOut(auth);
    throw new Error('Akun guru Anda sedang dinonaktifkan oleh Admin Sekolah.');
  }

  // Bind authUid on first verified Google sign-in if empty
  if (!tData.authUid && fbUser.emailVerified) {
    try {
      await updateDoc(doc(db, 'teacherProfiles', tDoc.id), {
        authUid: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacherProfiles/${tDoc.id}`);
    }
  }

  // Upsert /userBindings/{uid} (Admin normally creates it for Email/Password accounts; verified Google users self-bind)
  try {
    const bindingRef = doc(db, 'userBindings', uid);
    const bindingSnap = await getDoc(bindingRef);
    if (!bindingSnap.exists() && fbUser.emailVerified) {
      await setDoc(bindingRef, {
        uid,
        email,
        role: 'guru',
        teacherDocId: tDoc.id,
        numericTeacherId: Number(tData.numericId || 1),
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `userBindings/${uid}`);
  }

  // Load academic year + assigned classes + student counts (prefer UID arrays, fallback to verified email)
  let activeYear: AcademicYear | undefined;
  let classes: ClassItem[] = [];
  let subjectInfo: Subject | undefined;

  try {
    const [ySnap, sSnap, cSnap, stSnap] = await Promise.all([
      getDocs(query(collection(db, 'academicYears'), where('memberUids', 'array-contains', uid))),
      getDocs(query(collection(db, 'subjects'), where('memberUids', 'array-contains', uid))),
      getDocs(query(collection(db, 'classes'), where('teacherUids', 'array-contains', uid))),
      getDocs(query(collection(db, 'students'), where('teacherUids', 'array-contains', uid))),
    ]);

    let finalYearsDocs = ySnap.docs;
    let finalSubjectsDocs = sSnap.docs;
    let finalClassesDocs = cSnap.docs;
    let finalStudentsDocs = stSnap.docs;

    if (fbUser.emailVerified && finalYearsDocs.length === 0) {
      const [yE, sE, cE, stE] = await Promise.all([
        getDocs(query(collection(db, 'academicYears'), where('memberEmails', 'array-contains', email))),
        getDocs(query(collection(db, 'subjects'), where('memberEmails', 'array-contains', email))),
        getDocs(query(collection(db, 'classes'), where('teacherEmails', 'array-contains', email))),
        getDocs(query(collection(db, 'students'), where('teacherEmails', 'array-contains', email))),
      ]);
      finalYearsDocs = yE.docs;
      finalSubjectsDocs = sE.docs;
      finalClassesDocs = cE.docs;
      finalStudentsDocs = stE.docs;
    }

    const years = finalYearsDocs.map(mapYearDoc);
    activeYear = years.find((y) => y.is_active === 1) || years[0];

    const subjects = finalSubjectsDocs.map(mapSubjectDoc);
    subjectInfo = subjects.find((s) => s.id === Number(tData?.subjectId));

    const studentCountByClass = new Map<number, number>();
    for (const d of finalStudentsDocs) {
      const cid = Number(d.data().classId || 0);
      studentCountByClass.set(cid, (studentCountByClass.get(cid) || 0) + 1);
    }

    classes = finalClassesDocs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.numericId || 0);
        return {
          id: cid,
          name: String(data.name || ''),
          grade_level: String(data.gradeLevel || ''),
          jurusan: String(data.jurusan || ''),
          academic_year_id: Number(data.academicYearId || 1),
          student_count: studentCountByClass.get(cid) || 0,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'classes');
  }

  const user: User = {
    id: Number(tData.numericId || 1),
    name: String(tData.name || fbUser.displayName || 'Guru'),
    username: String(tData.username || authEmailToUsername(email)),
    email,
    nip: String(tData.nip || ''),
    role: 'guru',
    subject_id: tData.subjectId ? Number(tData.subjectId) : null,
    subject_name: subjectInfo?.name || String(tData.subjectName || ''),
    subject_code: subjectInfo?.code || String(tData.subjectCode || ''),
    accent_color: subjectInfo?.accent_color || String(tData.accentColor || '#0D6EFD'),
    has_lab: subjectInfo ? Boolean(subjectInfo.has_lab) : Boolean(tData.hasLab),
  };

  cachedContext = {
    uid,
    email,
    role: 'guru',
    teacherDocId: tDoc.id,
    user,
    activeYear,
    classes,
  };

  return {
    token: uid,
    user,
    activeYear,
    classes,
  };
}

export async function resolveCurrentUserSession(forceRefresh = false): Promise<AuthSessionPayload | null> {
  const uid = auth.currentUser?.uid || null;
  if (!uid) {
    cachedContext = null;
    return null;
  }

  if (!forceRefresh && sessionPromise && sessionPromiseUid === uid) {
    return sessionPromise;
  }

  sessionPromiseUid = uid;
  sessionPromise = resolveSessionInternal().finally(() => {
    sessionPromise = null;
    sessionPromiseUid = null;
  });

  return sessionPromise;
}

export async function signInWithUsernameAndPassword(
  usernameOrEmail: string,
  password: string
): Promise<AuthSessionPayload> {
  const authEmail = usernameToAuthEmail(usernameOrEmail);
  if (!authEmail || !password) {
    throw new Error('Username dan kata sandi wajib diisi.');
  }

  try {
    await signInWithEmailAndPassword(auth, authEmail, password);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'Gagal masuk ke portal sekolah.'));
  }

  const session = await resolveCurrentUserSession(true);
  if (!session) {
    throw new Error('Gagal memverifikasi sesi pengguna.');
  }
  return session;
}

export async function setupFirstAdminAccount(params: {
  username: string;
  name: string;
  password: string;
}): Promise<AuthSessionPayload> {
  const cleanName = asCleanStr(params.name, 120) || 'Admin SMA Negeri 1 Alalak';
  const authEmail = usernameToAuthEmail(params.username);
  if (!authEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) {
    throw new Error('Username Admin tidak valid. Gunakan minimal 3 huruf/angka tanpa spasi.');
  }
  if (!params.password || params.password.length < 8) {
    throw new Error('Kata sandi Admin minimal 8 karakter.');
  }

  let createdUser: import('firebase/auth').User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(auth, authEmail, params.password);
    createdUser = cred.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'Gagal membuat akun Admin pertama.'));
  }

  try {
    await ensureAdminSeeded(createdUser.uid, authEmail, cleanName);
    const session = await resolveCurrentUserSession(true);
    if (!session) {
      throw new Error('Gagal memulai sesi Admin.');
    }
    return session;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (createdUser) {
      try {
        await deleteUser(createdUser);
      } catch {
        await signOut(auth).catch(() => {});
      }
    }
    if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
      throw new Error(
        'Portal sekolah sudah pernah diaktivasi sebelumnya. Silakan masuk menggunakan Username & Kata Sandi Admin yang sudah ada, atau klik "Masuk dengan Google (Admin)" lalu buat Username Admin di menu Pengaturan.'
      );
    }
    throw err instanceof Error ? err : new Error(msg);
  }
}

export async function provisionAdminPasswordLogin(params: {
  username: string;
  password: string;
}): Promise<{ username: string; email: string }> {
  const ctx = await requireSession('admin');
  const authEmail = usernameToAuthEmail(params.username);
  if (!authEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) {
    throw new Error('Username Admin tidak valid. Gunakan huruf, angka, titik, atau garis bawah.');
  }
  if (!params.password || params.password.length < 8) {
    throw new Error('Kata sandi Admin minimal 8 karakter.');
  }

  let createdUid = '';
  let provUser: import('firebase/auth').User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(provisionAuth, authEmail, params.password);
    provUser = cred.user;
    createdUid = cred.user.uid;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'Gagal membuat akses login Admin.'));
  }

  try {
    await setDoc(doc(db, 'admins', createdUid), {
      uid: createdUid,
      email: authEmail,
      name: ctx.user.name,
      nip: ctx.user.nip || 'ADM-SMAN1ALALAK',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'userBindings', createdUid), {
      uid: createdUid,
      email: authEmail,
      role: 'admin',
      teacherDocId: '',
      numericTeacherId: 0,
      isActive: true,
      updatedAt: serverTimestamp(),
    });

    await syncAllMemberAndClassAccess(ctx.uid, [ctx.uid, createdUid]);
  } catch (err) {
    if (provUser) {
      await deleteUser(provUser).catch(() => {});
    }
    handleFirestoreError(err, OperationType.WRITE, `admins/${createdUid}`);
  } finally {
    await signOut(provisionAuth).catch(() => {});
  }

  return { username: authEmailToUsername(authEmail), email: authEmail };
}

export function hasPasswordSignInProvider(): boolean {
  const providers = auth.currentUser?.providerData || [];
  return providers.some((p) => p.providerId === 'password');
}

export async function changeCurrentPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Sesi akun tidak ditemukan. Silakan masuk kembali.');
  }
  if (!hasPasswordSignInProvider()) {
    throw new Error('Akun ini masuk dengan Google. Gunakan fitur pembuatan akses Username & Password.');
  }
  if (!currentPassword || !newPassword || newPassword.length < 8) {
    throw new Error('Kata sandi lama wajib diisi dan kata sandi baru minimal 8 karakter.');
  }

  try {
    const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
    await reauthenticateWithCredential(fbUser, credential);
    await updatePassword(fbUser, newPassword);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err, 'Gagal memperbarui kata sandi.'));
  }
}

export async function signInWithGooglePopup(): Promise<AuthSessionPayload> {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Jendela login Google ditutup sebelum selesai.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Popup login diblokir oleh browser. Izinkan popup untuk melanjutkan.');
    }
    throw new Error(mapFirebaseAuthError(err, 'Gagal masuk dengan Google.'));
  }

  const session = await resolveCurrentUserSession(true);
  if (!session) {
    throw new Error('Gagal memverifikasi sesi akun Google.');
  }
  return session;
}

export async function signOutFirebase(): Promise<void> {
  cachedContext = null;
  await signOut(auth);
}

export function getActiveSessionContext(): SessionContext | null {
  return cachedContext;
}

async function requireSession(role?: 'admin' | 'guru'): Promise<SessionContext> {
  if (!auth.currentUser) {
    throw new Error('Sesi tidak ditemukan. Silakan masuk kembali.');
  }
  if (!cachedContext || cachedContext.uid !== auth.currentUser.uid) {
    await resolveCurrentUserSession(true);
  }
  if (!cachedContext) {
    throw new Error('Sesi akun Anda tidak valid.');
  }
  if (role && cachedContext.role !== role) {
    throw new Error(
      role === 'admin'
        ? 'Akses khusus Admin Sekolah.'
        : 'Akses ditolak. Fitur ini khusus untuk akun Guru.'
    );
  }
  return cachedContext;
}

function requireLab(ctx: SessionContext): void {
  if (ctx.role !== 'guru' || !ctx.user.has_lab) {
    throw new Error('Akses ditolak. Fitur Laboratorium hanya aktif untuk mata pelajaran praktikum.');
  }
}

function teacherOwnsClass(ctx: SessionContext, classId: number): boolean {
  return ctx.classes.some((c) => c.id === classId);
}

async function getTeacherOwnedDocs(colName: string, uid: string) {
  try {
    return await getDocs(query(collection(db, colName), where('ownerUid', '==', uid)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function getTeacherClassStudents(ctx: SessionContext, classId?: number): Promise<Student[]> {
  try {
    let snap = await getDocs(
      query(collection(db, 'students'), where('teacherUids', 'array-contains', ctx.uid))
    );
    if (snap.empty && auth.currentUser?.emailVerified) {
      snap = await getDocs(
        query(collection(db, 'students'), where('teacherEmails', 'array-contains', ctx.email))
      );
    }
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          nis: String(data.nis || ''),
          name: String(data.name || ''),
          gender: data.gender === 'P' ? ('P' as const) : ('L' as const),
          class_id: Number(data.classId || 0),
          class_name: String(data.className || ''),
          class_jurusan: String(data.classJurusan || ''),
        };
      })
      .filter((s) => (classId ? s.class_id === classId : true))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students');
  }
}

async function getFileNameMap(uid: string): Promise<Map<number, string>> {
  const snap = await getTeacherOwnedDocs('uploadedFiles', uid);
  const map = new Map<number, string>();
  for (const d of snap.docs) {
    const data = d.data();
    if (data.numericId) {
      map.set(Number(data.numericId), String(data.originalName || ''));
    }
  }
  return map;
}

// =========================================================================
// IMAGE COMPRESSION & CLIENT FILE STORAGE IN FIRESTORE (/uploadedFiles)
// =========================================================================
async function compressImageFile(file: File): Promise<{
  base64: string;
  mimeType: string;
  sizeBytes: number;
  name: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Berkas gambar tidak valid.'));
    image.src = dataUrl;
  });

  const maxDim = 1024;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx2d = canvas.getContext('2d');
  if (!ctx2d) throw new Error('Browser tidak mendukung kompresi gambar.');
  ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);

  let quality = 0.78;
  let resultUrl = canvas.toDataURL('image/jpeg', quality);
  let base64 = resultUrl.split(',')[1] || '';

  while (base64.length > 820000 && quality > 0.35) {
    quality -= 0.12;
    resultUrl = canvas.toDataURL('image/jpeg', quality);
    base64 = resultUrl.split(',')[1] || '';
  }

  const approxBytes = Math.min(699000, Math.max(1, Math.floor((base64.length * 3) / 4)));
  const cleanName = file.name.replace(/\.[^.]+$/, '') + '.jpg';

  return {
    base64,
    mimeType: 'image/jpeg',
    sizeBytes: approxBytes,
    name: cleanName.slice(0, 200),
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

export async function uploadFileToFirestore(file: File): Promise<{
  id: number;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}> {
  const ctx = await requireSession('guru');

  let originalName = file.name.slice(0, 200) || 'berkas';
  let mimeType = (file.type || 'application/octet-stream').slice(0, 120);
  let sizeBytes = file.size;
  let dataBase64 = '';

  if (mimeType.startsWith('image/')) {
    const compressed = await compressImageFile(file);
    originalName = compressed.name;
    mimeType = compressed.mimeType;
    sizeBytes = compressed.sizeBytes;
    dataBase64 = compressed.base64;
  } else {
    if (file.size > 600_000) {
      throw new Error(
        'Ukuran berkas maksimal 600 KB untuk penyimpanan cloud gratis. Kompres PDF/dokumen terlebih dahulu atau gunakan fitur Tautan.'
      );
    }
    const buf = await file.arrayBuffer();
    dataBase64 = arrayBufferToBase64(buf);
    if (dataBase64.length > 890_000 || sizeBytes <= 0) {
      throw new Error('Berkas terlalu besar atau kosong.');
    }
  }

  const numericId = nextNumericId();
  const fileDocId = `file_${numericId}`;
  try {
    await setDoc(doc(db, 'uploadedFiles', fileDocId), {
      numericId,
      ownerUid: ctx.uid,
      originalName,
      mimeType,
      sizeBytes,
      dataBase64,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `uploadedFiles/${fileDocId}`);
  }

  return {
    id: numericId,
    original_name: originalName,
    mime_type: mimeType,
    size_bytes: sizeBytes,
  };
}

async function fetchFileDocByNumericId(fileId: number, ctx: SessionContext) {
  let snap;
  try {
    snap = await getDoc(doc(db, 'uploadedFiles', `file_${fileId}`));
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.GET, `uploadedFiles/file_${fileId}`);
    }
    throw err;
  }
  if (!snap.exists()) {
    throw new Error('Berkas tidak ditemukan.');
  }
  const data = snap.data();
  if (data.ownerUid !== ctx.uid) {
    throw new Error('Anda tidak memiliki izin mengakses berkas milik guru lain.');
  }
  return data;
}

export async function downloadFileFromFirestore(fileId: number, filename?: string): Promise<void> {
  const ctx = await requireSession();
  const data = await fetchFileDocByNumericId(fileId, ctx);
  const blob = base64ToBlob(String(data.dataBase64 || ''), String(data.mimeType || 'application/octet-stream'));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || String(data.originalName || `berkas-${fileId}`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchFilePreviewUrlFromFirestore(fileId: number): Promise<string> {
  const ctx = await requireSession();
  const data = await fetchFileDocByNumericId(fileId, ctx);
  const blob = base64ToBlob(String(data.dataBase64 || ''), String(data.mimeType || 'image/jpeg'));
  return URL.createObjectURL(blob);
}

export async function fetchFileDataFromFirestore(fileId: number): Promise<{
  dataBase64: string;
  mimeType: string;
  originalName: string;
}> {
  const ctx = await requireSession();
  const data = await fetchFileDocByNumericId(fileId, ctx);
  return {
    dataBase64: String(data.dataBase64 || ''),
    mimeType: String(data.mimeType || 'image/jpeg'),
    originalName: String(data.originalName || `berkas-${fileId}`),
  };
}

// =========================================================================
// ADMIN EMAIL ACCESS SYNCHRONIZATION
// =========================================================================
async function commitChunkedUpdates(
  updates: Array<{ col: string; id: string; data: Record<string, unknown> }>
): Promise<void> {
  for (let i = 0; i < updates.length; i += 400) {
    const chunk = updates.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const u of chunk) {
      batch.update(doc(db, u.col, u.id), u.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, chunk[0]?.col || 'sync');
    }
  }
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function syncAllMemberAndClassAccess(
  currentAdminUid?: string,
  extraAdminUids: string[] = []
): Promise<void> {
  const bootstrapAdmin = isVerifiedBootstrapAdmin();
  const effectiveUid = currentAdminUid || auth.currentUser?.uid || '';
  const adminUids = Array.from(
    new Set([...(await getAdminUidsFromMeta(effectiveUid)), ...extraAdminUids].filter(Boolean))
  ).sort();

  const fetchScoped = (colName: string, field: 'adminUids' | 'memberUids') =>
    bootstrapAdmin
      ? getDocs(collection(db, colName))
      : getDocs(query(collection(db, colName), where(field, 'array-contains', effectiveUid)));

  const [teachersSnap, yearsSnap, subjectsSnap, classesSnap, studentsSnap] = await Promise.all([
    fetchScoped('teacherProfiles', 'adminUids'),
    fetchScoped('academicYears', 'memberUids'),
    fetchScoped('subjects', 'memberUids'),
    fetchScoped('classes', 'adminUids'),
    fetchScoped('students', 'adminUids'),
  ]);

  const activeTeachers = teachersSnap.docs
    .map((d) => d.data())
    .filter((t) => t.isActive === true);

  const memberEmails = Array.from(
    new Set(activeTeachers.map((t) => String(t.email || '').trim().toLowerCase()).filter(Boolean))
  ).sort();

  const teacherMemberUids = activeTeachers
    .map((t) => String(t.authUid || '').trim())
    .filter(Boolean);
  const memberUids = Array.from(new Set([...adminUids, ...teacherMemberUids])).sort();

  const emailsByClassId = new Map<number, string[]>();
  const uidsByClassId = new Map<number, string[]>();
  for (const t of activeTeachers) {
    const email = String(t.email || '').trim().toLowerCase();
    const tUid = String(t.authUid || '').trim();
    const cids = Array.isArray(t.classIds) ? t.classIds.map(Number) : [];
    for (const cid of cids) {
      if (email) {
        const list = emailsByClassId.get(cid) || [];
        if (!list.includes(email)) list.push(email);
        emailsByClassId.set(cid, list);
      }
      if (tUid) {
        const uList = uidsByClassId.get(cid) || [];
        if (!uList.includes(tUid)) uList.push(tUid);
        uidsByClassId.set(cid, uList);
      }
    }
  }
  for (const [cid, list] of emailsByClassId.entries()) {
    emailsByClassId.set(cid, list.sort());
  }
  for (const [cid, list] of uidsByClassId.entries()) {
    uidsByClassId.set(cid, list.sort());
  }

  const updates: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  for (const d of teachersSnap.docs) {
    const data = d.data();
    const curAdminUids = Array.isArray(data.adminUids) ? [...data.adminUids].map(String).sort() : [];
    const desiredUsername = String(data.username || authEmailToUsername(String(data.email || '')));
    if (!arraysEqual(curAdminUids, adminUids) || data.username !== desiredUsername) {
      updates.push({
        col: 'teacherProfiles',
        id: d.id,
        data: { adminUids, username: desiredUsername, updatedAt: serverTimestamp() },
      });
    }
  }

  for (const d of yearsSnap.docs) {
    const curEmails = Array.isArray(d.data().memberEmails) ? [...d.data().memberEmails].map(String).sort() : [];
    const curUids = Array.isArray(d.data().memberUids) ? [...d.data().memberUids].map(String).sort() : [];
    if (!arraysEqual(curEmails, memberEmails) || !arraysEqual(curUids, memberUids)) {
      updates.push({
        col: 'academicYears',
        id: d.id,
        data: { memberEmails, memberUids, updatedAt: serverTimestamp() },
      });
    }
  }

  for (const d of subjectsSnap.docs) {
    const curEmails = Array.isArray(d.data().memberEmails) ? [...d.data().memberEmails].map(String).sort() : [];
    const curUids = Array.isArray(d.data().memberUids) ? [...d.data().memberUids].map(String).sort() : [];
    if (!arraysEqual(curEmails, memberEmails) || !arraysEqual(curUids, memberUids)) {
      updates.push({
        col: 'subjects',
        id: d.id,
        data: { memberEmails, memberUids, updatedAt: serverTimestamp() },
      });
    }
  }

  for (const d of classesSnap.docs) {
    const cid = Number(d.data().numericId || 0);
    const desiredEmails = emailsByClassId.get(cid) || [];
    const desiredUids = uidsByClassId.get(cid) || [];
    const curEmails = Array.isArray(d.data().teacherEmails) ? [...d.data().teacherEmails].map(String).sort() : [];
    const curUids = Array.isArray(d.data().teacherUids) ? [...d.data().teacherUids].map(String).sort() : [];
    const curAdminUids = Array.isArray(d.data().adminUids) ? [...d.data().adminUids].map(String).sort() : [];
    if (
      !arraysEqual(curEmails, desiredEmails) ||
      !arraysEqual(curUids, desiredUids) ||
      !arraysEqual(curAdminUids, adminUids)
    ) {
      updates.push({
        col: 'classes',
        id: d.id,
        data: {
          teacherEmails: desiredEmails,
          teacherUids: desiredUids,
          adminUids,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  for (const d of studentsSnap.docs) {
    const cid = Number(d.data().classId || 0);
    const desiredEmails = emailsByClassId.get(cid) || [];
    const desiredUids = uidsByClassId.get(cid) || [];
    const curEmails = Array.isArray(d.data().teacherEmails) ? [...d.data().teacherEmails].map(String).sort() : [];
    const curUids = Array.isArray(d.data().teacherUids) ? [...d.data().teacherUids].map(String).sort() : [];
    const curAdminUids = Array.isArray(d.data().adminUids) ? [...d.data().adminUids].map(String).sort() : [];
    if (
      !arraysEqual(curEmails, desiredEmails) ||
      !arraysEqual(curUids, desiredUids) ||
      !arraysEqual(curAdminUids, adminUids)
    ) {
      updates.push({
        col: 'students',
        id: d.id,
        data: {
          teacherEmails: desiredEmails,
          teacherUids: desiredUids,
          adminUids,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  updates.push({
    col: 'schoolMeta',
    id: 'seed',
    data: { adminUids, memberEmails, memberUids, updatedAt: serverTimestamp() },
  });

  await commitChunkedUpdates(updates);
}

// =========================================================================
// DISPATCH ROUTER FOR ALL APPLICATION ENDPOINTS
// =========================================================================
export async function firebaseApiFetch<T = unknown>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const url = new URL(rawPath, 'https://app.local');
  const pathname = url.pathname;
  const searchParams = url.searchParams;
  const body =
    typeof options.body === 'string' && options.body.trim().length > 0
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  // -----------------------------------------------------------------------
  // AUTH & PROFILE
  // -----------------------------------------------------------------------
  if (pathname === '/auth/me' && method === 'GET') {
    const session = await resolveCurrentUserSession(true);
    if (!session) throw new Error('Sesi tidak aktif.');
    return { user: session.user, activeYear: session.activeYear, classes: session.classes } as T;
  }

  if (pathname === '/auth/logout' && method === 'POST') {
    await signOutFirebase();
    return { ok: true } as T;
  }

  if (pathname === '/auth/profile' && method === 'PUT') {
    const ctx = await requireSession('admin');
    const name = asCleanStr(body.name, 120);
    const nip = asCleanStr(body.nip, 40);
    if (!name) throw new Error('Nama akun wajib diisi.');
    try {
      await updateDoc(doc(db, 'admins', ctx.uid), {
        name,
        nip,
        updatedAt: serverTimestamp(),
      });
      await resolveCurrentUserSession(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admins/${ctx.uid}`);
    }
    return { ok: true } as T;
  }

  // -----------------------------------------------------------------------
  // STUDENTS & CLASSES (STRICT TEACHER ISOLATION)
  // -----------------------------------------------------------------------
  if (pathname === '/my-classes' && method === 'GET') {
    const ctx = await requireSession('guru');
    return { classes: ctx.classes } as T;
  }

  if (pathname === '/students' && method === 'GET') {
    const ctx = await requireSession();
    const classId = Number(searchParams.get('class_id') || 0);
    if (!classId) throw new Error('Parameter class_id wajib diisi.');
    if (ctx.role === 'guru' && !teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Kelas ini bukan bagian dari kelas yang Anda ampu.');
    }
    if (ctx.role === 'admin') {
      try {
        const snap = await listCollectionForAdmin('students', ctx, 'adminUids');
        const students = snap.docs
          .filter((d) => Number(d.data().classId || 0) === classId)
          .map((d) => ({
            id: Number(d.data().numericId || 0),
            nis: String(d.data().nis || ''),
            name: String(d.data().name || ''),
            gender: d.data().gender === 'P' ? ('P' as const) : ('L' as const),
            class_id: Number(d.data().classId || 0),
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return { students } as T;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'students');
      }
    }
    const students = await getTeacherClassStudents(ctx, classId);
    return { students } as T;
  }

  // -----------------------------------------------------------------------
  // DASHBOARD
  // -----------------------------------------------------------------------
  if (pathname === '/dashboard' && method === 'GET') {
    const ctx = await requireSession();

    if (ctx.role === 'admin') {
      try {
        const [tSnap, sSnap, cSnap, stSnap, ySnap] = await Promise.all([
          listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
          listCollectionForAdmin('subjects', ctx, 'memberUids'),
          listCollectionForAdmin('classes', ctx, 'adminUids'),
          listCollectionForAdmin('students', ctx, 'adminUids'),
          listCollectionForAdmin('academicYears', ctx, 'memberUids'),
        ]);
        const years = ySnap.docs.map(mapYearDoc);
        const activeYear = years.find((y) => y.is_active === 1) || years[0];
        return {
          role: 'admin',
          activeYear,
          counts: {
            teachers: tSnap.size,
            subjects: sSnap.size,
            classes: cSnap.size,
            students: stSnap.size,
          },
        } as T;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'dashboard');
      }
    }

    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const weekday = today.getDay() === 0 ? 1 : today.getDay();
    const yearId = ctx.activeYear?.id ?? 1;

    const [schSnap, currSnap, docSnap, jrnSnap, attSnap, grdSnap, students] = await Promise.all([
      getTeacherOwnedDocs('teachingSchedules', ctx.uid),
      getTeacherOwnedDocs('curriculumDocs', ctx.uid),
      getTeacherOwnedDocs('teacherDocuments', ctx.uid),
      getTeacherOwnedDocs('teachingJournals', ctx.uid),
      getTeacherOwnedDocs('attendances', ctx.uid),
      getTeacherOwnedDocs('grades', ctx.uid),
      getTeacherClassStudents(ctx),
    ]);

    const classNameById = new Map(ctx.classes.map((c) => [c.id, c.name]));

    const todaySchedules: TeachingSchedule[] = schSnap.docs
      .map((d) => d.data())
      .filter((d) => Number(d.dayOfWeek) === weekday)
      .map((d) => ({
        id: Number(d.numericId || 0),
        class_id: Number(d.classId || 0),
        class_name: classNameById.get(Number(d.classId)) || String(d.className || ''),
        day_of_week: Number(d.dayOfWeek || 1),
        period_label: String(d.periodLabel || ''),
        start_time: String(d.startTime || ''),
        end_time: String(d.endTime || ''),
        room: String(d.room || ''),
      }))
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

    const incompleteCurriculum = currSnap.docs
      .map((d) => d.data())
      .filter((d) => d.status !== 'Selesai')
      .sort((a, b) => String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31')));

    const incompleteDocs = docSnap.docs
      .map((d) => d.data())
      .filter((d) => d.status !== 'Lengkap')
      .sort((a, b) => String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31')));

    const pendingTasks: PendingTask[] = [
      ...incompleteCurriculum.map((c) => ({
        id: `curr-${c.numericId}`,
        module: 'perencanaan' as const,
        category: String(c.docType || ''),
        title: String(c.title || ''),
        status: String(c.status || ''),
        due_date: String(c.dueDate || ''),
      })),
      ...incompleteDocs.map((d) => ({
        id: `doc-${d.numericId}`,
        module: 'dokumen' as const,
        category: String(d.category || ''),
        title: String(d.title || ''),
        status: String(d.status || ''),
        due_date: String(d.dueDate || ''),
      })),
    ];

    const attDocs = attSnap.docs.map((d) => d.data());
    const attendanceByClass = ctx.classes.map((c) => {
      const classAtt = attDocs.filter((a) => Number(a.classId) === c.id);
      return {
        class_id: c.id,
        class_name: c.name,
        hadir: classAtt.filter((a) => a.status === 'H').length,
        izin: classAtt.filter((a) => a.status === 'I').length,
        sakit: classAtt.filter((a) => a.status === 'S').length,
        alpa: classAtt.filter((a) => a.status === 'A').length,
        total: classAtt.length,
      };
    });

    const grdDocs = grdSnap.docs.map((d) => d.data()).filter((g) => Number(g.academicYearId) === yearId);
    const gradesByClass = ctx.classes.map((c) => {
      const classGrd = grdDocs.filter((g) => Number(g.classId) === c.id);
      const total = classGrd.length;
      const avg_score =
        total > 0
          ? Math.round((classGrd.reduce((acc, g) => acc + Number(g.finalScore || 0), 0) / total) * 10) / 10
          : null;
      return {
        class_id: c.id,
        class_name: c.name,
        avg_score,
        pengayaan: classGrd.filter((g) => g.status === 'Pengayaan').length,
        tuntas: classGrd.filter((g) => g.status === 'Tuntas').length,
        remedial: classGrd.filter((g) => g.status === 'Remedial').length,
        total,
      };
    });

    const totalCurr = currSnap.size;
    const doneCurr = currSnap.docs.filter((d) => d.data().status === 'Selesai').length;
    const journalCount = jrnSnap.size;
    const gradeCount = grdDocs.length;
    const totalStudents = students.length;
    const totalDocs = docSnap.size;
    const doneDocs = docSnap.docs.filter((d) => d.data().status === 'Lengkap').length;

    const planningPct = totalCurr > 0 ? Math.round((doneCurr / totalCurr) * 100) : 0;
    const teachingPct = journalCount > 0 ? Math.min(100, journalCount * 25) : 0;
    const gradingPct = totalStudents > 0 ? Math.min(100, Math.round((gradeCount / totalStudents) * 100)) : 0;
    const docsPct = totalDocs > 0 ? Math.round((doneDocs / totalDocs) * 100) : 0;
    const overallCompleteness = Math.round((planningPct + teachingPct + gradingPct + docsPct) / 4);

    const totalAtt = attendanceByClass.reduce((acc, r) => acc + r.total, 0);
    const totalHadir = attendanceByClass.reduce((acc, r) => acc + r.hadir, 0);
    const attendanceRate = totalAtt > 0 ? Math.round((totalHadir / totalAtt) * 1000) / 10 : 100;

    const scoredClasses = gradesByClass.filter((g) => g.avg_score !== null);
    const overallAvgScore =
      scoredClasses.length > 0
        ? Math.round((scoredClasses.reduce((acc, g) => acc + Number(g.avg_score), 0) / scoredClasses.length) * 10) / 10
        : 0;

    return {
      role: 'guru',
      todayStr,
      activeYear: ctx.activeYear,
      todaySchedules,
      pendingTasks,
      attendanceByClass,
      gradesByClass,
      metrics: {
        todayScheduleCount: todaySchedules.length,
        attendanceRate,
        overallAvgScore,
        overallCompleteness,
        totalStudents,
        breakdown: { planningPct, teachingPct, gradingPct, docsPct },
      },
    } as DashboardData as T;
  }

  // -----------------------------------------------------------------------
  // PERENCANAAN PEMBELAJARAN (/planning/*)
  // -----------------------------------------------------------------------
  if (pathname === '/planning/overview' && method === 'GET') {
    const ctx = await requireSession('guru');
    const [calSnap, wkSnap, currSnap, fileMap] = await Promise.all([
      getTeacherOwnedDocs('academicCalendars', ctx.uid),
      getTeacherOwnedDocs('effectiveWeeks', ctx.uid),
      getTeacherOwnedDocs('curriculumDocs', ctx.uid),
      getFileNameMap(ctx.uid),
    ]);

    const calendars: CalendarEvent[] = calSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          title: String(data.title || ''),
          event_date: String(data.eventDate || ''),
          end_date: String(data.endDate || ''),
          category: (data.category || 'Kegiatan Sekolah') as CalendarEvent['category'],
          notes: String(data.notes || ''),
        };
      })
      .sort((a, b) => a.event_date.localeCompare(b.event_date));

    const effectiveWeeks: EffectiveWeek[] = wkSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          month_name: String(data.monthName || ''),
          total_weeks: Number(data.totalWeeks || 4),
          non_effective_weeks: Number(data.nonEffectiveWeeks || 0),
          effective_weeks: Number(data.effectiveWeeks || 4),
          hours_per_week: Number(data.hoursPerWeek || 4),
          notes: String(data.notes || ''),
        };
      })
      .sort((a, b) => a.id - b.id);

    const curriculumDocs: CurriculumDoc[] = currSnap.docs
      .map((d) => {
        const data = d.data();
        const fileId = data.fileId ? Number(data.fileId) : null;
        return {
          id: Number(data.numericId || 0),
          doc_type: (data.docType || 'MODUL_AJAR') as CurriculumDocType,
          class_level: String(data.classLevel || ''),
          title: String(data.title || ''),
          code: String(data.code || ''),
          content_json: JSON.stringify(data.content || {}),
          status: (data.status || 'Draf') as CurriculumDoc['status'],
          due_date: String(data.dueDate || ''),
          file_id: fileId,
          file_name: fileId ? fileMap.get(fileId) || String(data.fileName || '') || null : null,
          updated_at: timestampToIso(data.updatedAt),
        };
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);

    return { calendars, effectiveWeeks, curriculumDocs } as T;
  }

  if (pathname === '/planning/calendars' && method === 'POST') {
    const ctx = await requireSession('guru');
    const title = asCleanStr(body.title, 200);
    const eventDate = asCleanStr(body.event_date, 20);
    const endDate = asCleanStr(body.end_date, 20);
    const category = asCleanStr(body.category, 40);
    const notes = asCleanStr(body.notes, 500);
    if (!title || !eventDate || !['Efektif', 'Libur', 'Ujian', 'Kegiatan Sekolah'].includes(category)) {
      throw new Error('Judul, tanggal mulai, dan kategori kalender wajib diisi dengan benar.');
    }
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'academicCalendars', `cal_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        academicYearId: ctx.activeYear?.id ?? 1,
        title,
        eventDate,
        endDate,
        category,
        notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `academicCalendars/cal_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/planning/calendars/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `cal_${id}`;
    const snap = await getDoc(doc(db, 'academicCalendars', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Data kalender tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'academicCalendars', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `academicCalendars/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/planning/effective-weeks' && method === 'POST') {
    const ctx = await requireSession('guru');
    const monthName = asCleanStr(body.month_name, 40);
    const totalWeeks = Math.max(1, Math.min(10, Math.round(asNum(body.total_weeks, 4))));
    const nonEff = Math.max(0, Math.min(totalWeeks, Math.round(asNum(body.non_effective_weeks, 0))));
    const eff = totalWeeks - nonEff;
    const hoursPerWeek = Math.max(0, Math.min(40, Math.round(asNum(body.hours_per_week, 4))));
    const notes = asCleanStr(body.notes, 500);
    if (!monthName) throw new Error('Nama bulan wajib diisi.');

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'effectiveWeeks', `week_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        academicYearId: ctx.activeYear?.id ?? 1,
        monthName,
        totalWeeks,
        nonEffectiveWeeks: nonEff,
        effectiveWeeks: eff,
        hoursPerWeek,
        notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `effectiveWeeks/week_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/planning/effective-weeks/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `week_${id}`;
    const snap = await getDoc(doc(db, 'effectiveWeeks', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Data minggu efektif tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'effectiveWeeks', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `effectiveWeeks/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/planning/curriculum' && method === 'POST') {
    const ctx = await requireSession('guru');
    const docType = asCleanStr(body.doc_type, 30);
    const classLevel = asCleanStr(body.class_level, 40);
    const title = asCleanStr(body.title, 200);
    const code = asCleanStr(body.code, 40);
    const status = ['Selesai', 'Draf', 'Perlu Revisi'].includes(String(body.status))
      ? String(body.status)
      : 'Draf';
    const dueDate = asCleanStr(body.due_date, 20);
    const fileId = body.file_id ? Number(body.file_id) : null;
    const contentObj = typeof body.content === 'object' && body.content !== null ? body.content : {};

    if (!['CP', 'TP', 'ATP', 'PROTA', 'PROMES', 'MODUL_AJAR', 'KKTP'].includes(docType) || !title || !classLevel) {
      throw new Error('Jenis dokumen, kelas/fase, dan judul perangkat ajar wajib diisi.');
    }

    let fileName = '';
    if (fileId) {
      const f = await fetchFileDocByNumericId(fileId, ctx);
      fileName = String(f.originalName || '').slice(0, 200);
    }

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'curriculumDocs', `curr_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        academicYearId: ctx.activeYear?.id ?? 1,
        docType,
        classLevel,
        title,
        code,
        content: contentObj,
        status,
        dueDate,
        fileId,
        fileName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `curriculumDocs/curr_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/planning/curriculum/') && method === 'PUT') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `curr_${id}`;
    const snap = await getDoc(doc(db, 'curriculumDocs', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Perangkat ajar tidak ditemukan atau bukan milik Anda.');
    }
    const existingData = snap.data();

    const docType = asCleanStr(body.doc_type, 30) || String(existingData.docType || 'MODUL_AJAR');
    const classLevel = asCleanStr(body.class_level, 40);
    const title = asCleanStr(body.title, 200);
    const code = asCleanStr(body.code, 40);
    const status = ['Selesai', 'Draf', 'Perlu Revisi'].includes(String(body.status))
      ? String(body.status)
      : 'Draf';
    const dueDate = asCleanStr(body.due_date, 20);
    const reqFileId = body.file_id ? Number(body.file_id) : null;
    const finalFileId = reqFileId ?? (existingData.fileId ? Number(existingData.fileId) : null);
    let finalFileName = String(existingData.fileName || '');
    if (reqFileId && reqFileId !== existingData.fileId) {
      const f = await fetchFileDocByNumericId(reqFileId, ctx);
      finalFileName = String(f.originalName || '').slice(0, 200);
    }
    const contentObj = typeof body.content === 'object' && body.content !== null ? body.content : {};

    if (!title || !classLevel) {
      throw new Error('Kelas/fase dan judul wajib diisi.');
    }

    try {
      await updateDoc(doc(db, 'curriculumDocs', docId), {
        docType,
        classLevel,
        title,
        code,
        content: contentObj,
        status,
        dueDate,
        fileId: finalFileId,
        fileName: finalFileName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `curriculumDocs/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname.startsWith('/planning/curriculum/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `curr_${id}`;
    const snap = await getDoc(doc(db, 'curriculumDocs', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Perangkat ajar tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'curriculumDocs', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `curriculumDocs/${docId}`);
    }
    return { ok: true } as T;
  }

  // -----------------------------------------------------------------------
  // PELAKSANAAN MENGAJAR (/teaching/*)
  // -----------------------------------------------------------------------
  if (pathname === '/teaching/overview' && method === 'GET') {
    const ctx = await requireSession('guru');
    const [schSnap, jrnSnap, attNoteSnap, matSnap, attSnap, fileMap, allStudents] = await Promise.all([
      getTeacherOwnedDocs('teachingSchedules', ctx.uid),
      getTeacherOwnedDocs('teachingJournals', ctx.uid),
      getTeacherOwnedDocs('attitudeNotes', ctx.uid),
      getTeacherOwnedDocs('learningMaterials', ctx.uid),
      getTeacherOwnedDocs('attendances', ctx.uid),
      getFileNameMap(ctx.uid),
      getTeacherClassStudents(ctx),
    ]);

    const classNameById = new Map(ctx.classes.map((c) => [c.id, c.name]));

    const schedules: TeachingSchedule[] = schSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        return {
          id: Number(data.numericId || 0),
          class_id: cid,
          class_name: classNameById.get(cid) || String(data.className || ''),
          day_of_week: Number(data.dayOfWeek || 1),
          period_label: String(data.periodLabel || ''),
          start_time: String(data.startTime || ''),
          end_time: String(data.endTime || ''),
          room: String(data.room || ''),
        };
      })
      .sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time));

    const journals: TeachingJournal[] = jrnSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        const activityType = normalizeJournalActivityType(data.activityType);
        const photoId = data.photoFileId ? Number(data.photoFileId) : null;
        return {
          id: Number(data.numericId || 0),
          activity_type: activityType,
          class_id: cid,
          class_name:
            cid > 0
              ? classNameById.get(cid) || String(data.className || '')
              : String(data.className || 'Umum / Non-Kelas'),
          date: String(data.date || ''),
          period_label: String(data.periodLabel || ''),
          topic: String(data.topic || ''),
          learning_outcome: String(data.learningOutcome || ''),
          method: String(data.method || ''),
          obstacles: String(data.obstacles || ''),
          follow_up: String(data.followUp || ''),
          present_count: Number(data.presentCount || 0),
          absent_count: Number(data.absentCount || 0),
          status: data.status === 'Tertunda' ? ('Tertunda' as const) : ('Terlaksana' as const),
          photo_file_id: photoId,
          photo_name: photoId ? fileMap.get(photoId) || String(data.photoName || '') || null : null,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    const attitudes: AttitudeNote[] = attNoteSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        return {
          id: Number(data.numericId || 0),
          class_id: cid,
          class_name: classNameById.get(cid) || String(data.className || ''),
          student_id: Number(data.studentId || 0),
          student_name: String(data.studentName || ''),
          nis: String(data.nis || ''),
          date: String(data.date || ''),
          dimension: String(data.dimension || ''),
          polarity: data.polarity === 'Perlu Pembinaan' ? ('Perlu Pembinaan' as const) : ('Positif' as const),
          note: String(data.note || ''),
          follow_up: String(data.followUp || ''),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    const materials: LearningMaterial[] = matSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        const fileId = data.fileId ? Number(data.fileId) : null;
        return {
          id: Number(data.numericId || 0),
          class_id: cid,
          class_name: classNameById.get(cid) || String(data.className || ''),
          title: String(data.title || ''),
          material_type: (data.materialType || 'LKPD') as LearningMaterial['material_type'],
          topic: String(data.topic || ''),
          description: String(data.description || ''),
          external_url: String(data.externalUrl || ''),
          file_id: fileId,
          file_name: fileId ? fileMap.get(fileId) || String(data.fileName || '') || null : null,
        };
      })
      .sort((a, b) => b.id - a.id);

    const recapMap = new Map<
      string,
      { date: string; class_id: number; class_name: string; hadir: number; izin: number; sakit: number; alpa: number }
    >();
    const studentCountMap = new Map<string, { hadir: number; izin: number; sakit: number; alpa: number }>();

    for (const d of attSnap.docs) {
      const a = d.data();
      const cid = Number(a.classId || 0);
      const sid = Number(a.studentId || 0);
      const date = String(a.date || '');
      const key = `${date}|${cid}`;
      const existing = recapMap.get(key) || {
        date,
        class_id: cid,
        class_name: classNameById.get(cid) || '-',
        hadir: 0,
        izin: 0,
        sakit: 0,
        alpa: 0,
      };
      if (a.status === 'H') existing.hadir++;
      else if (a.status === 'I') existing.izin++;
      else if (a.status === 'S') existing.sakit++;
      else if (a.status === 'A') existing.alpa++;
      recapMap.set(key, existing);

      const sKey = `${cid}|${sid}`;
      const sExisting = studentCountMap.get(sKey) || { hadir: 0, izin: 0, sakit: 0, alpa: 0 };
      if (a.status === 'H') sExisting.hadir++;
      else if (a.status === 'I') sExisting.izin++;
      else if (a.status === 'S') sExisting.sakit++;
      else if (a.status === 'A') sExisting.alpa++;
      studentCountMap.set(sKey, sExisting);
    }
    const attendanceRecaps = Array.from(recapMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 30);

    const studentAttendanceRecaps: StudentAttendanceRecap[] = allStudents
      .map((s) => {
        const c = studentCountMap.get(`${s.class_id}|${s.id}`) || {
          hadir: 0,
          izin: 0,
          sakit: 0,
          alpa: 0,
        };
        const total = c.hadir + c.izin + c.sakit + c.alpa;
        return {
          student_id: s.id,
          nis: s.nis,
          name: s.name,
          gender: s.gender,
          class_id: s.class_id,
          class_name: classNameById.get(s.class_id) || s.class_name || '-',
          hadir: c.hadir,
          izin: c.izin,
          sakit: c.sakit,
          alpa: c.alpa,
          total,
        };
      })
      .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));

    return { schedules, journals, attitudes, materials, attendanceRecaps, studentAttendanceRecaps } as T;
  }

  if (pathname === '/teaching/schedules' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classId = Number(body.class_id);
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Anda tidak memiliki akses ke kelas yang dipilih.');
    }
    const dayOfWeek = Math.round(asNum(body.day_of_week, 1));
    const periodLabel = asCleanStr(body.period_label, 60);
    const startTime = asCleanStr(body.start_time, 20);
    const endTime = asCleanStr(body.end_time, 20);
    const room = asCleanStr(body.room, 60) || 'Ruang Kelas';

    if (dayOfWeek < 1 || dayOfWeek > 6 || !periodLabel || !startTime || !endTime) {
      throw new Error('Hari, jam pelajaran, dan waktu mulai/selesai wajib diisi.');
    }

    const className = ctx.classes.find((c) => c.id === classId)?.name || '';
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'teachingSchedules', `sch_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classId,
        className: className.slice(0, 40),
        dayOfWeek,
        periodLabel,
        startTime,
        endTime,
        room,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `teachingSchedules/sch_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/teaching/schedules/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `sch_${id}`;
    const snap = await getDoc(doc(db, 'teachingSchedules', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Jadwal tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'teachingSchedules', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teachingSchedules/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/teaching/attendance' && method === 'GET') {
    const ctx = await requireSession('guru');
    const classId = Number(searchParams.get('class_id') || 0);
    const date = asCleanStr(searchParams.get('date'), 20);
    if (!classId || !date) {
      throw new Error('Kelas dan tanggal presensi wajib diisi.');
    }
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Kelas tersebut bukan kelas Anda.');
    }

    const [students, attSnap] = await Promise.all([
      getTeacherClassStudents(ctx, classId),
      getTeacherOwnedDocs('attendances', ctx.uid),
    ]);

    const attByStudent = new Map<number, { status: 'H' | 'I' | 'S' | 'A'; note: string }>();
    for (const d of attSnap.docs) {
      const a = d.data();
      if (Number(a.classId) === classId && String(a.date) === date) {
        attByStudent.set(Number(a.studentId), {
          status: (['H', 'I', 'S', 'A'].includes(String(a.status)) ? a.status : 'H') as AttendanceRow['status'],
          note: String(a.note || ''),
        });
      }
    }

    const rows: AttendanceRow[] = students.map((s) => {
      const rec = attByStudent.get(s.id);
      return {
        student_id: s.id,
        nis: s.nis,
        name: s.name,
        gender: s.gender,
        status: rec ? rec.status : 'H',
        note: rec ? rec.note : '',
        is_recorded: rec ? 1 : 0,
      };
    });

    return { rows } as T;
  }

  if (pathname === '/teaching/attendance/bulk' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classId = Number(body.class_id);
    const date = asCleanStr(body.date, 20);
    const records = Array.isArray(body.records) ? body.records : [];
    if (!classId || !date || records.length === 0) {
      throw new Error('Kelas, tanggal, dan daftar presensi siswa wajib diisi.');
    }
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Anda tidak mengampu kelas ini.');
    }

    const students = await getTeacherClassStudents(ctx, classId);
    const validStudentIds = new Set(students.map((s) => s.id));
    const allowedStatuses = new Set(['H', 'I', 'S', 'A']);

    const ops: Array<{ docId: string; data: Record<string, unknown> }> = [];
    for (const rec of records as Array<Record<string, unknown>>) {
      const studentId = Number(rec.student_id);
      const status = asCleanStr(rec.status, 2);
      const note = asCleanStr(rec.note, 200);
      if (!allowedStatuses.has(status)) {
        throw new Error('Status presensi harus H, I, S, atau A.');
      }
      if (!validStudentIds.has(studentId)) {
        throw new Error('Siswa tidak terdaftar di kelas Anda.');
      }
      const docId = safeIdPart(`att_${ctx.uid}_${studentId}_${date}`);
      ops.push({
        docId,
        data: {
          ownerUid: ctx.uid,
          classId,
          studentId,
          date,
          status,
          note,
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, 'attendances', op.docId), op.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'attendances');
      }
    }

    return { ok: true, count: records.length } as T;
  }

  if (pathname === '/teaching/attendance' && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const classId = Number(searchParams.get('class_id') || 0);
    const date = asCleanStr(searchParams.get('date'), 20);
    const studentIdParam = searchParams.get('student_id');
    const studentId = studentIdParam ? Number(studentIdParam) : 0;

    if (!classId || !date) {
      throw new Error('Kelas dan tanggal presensi wajib diisi.');
    }
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Kelas tersebut bukan kelas Anda.');
    }

    const attSnap = await getTeacherOwnedDocs('attendances', ctx.uid);
    const targetRefs = attSnap.docs
      .filter((d) => {
        const a = d.data();
        if (Number(a.classId) !== classId || String(a.date) !== date) return false;
        if (studentId && Number(a.studentId) !== studentId) return false;
        return true;
      })
      .map((d) => d.ref);

    if (targetRefs.length === 0) {
      throw new Error('Data presensi tidak ditemukan untuk kelas dan tanggal tersebut.');
    }

    for (let i = 0; i < targetRefs.length; i += 400) {
      const chunk = targetRefs.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'attendances');
      }
    }

    return { ok: true, deleted: targetRefs.length } as T;
  }

  if (pathname === '/teaching/journals' && method === 'POST') {
    const ctx = await requireSession('guru');
    const activityType = normalizeJournalActivityType(body.activity_type);
    const rawClassId = Number(body.class_id || 0);
    const isTeachingJournal = activityType === 'Jurnal Mengajar';

    if (isTeachingJournal) {
      if (!rawClassId || !teacherOwnsClass(ctx, rawClassId)) {
        throw new Error('Akses ditolak. Anda tidak mengampu kelas tersebut.');
      }
    } else if (rawClassId > 0 && !teacherOwnsClass(ctx, rawClassId)) {
      throw new Error('Akses ditolak. Anda tidak mengampu kelas tersebut.');
    }

    const classId = rawClassId > 0 ? rawClassId : 0;
    const date = asCleanStr(body.date, 20);
    const periodLabel = asCleanStr(body.period_label, 60);
    const topic = asCleanStr(body.topic, 300);
    const learningOutcome = asCleanStr(body.learning_outcome, 500);
    const methodStr =
      asCleanStr(body.method, 120) || (isTeachingJournal ? 'Diskusi & Tanya Jawab' : activityType);
    const obstacles = asCleanStr(body.obstacles, 500);
    const followUp = asCleanStr(body.follow_up, 500);
    const status = body.status === 'Tertunda' ? 'Tertunda' : 'Terlaksana';
    const rawPhotoId = body.photo_file_id ? Number(body.photo_file_id) : null;

    if (!date || !periodLabel || !topic) {
      throw new Error(
        isTeachingJournal
          ? 'Tanggal, jam pelajaran, dan materi pokok wajib diisi.'
          : 'Tanggal, waktu/sesi, dan agenda atau nama kegiatan wajib diisi.'
      );
    }

    let photoFileId: number | null = null;
    let photoName = '';
    if (rawPhotoId) {
      const f = await fetchFileDocByNumericId(rawPhotoId, ctx);
      if (!String(f.mimeType || '').startsWith('image/')) {
        throw new Error('Lampiran jurnal harus berupa file gambar (JPG, PNG, atau WebP).');
      }
      photoFileId = rawPhotoId;
      photoName = String(f.originalName || '').slice(0, 200);
    }

    let presentCount = 0;
    let absentCount = 0;
    if (classId > 0 && isTeachingJournal) {
      const attSnap = await getTeacherOwnedDocs('attendances', ctx.uid);
      const classDateAtt = attSnap.docs
        .map((d) => d.data())
        .filter((a) => Number(a.classId) === classId && String(a.date) === date);
      presentCount =
        body.present_count !== undefined
          ? Math.max(0, Math.min(100, Math.round(asNum(body.present_count, 0))))
          : classDateAtt.filter((a) => a.status === 'H').length;
      absentCount =
        body.absent_count !== undefined
          ? Math.max(0, Math.min(100, Math.round(asNum(body.absent_count, 0))))
          : classDateAtt.filter((a) => a.status !== 'H').length;
    }

    const className =
      classId > 0
        ? ctx.classes.find((c) => c.id === classId)?.name || ''
        : 'Umum / Non-Kelas';
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'teachingJournals', `jrn_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        activityType,
        classId,
        className: className.slice(0, 40),
        date,
        periodLabel,
        topic,
        learningOutcome,
        method: methodStr,
        obstacles,
        followUp,
        presentCount,
        absentCount,
        status,
        photoFileId,
        photoName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `teachingJournals/jrn_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/teaching/journals/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `jrn_${id}`;
    const snap = await getDoc(doc(db, 'teachingJournals', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Jurnal mengajar tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'teachingJournals', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teachingJournals/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/teaching/attitudes' && method === 'POST') {
    const ctx = await requireSession('guru');
    const studentId = Number(body.student_id);
    const students = await getTeacherClassStudents(ctx);
    const st = students.find((s) => s.id === studentId);
    if (!st) {
      throw new Error('Siswa tersebut tidak terdaftar di kelas yang Anda ampu.');
    }
    const date = asCleanStr(body.date, 20);
    const dimension = asCleanStr(body.dimension, 100);
    const polarity = body.polarity === 'Perlu Pembinaan' ? 'Perlu Pembinaan' : 'Positif';
    const note = asCleanStr(body.note, 500);
    const followUp = asCleanStr(body.follow_up, 500);
    if (!date || !dimension || !note) {
      throw new Error('Tanggal, dimensi sikap, dan catatan observasi wajib diisi.');
    }

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'attitudeNotes', `attnote_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classId: st.class_id,
        className: String(st.class_name || '').slice(0, 40),
        studentId: st.id,
        studentName: st.name.slice(0, 120),
        nis: st.nis.slice(0, 30),
        date,
        dimension,
        polarity,
        note,
        followUp,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attitudeNotes/attnote_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/teaching/attitudes/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `attnote_${id}`;
    const snap = await getDoc(doc(db, 'attitudeNotes', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Catatan sikap tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'attitudeNotes', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `attitudeNotes/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/teaching/materials' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classId = Number(body.class_id);
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Anda tidak mengampu kelas tersebut.');
    }
    const title = asCleanStr(body.title, 200);
    const materialType = asCleanStr(body.material_type, 30);
    const topic = asCleanStr(body.topic, 200);
    const description = asCleanStr(body.description, 1000);
    const externalUrl = asCleanStr(body.external_url, 500);
    const fileId = body.file_id ? Number(body.file_id) : null;

    if (!title || !topic || !['LKPD', 'Bahan Ajar', 'Presentasi', 'Tautan'].includes(materialType)) {
      throw new Error('Judul, jenis materi, dan topik wajib diisi.');
    }
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      throw new Error('Tautan eksternal harus diawali https:// atau http://');
    }

    let fileName = '';
    if (fileId) {
      const f = await fetchFileDocByNumericId(fileId, ctx);
      fileName = String(f.originalName || '').slice(0, 200);
    }

    const className = ctx.classes.find((c) => c.id === classId)?.name || '';
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'learningMaterials', `mat_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classId,
        className: className.slice(0, 40),
        title,
        materialType,
        topic,
        description,
        externalUrl,
        fileId,
        fileName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `learningMaterials/mat_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/teaching/materials/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `mat_${id}`;
    const snap = await getDoc(doc(db, 'learningMaterials', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Materi tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'learningMaterials', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `learningMaterials/${docId}`);
    }
    return { ok: true } as T;
  }

  // -----------------------------------------------------------------------
  // LAPORAN REKAP PERIODE (/reports/*)
  // -----------------------------------------------------------------------
  if (pathname === '/reports/recap' && method === 'GET') {
    const ctx = await requireSession('guru');
    const now = new Date();
    const defaultYear = String(now.getFullYear());
    const defaultMonth = now.toISOString().slice(0, 7);

    const periodParam = asCleanStr(searchParams.get('period'), 20);
    const period: 'month' | 'semester' | 'year' =
      periodParam === 'semester' || periodParam === 'year' ? periodParam : 'month';
    const month = asCleanStr(searchParams.get('month'), 10) || defaultMonth;
    const semester = asCleanStr(searchParams.get('semester'), 10) === 'Genap' ? 'Genap' : 'Ganjil';
    const year = asCleanStr(searchParams.get('year'), 6) || defaultYear;
    const classId = Number(searchParams.get('class_id') || 0);

    if (classId && !teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Kelas tersebut bukan kelas Anda.');
    }

    const [jrnSnap, attSnap, fileMap, allStudents] = await Promise.all([
      getTeacherOwnedDocs('teachingJournals', ctx.uid),
      getTeacherOwnedDocs('attendances', ctx.uid),
      getFileNameMap(ctx.uid),
      getTeacherClassStudents(ctx, classId || undefined),
    ]);

    const classNameById = new Map(ctx.classes.map((c) => [c.id, c.name]));

    const yearSet = new Set<string>([defaultYear]);
    if (ctx.activeYear?.start_date && /^\d{4}/.test(ctx.activeYear.start_date)) {
      yearSet.add(ctx.activeYear.start_date.slice(0, 4));
    }
    if (ctx.activeYear?.end_date && /^\d{4}/.test(ctx.activeYear.end_date)) {
      yearSet.add(ctx.activeYear.end_date.slice(0, 4));
    }

    const matchesPeriod = (dateStr: string): boolean => {
      if (!dateStr) return false;
      if (period === 'month') {
        return dateStr.startsWith(month);
      }
      if (period === 'semester') {
        if (semester === 'Ganjil') {
          return dateStr >= `${year}-07-01` && dateStr <= `${year}-12-31`;
        }
        return dateStr >= `${year}-01-01` && dateStr <= `${year}-06-30`;
      }
      return dateStr.startsWith(`${year}-`);
    };

    const journals: TeachingJournal[] = [];
    for (const d of jrnSnap.docs) {
      const data = d.data();
      const dateStr = String(data.date || '');
      if (/^\d{4}/.test(dateStr)) yearSet.add(dateStr.slice(0, 4));
      const cid = Number(data.classId || 0);
      const activityType = normalizeJournalActivityType(data.activityType);
      if (classId && cid !== classId) continue;
      if (!matchesPeriod(dateStr)) continue;
      const photoId = data.photoFileId ? Number(data.photoFileId) : null;
      journals.push({
        id: Number(data.numericId || 0),
        activity_type: activityType,
        class_id: cid,
        class_name:
          cid > 0
            ? classNameById.get(cid) || String(data.className || '')
            : String(data.className || 'Umum / Non-Kelas'),
        date: dateStr,
        period_label: String(data.periodLabel || ''),
        topic: String(data.topic || ''),
        learning_outcome: String(data.learningOutcome || ''),
        method: String(data.method || ''),
        obstacles: String(data.obstacles || ''),
        follow_up: String(data.followUp || ''),
        present_count: Number(data.presentCount || 0),
        absent_count: Number(data.absentCount || 0),
        status: data.status === 'Tertunda' ? ('Tertunda' as const) : ('Terlaksana' as const),
        photo_file_id: photoId,
        photo_name: photoId ? fileMap.get(photoId) || String(data.photoName || '') || null : null,
      });
    }
    journals.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    const recapMap = new Map<
      string,
      { date: string; class_id: number; class_name: string; hadir: number; izin: number; sakit: number; alpa: number }
    >();
    const studentCountMap = new Map<string, { hadir: number; izin: number; sakit: number; alpa: number }>();

    for (const d of attSnap.docs) {
      const a = d.data();
      const dateStr = String(a.date || '');
      if (/^\d{4}/.test(dateStr)) yearSet.add(dateStr.slice(0, 4));
      const cid = Number(a.classId || 0);
      const sid = Number(a.studentId || 0);
      if (classId && cid !== classId) continue;
      if (!matchesPeriod(dateStr)) continue;

      const key = `${dateStr}|${cid}`;
      const existing = recapMap.get(key) || {
        date: dateStr,
        class_id: cid,
        class_name: classNameById.get(cid) || '-',
        hadir: 0,
        izin: 0,
        sakit: 0,
        alpa: 0,
      };
      if (a.status === 'H') existing.hadir++;
      else if (a.status === 'I') existing.izin++;
      else if (a.status === 'S') existing.sakit++;
      else if (a.status === 'A') existing.alpa++;
      recapMap.set(key, existing);

      const sKey = `${cid}|${sid}`;
      const sExisting = studentCountMap.get(sKey) || { hadir: 0, izin: 0, sakit: 0, alpa: 0 };
      if (a.status === 'H') sExisting.hadir++;
      else if (a.status === 'I') sExisting.izin++;
      else if (a.status === 'S') sExisting.sakit++;
      else if (a.status === 'A') sExisting.alpa++;
      studentCountMap.set(sKey, sExisting);
    }

    const attendanceRecaps = Array.from(recapMap.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || a.class_name.localeCompare(b.class_name)
    );

    const studentAttendanceRecaps: StudentAttendanceRecap[] = allStudents
      .map((s) => {
        const c = studentCountMap.get(`${s.class_id}|${s.id}`) || {
          hadir: 0,
          izin: 0,
          sakit: 0,
          alpa: 0,
        };
        const total = c.hadir + c.izin + c.sakit + c.alpa;
        return {
          student_id: s.id,
          nis: s.nis,
          name: s.name,
          gender: s.gender,
          class_id: s.class_id,
          class_name: classNameById.get(s.class_id) || s.class_name || '-',
          hadir: c.hadir,
          izin: c.izin,
          sakit: c.sakit,
          alpa: c.alpa,
          total,
        };
      })
      .sort((a, b) => a.class_name.localeCompare(b.class_name) || a.name.localeCompare(b.name));

    const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

    return {
      journals,
      attendanceRecaps,
      studentAttendanceRecaps,
      availableYears,
      activeYear: ctx.activeYear,
    } as T;
  }

  // -----------------------------------------------------------------------
  // PENILAIAN (/grading/*)
  // -----------------------------------------------------------------------
  if (pathname === '/grading/overview' && method === 'GET') {
    const ctx = await requireSession('guru');
    const [qSnap, bpSnap, rbSnap] = await Promise.all([
      getTeacherOwnedDocs('questionBank', ctx.uid),
      getTeacherOwnedDocs('examBlueprints', ctx.uid),
      getTeacherOwnedDocs('rubrics', ctx.uid),
    ]);

    const questions: QuestionItem[] = qSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          class_level: String(data.classLevel || ''),
          question_type: data.questionType === 'Uraian' ? ('Uraian' as const) : ('PG' as const),
          difficulty: (data.difficulty || 'Sedang') as QuestionItem['difficulty'],
          tp_code: String(data.tpCode || ''),
          question_text: String(data.questionText || ''),
          options_json: JSON.stringify(Array.isArray(data.options) ? data.options : []),
          answer_key: String(data.answerKey || ''),
        };
      })
      .sort((a, b) => b.id - a.id);

    const blueprints: ExamBlueprint[] = bpSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          class_level: String(data.classLevel || ''),
          exam_name: String(data.examName || ''),
          tp_code: String(data.tpCode || ''),
          indicator: String(data.indicator || ''),
          cognitive_level: String(data.cognitiveLevel || ''),
          question_type: data.questionType === 'Uraian' ? ('Uraian' as const) : ('PG' as const),
          question_numbers: String(data.questionNumbers || ''),
        };
      })
      .sort((a, b) => b.id - a.id);

    const rubrics: RubricItem[] = rbSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          title: String(data.title || ''),
          class_level: String(data.classLevel || ''),
          criteria_json: JSON.stringify(Array.isArray(data.criteria) ? data.criteria : []),
          max_score: Number(data.maxScore || 100),
        };
      })
      .sort((a, b) => b.id - a.id);

    return { questions, blueprints, rubrics } as T;
  }

  if (pathname === '/grading/questions' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classLevel = asCleanStr(body.class_level, 40);
    const qType = body.question_type === 'Uraian' ? 'Uraian' : 'PG';
    const difficulty = ['Mudah', 'Sedang', 'Sulit'].includes(String(body.difficulty))
      ? String(body.difficulty)
      : 'Sedang';
    const tpCode = asCleanStr(body.tp_code, 40);
    const qText = asCleanStr(body.question_text, 2000);
    const options = Array.isArray(body.options)
      ? body.options.slice(0, 10).map((o: unknown) => asCleanStr(String(o), 160))
      : [];
    const answerKey = asCleanStr(body.answer_key, 500);
    if (!classLevel || !qText) throw new Error('Tingkat kelas dan teks soal wajib diisi.');

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'questionBank', `q_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classLevel,
        questionType: qType,
        difficulty,
        tpCode,
        questionText: qText,
        options,
        answerKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `questionBank/q_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/grading/questions/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `q_${id}`;
    const snap = await getDoc(doc(db, 'questionBank', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Soal tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'questionBank', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `questionBank/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/grading/blueprints' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classLevel = asCleanStr(body.class_level, 40);
    const examName = asCleanStr(body.exam_name, 160);
    const tpCode = asCleanStr(body.tp_code, 40) || 'TP-1';
    const indicator = asCleanStr(body.indicator, 500);
    const cognitiveLevel = asCleanStr(body.cognitive_level, 60) || 'C2 - Memahami';
    const qType = body.question_type === 'Uraian' ? 'Uraian' : 'PG';
    const qNumbers = asCleanStr(body.question_numbers, 60);
    if (!classLevel || !examName || !indicator) {
      throw new Error('Nama asesmen, kelas, dan indikator soal wajib diisi.');
    }
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'examBlueprints', `bp_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classLevel,
        examName,
        tpCode,
        indicator,
        cognitiveLevel,
        questionType: qType,
        questionNumbers: qNumbers,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `examBlueprints/bp_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/grading/blueprints/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `bp_${id}`;
    const snap = await getDoc(doc(db, 'examBlueprints', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Kisi-kisi tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'examBlueprints', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `examBlueprints/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/grading/rubrics' && method === 'POST') {
    const ctx = await requireSession('guru');
    const title = asCleanStr(body.title, 160);
    const classLevel = asCleanStr(body.class_level, 40);
    const criteria = Array.isArray(body.criteria) ? body.criteria.slice(0, 20) : [];
    const maxScore = Math.max(10, Math.min(1000, Math.round(asNum(body.max_score, 100))));
    if (!title || !classLevel || criteria.length === 0) {
      throw new Error('Judul rubrik, kelas, dan minimal 1 kriteria penilaian wajib diisi.');
    }
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'rubrics', `rb_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        title,
        classLevel,
        criteria,
        maxScore,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rubrics/rb_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/grading/rubrics/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const id = Number(pathname.split('/').pop());
    const docId = `rb_${id}`;
    const snap = await getDoc(doc(db, 'rubrics', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Rubrik tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'rubrics', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `rubrics/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/grading/scores' && method === 'GET') {
    const ctx = await requireSession('guru');
    const classId = Number(searchParams.get('class_id') || 0);
    if (!classId) throw new Error('Pilih kelas terlebih dahulu.');
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Anda tidak memiliki akses nilai untuk kelas ini.');
    }
    const yearId = ctx.activeYear?.id ?? 1;

    const [students, gradesSnap, kkmSnap] = await Promise.all([
      getTeacherClassStudents(ctx, classId),
      getTeacherOwnedDocs('grades', ctx.uid),
      getDoc(doc(db, 'gradingKkmSettings', safeIdPart(`kkm_${ctx.uid}_${classId}_${yearId}`))).catch(() => null),
    ]);

    const classKkm = kkmSnap && kkmSnap.exists() ? Number(kkmSnap.data().kktp || 75) : 75;
    const gradeByStudent = new Map<number, DocumentData>();
    for (const d of gradesSnap.docs) {
      const g = d.data();
      if (Number(g.classId) === classId && Number(g.academicYearId) === yearId) {
        gradeByStudent.set(Number(g.studentId), g);
      }
    }

    const rows: GradeRow[] = students.map((s) => {
      const g = gradeByStudent.get(s.id);
      return {
        student_id: s.id,
        nis: s.nis,
        student_name: s.name,
        gender: s.gender,
        f1: g ? Number(g.f1 || 0) : 0,
        f2: g ? Number(g.f2 || 0) : 0,
        f3: g ? Number(g.f3 || 0) : 0,
        slm: g ? Number(g.slm || 0) : 0,
        sas: g ? Number(g.sas || 0) : 0,
        kktp: g ? Number(g.kktp || classKkm) : classKkm,
        final_score: g ? Number(g.finalScore || 0) : 0,
        predicate: g ? String(g.predicate || 'D') : 'D',
        status: (g?.status || 'Remedial') as GradeRow['status'],
        report_description: g ? String(g.reportDescription || '') : '',
        remedial_note: g ? String(g.remedialNote || '') : '',
      };
    });

    return { rows, class_kkm: kkmSnap && kkmSnap.exists() ? classKkm : rows[0]?.kktp ?? 75 } as T;
  }

  if (pathname === '/grading/scores/save' && method === 'POST') {
    const ctx = await requireSession('guru');
    const classId = Number(body.class_id);
    const items = Array.isArray(body.items) ? body.items : [];
    if (!classId || items.length === 0) throw new Error('Data nilai siswa tidak valid.');
    if (!teacherOwnsClass(ctx, classId)) {
      throw new Error('Akses ditolak. Kelas ini bukan milik Anda.');
    }

    const yearId = ctx.activeYear?.id ?? 1;
    const subjectName = ctx.user.subject_name || 'Mata Pelajaran';
    const [students, existingGradesSnap] = await Promise.all([
      getTeacherClassStudents(ctx, classId),
      getTeacherOwnedDocs('grades', ctx.uid),
    ]);
    const studentById = new Map(students.map((s) => [s.id, s]));
    const existingById = new Map(existingGradesSnap.docs.map((d) => [d.id, d.data()]));

    const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(asNum(v, 0) * 10) / 10));

    const ops: Array<{ docId: string; isUpdate: boolean; data: Record<string, unknown> }> = [];
    for (const item of items as Array<Record<string, unknown>>) {
      const studentId = Number(item.student_id);
      const st = studentById.get(studentId);
      if (!st) throw new Error('Siswa bukan bagian dari kelas yang Anda ampu.');

      const f1 = clampScore(item.f1);
      const f2 = clampScore(item.f2);
      const f3 = clampScore(item.f3);
      const slm = clampScore(item.slm);
      const sas = clampScore(item.sas);
      const kktp = Math.max(1, Math.min(100, clampScore(item.kktp ?? 75)));

      const calc = computeGradeMetrics(f1, f2, f3, slm, sas, kktp, st.name, subjectName);
      const customDesc = asCleanStr(item.report_description, 1000);
      const finalDesc = customDesc || calc.reportDescription;
      const remNote = asCleanStr(item.remedial_note, 500);
      const docId = safeIdPart(`grd_${ctx.uid}_${studentId}_${yearId}`);
      const prev = existingById.get(docId);
      const isUpdate = Boolean(prev);

      if (
        prev &&
        Number(prev.f1 || 0) === f1 &&
        Number(prev.f2 || 0) === f2 &&
        Number(prev.f3 || 0) === f3 &&
        Number(prev.slm || 0) === slm &&
        Number(prev.sas || 0) === sas &&
        Number(prev.kktp || 75) === kktp &&
        String(prev.reportDescription || '') === finalDesc &&
        String(prev.remedialNote || '') === remNote
      ) {
        continue;
      }

      ops.push({
        docId,
        isUpdate,
        data: isUpdate
          ? {
              f1,
              f2,
              f3,
              slm,
              sas,
              kktp,
              finalScore: calc.finalScore,
              predicate: calc.predicate,
              status: calc.status,
              reportDescription: finalDesc,
              remedialNote: remNote,
              updatedAt: serverTimestamp(),
            }
          : {
              ownerUid: ctx.uid,
              classId,
              studentId,
              academicYearId: yearId,
              f1,
              f2,
              f3,
              slm,
              sas,
              kktp,
              finalScore: calc.finalScore,
              predicate: calc.predicate,
              status: calc.status,
              reportDescription: finalDesc,
              remedialNote: remNote,
              updatedAt: serverTimestamp(),
            },
      });
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'grades', op.docId);
        if (op.isUpdate) batch.update(ref, op.data);
        else batch.set(ref, op.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'grades');
      }
    }

    return { ok: true, saved: ops.length } as T;
  }

  if (pathname === '/grading/kkm' && method === 'POST') {
    const ctx = await requireSession('guru');
    const scope = body.scope === 'all' ? 'all' : 'class';
    const classId = Number(body.class_id);
    const rawKkm = Number(body.kkm);
    if (!Number.isFinite(rawKkm) || rawKkm < 1 || rawKkm > 100) {
      throw new Error('Nilai KKM harus berada pada rentang 1 sampai 100.');
    }
    const kkm = Math.round(rawKkm * 10) / 10;

    let targetClassIds: number[] = [];
    if (scope === 'class') {
      if (!classId || !teacherOwnsClass(ctx, classId)) {
        throw new Error('Akses ditolak. Kelas tidak valid atau bukan milik Anda.');
      }
      targetClassIds = [classId];
    } else {
      targetClassIds = ctx.classes.map((c) => c.id);
    }

    const yearId = ctx.activeYear?.id ?? 1;
    const subjectName = ctx.user.subject_name || 'Mata Pelajaran';
    const [students, gradesSnap, existingKkmSnap] = await Promise.all([
      getTeacherClassStudents(ctx),
      getTeacherOwnedDocs('grades', ctx.uid),
      getTeacherOwnedDocs('gradingKkmSettings', ctx.uid),
    ]);

    const studentNameById = new Map(students.map((s) => [s.id, s.name]));
    const existingKkmIds = new Set(existingKkmSnap.docs.map((d) => d.id));
    const ops: Array<{ col: string; docId: string; isUpdate: boolean; data: Record<string, unknown> }> = [];

    for (const cid of targetClassIds) {
      const kkmDocId = safeIdPart(`kkm_${ctx.uid}_${cid}_${yearId}`);
      const kkmExists = existingKkmIds.has(kkmDocId);
      ops.push({
        col: 'gradingKkmSettings',
        docId: kkmDocId,
        isUpdate: kkmExists,
        data: kkmExists
          ? { kktp: kkm, updatedAt: serverTimestamp() }
          : { ownerUid: ctx.uid, classId: cid, academicYearId: yearId, kktp: kkm, updatedAt: serverTimestamp() },
      });

      for (const gDoc of gradesSnap.docs) {
        const g = gDoc.data();
        if (Number(g.classId) === cid && Number(g.academicYearId) === yearId) {
          const stName = studentNameById.get(Number(g.studentId)) || 'Siswa';
          const calc = computeGradeMetrics(
            Number(g.f1 || 0),
            Number(g.f2 || 0),
            Number(g.f3 || 0),
            Number(g.slm || 0),
            Number(g.sas || 0),
            kkm,
            stName,
            subjectName
          );
          ops.push({
            col: 'grades',
            docId: gDoc.id,
            isUpdate: true,
            data: {
              kktp: kkm,
              finalScore: calc.finalScore,
              predicate: calc.predicate,
              status: calc.status,
              reportDescription: calc.reportDescription,
              updatedAt: serverTimestamp(),
            },
          });
        }
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.col, op.docId);
        if (op.isUpdate) batch.update(ref, op.data);
        else batch.set(ref, op.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, chunk[0]?.col || 'gradingKkmSettings');
      }
    }

    return { ok: true, kkm, updatedClasses: targetClassIds.length } as T;
  }

  if (pathname === '/grading/scores/clear' && method === 'POST') {
    const ctx = await requireSession('guru');
    const scope = body.scope === 'all' ? 'all' : 'class';
    const classId = Number(body.class_id);
    const yearId = ctx.activeYear?.id ?? 1;

    if (scope === 'class' && (!classId || !teacherOwnsClass(ctx, classId))) {
      throw new Error('Akses ditolak. Kelas tidak valid atau bukan milik Anda.');
    }

    const gradesSnap = await getTeacherOwnedDocs('grades', ctx.uid);
    const targets = gradesSnap.docs.filter((d) => {
      const g = d.data();
      if (Number(g.academicYearId) !== yearId) return false;
      return scope === 'all' ? true : Number(g.classId) === classId;
    });

    for (let i = 0; i < targets.length; i += 400) {
      const chunk = targets.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'grades');
      }
    }

    return { ok: true, deleted: targets.length } as T;
  }

  // -----------------------------------------------------------------------
  // PRAKTIKUM LAB (/lab/*)
  // -----------------------------------------------------------------------
  if (pathname === '/lab/overview' && method === 'GET') {
    const ctx = await requireSession('guru');
    requireLab(ctx);

    const [schSnap, gSnap, invSnap, dmgSnap, ruleSnap, fileMap] = await Promise.all([
      getTeacherOwnedDocs('labSchedules', ctx.uid),
      getTeacherOwnedDocs('labGuides', ctx.uid),
      getTeacherOwnedDocs('labInventory', ctx.uid),
      getTeacherOwnedDocs('labDamageLogs', ctx.uid),
      getTeacherOwnedDocs('labRules', ctx.uid),
      getFileNameMap(ctx.uid),
    ]);

    const classNameById = new Map(ctx.classes.map((c) => [c.id, c.name]));

    const schedules: LabSchedule[] = schSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        return {
          id: Number(data.numericId || 0),
          class_id: cid,
          class_name: classNameById.get(cid) || String(data.className || ''),
          date: String(data.date || ''),
          time_slot: String(data.timeSlot || ''),
          title: String(data.title || ''),
          status: (data.status || 'Terjadwal') as LabSchedule['status'],
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    const guides: LabGuide[] = gSnap.docs
      .map((d) => {
        const data = d.data();
        const fileId = data.fileId ? Number(data.fileId) : null;
        return {
          id: Number(data.numericId || 0),
          title: String(data.title || ''),
          class_level: String(data.classLevel || ''),
          objective: String(data.objective || ''),
          tools_materials: String(data.toolsMaterials || ''),
          procedure_steps: String(data.procedureSteps || ''),
          safety_notes: String(data.safetyNotes || ''),
          file_id: fileId,
          file_name: fileId ? fileMap.get(fileId) || String(data.fileName || '') || null : null,
        };
      })
      .sort((a, b) => b.id - a.id);

    const inventory: LabInventoryItem[] = invSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          item_name: String(data.itemName || ''),
          category: data.category === 'Bahan' ? ('Bahan' as const) : ('Alat' as const),
          quantity: Number(data.quantity || 0),
          unit: String(data.unit || ''),
          condition: (data.condition || 'Baik') as LabInventoryItem['condition'],
          location: String(data.location || ''),
        };
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.item_name.localeCompare(b.item_name));

    const damages: LabDamageLog[] = dmgSnap.docs
      .map((d) => {
        const data = d.data();
        const cid = data.classId ? Number(data.classId) : null;
        return {
          id: Number(data.numericId || 0),
          item_name: String(data.itemName || ''),
          class_id: cid,
          class_name: cid ? classNameById.get(cid) || String(data.className || '') || null : null,
          report_date: String(data.reportDate || ''),
          severity: (data.severity || 'Ringan') as LabDamageLog['severity'],
          description: String(data.description || ''),
          status: (data.status || 'Dilaporkan') as LabDamageLog['status'],
        };
      })
      .sort((a, b) => b.report_date.localeCompare(a.report_date) || b.id - a.id);

    const rules: LabRule[] = ruleSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: Number(data.numericId || 0),
          rule_order: Number(data.ruleOrder || 1),
          title: String(data.title || ''),
          description: String(data.description || ''),
        };
      })
      .sort((a, b) => a.rule_order - b.rule_order || a.id - b.id);

    return { schedules, guides, inventory, damages, rules } as T;
  }

  if (pathname === '/lab/schedules' && method === 'POST') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const classId = Number(body.class_id);
    if (!teacherOwnsClass(ctx, classId)) throw new Error('Anda tidak mengampu kelas tersebut.');
    const date = asCleanStr(body.date, 20);
    const timeSlot = asCleanStr(body.time_slot, 60);
    const title = asCleanStr(body.title, 200);
    const status = ['Terjadwal', 'Selesai', 'Dibatalkan'].includes(String(body.status))
      ? String(body.status)
      : 'Terjadwal';
    if (!date || !timeSlot || !title) throw new Error('Tanggal, jam, dan judul praktikum wajib diisi.');

    const className = ctx.classes.find((c) => c.id === classId)?.name || '';
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'labSchedules', `lsch_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        classId,
        className: className.slice(0, 40),
        date,
        timeSlot,
        title,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `labSchedules/lsch_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/lab/schedules/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `lsch_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labSchedules', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Data tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'labSchedules', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `labSchedules/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/lab/guides' && method === 'POST') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const title = asCleanStr(body.title, 200);
    const classLevel = asCleanStr(body.class_level, 40);
    const objective = asCleanStr(body.objective, 1000);
    const toolsMaterials = asCleanStr(body.tools_materials, 1000);
    const procedureSteps = asCleanStr(body.procedure_steps, 2000);
    const safetyNotes = asCleanStr(body.safety_notes, 1000);
    const fileId = body.file_id ? Number(body.file_id) : null;
    if (!title || !classLevel || !objective || !procedureSteps) {
      throw new Error('Judul, kelas, tujuan, dan langkah kerja praktikum wajib diisi.');
    }

    let fileName = '';
    if (fileId) {
      const f = await fetchFileDocByNumericId(fileId, ctx);
      fileName = String(f.originalName || '').slice(0, 200);
    }

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'labGuides', `lguide_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        title,
        classLevel,
        objective,
        toolsMaterials: toolsMaterials || '-',
        procedureSteps,
        safetyNotes,
        fileId,
        fileName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `labGuides/lguide_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/lab/guides/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `lguide_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labGuides', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Petunjuk tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'labGuides', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `labGuides/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/lab/inventory' && method === 'POST') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const itemName = asCleanStr(body.item_name, 160);
    const category = body.category === 'Bahan' ? 'Bahan' : 'Alat';
    const quantity = Math.max(0, Math.min(100000, Math.round(asNum(body.quantity, 0))));
    const unit = asCleanStr(body.unit, 40) || 'Buah';
    const condition = ['Baik', 'Rusak Ringan', 'Habis/Perlu Beli'].includes(String(body.condition))
      ? String(body.condition)
      : 'Baik';
    const location = asCleanStr(body.location, 120) || 'Lemari Lab';
    if (!itemName) throw new Error('Nama alat/bahan wajib diisi.');

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'labInventory', `linv_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        itemName,
        category,
        quantity,
        unit,
        condition,
        location,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `labInventory/linv_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/lab/inventory/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `linv_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labInventory', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Data tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'labInventory', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `labInventory/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/lab/damages' && method === 'POST') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const itemName = asCleanStr(body.item_name, 160);
    const classId = body.class_id ? Number(body.class_id) : null;
    if (classId && !teacherOwnsClass(ctx, classId)) {
      throw new Error('Kelas tidak valid untuk akun Anda.');
    }
    const reportDate = asCleanStr(body.report_date, 20);
    const severity = ['Ringan', 'Sedang', 'Berat'].includes(String(body.severity))
      ? String(body.severity)
      : 'Ringan';
    const description = asCleanStr(body.description, 1000);
    const status = ['Dilaporkan', 'Dalam Perbaikan', 'Selesai'].includes(String(body.status))
      ? String(body.status)
      : 'Dilaporkan';
    if (!itemName || !reportDate || !description) {
      throw new Error('Nama alat, tanggal lapor, dan keterangan kerusakan wajib diisi.');
    }

    const className = classId ? ctx.classes.find((c) => c.id === classId)?.name || '' : '';
    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'labDamageLogs', `ldmg_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        itemName,
        classId,
        className: className.slice(0, 40),
        reportDate,
        severity,
        description,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `labDamageLogs/ldmg_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/lab/damages/') && method === 'PATCH') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `ldmg_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labDamageLogs', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Catatan kerusakan tidak ditemukan atau bukan milik Anda.');
    }
    const status = ['Dilaporkan', 'Dalam Perbaikan', 'Selesai'].includes(String(body.status))
      ? String(body.status)
      : 'Dilaporkan';
    if (snap.data()?.status === 'Selesai') {
      throw new Error('Laporan kerusakan yang sudah selesai terkunci dan tidak dapat diubah lagi.');
    }
    try {
      await updateDoc(doc(db, 'labDamageLogs', docId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `labDamageLogs/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname.startsWith('/lab/damages/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `ldmg_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labDamageLogs', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Catatan kerusakan tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'labDamageLogs', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `labDamageLogs/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname === '/lab/rules' && method === 'POST') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const ruleOrder = Math.max(1, Math.min(500, Math.round(asNum(body.rule_order, 1))));
    const title = asCleanStr(body.title, 160);
    const description = asCleanStr(body.description, 1000);
    if (!title || !description) throw new Error('Judul dan uraian tata tertib wajib diisi.');

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'labRules', `lrule_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        ruleOrder,
        title,
        description,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `labRules/lrule_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/lab/rules/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    requireLab(ctx);
    const docId = `lrule_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'labRules', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Aturan tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'labRules', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `labRules/${docId}`);
    }
    return { ok: true } as T;
  }

  // -----------------------------------------------------------------------
  // DOKUMEN GURU (/documents)
  // -----------------------------------------------------------------------
  if (pathname === '/documents' && method === 'GET') {
    const ctx = await requireSession('guru');
    const [snap, fileMap] = await Promise.all([
      getTeacherOwnedDocs('teacherDocuments', ctx.uid),
      getFileNameMap(ctx.uid),
    ]);
    const documents: TeacherDocument[] = snap.docs
      .map((d) => {
        const data = d.data();
        const fileId = data.fileId ? Number(data.fileId) : null;
        return {
          id: Number(data.numericId || 0),
          category: (data.category || 'Refleksi Mengajar') as TeacherDocument['category'],
          title: String(data.title || ''),
          doc_date: String(data.docDate || ''),
          due_date: String(data.dueDate || ''),
          notes: String(data.notes || ''),
          status: data.status === 'Draf' ? ('Draf' as const) : ('Lengkap' as const),
          file_id: fileId,
          file_name: fileId ? fileMap.get(fileId) || String(data.fileName || '') || null : null,
        };
      })
      .sort((a, b) => b.doc_date.localeCompare(a.doc_date) || b.id - a.id);

    return { documents } as T;
  }

  if (pathname === '/documents' && method === 'POST') {
    const ctx = await requireSession('guru');
    const category = asCleanStr(body.category, 40);
    const title = asCleanStr(body.title, 200);
    const docDate = asCleanStr(body.doc_date, 20);
    const dueDate = asCleanStr(body.due_date, 20);
    const notes = asCleanStr(body.notes, 1000);
    const status = body.status === 'Draf' ? 'Draf' : 'Lengkap';
    const fileId = body.file_id ? Number(body.file_id) : null;

    if (!['SK Tugas', 'Refleksi Mengajar', 'Dokumen Kinerja', 'Sertifikat'].includes(category) || !title || !docDate) {
      throw new Error('Kategori, judul dokumen, dan tanggal wajib diisi.');
    }

    let fileName = '';
    if (fileId) {
      const f = await fetchFileDocByNumericId(fileId, ctx);
      fileName = String(f.originalName || '').slice(0, 200);
    }

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'teacherDocuments', `tdoc_${numericId}`), {
        numericId,
        ownerUid: ctx.uid,
        category,
        title,
        docDate,
        dueDate,
        notes,
        status,
        fileId,
        fileName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `teacherDocuments/tdoc_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/documents/') && method === 'PUT') {
    const ctx = await requireSession('guru');
    const docId = `tdoc_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'teacherDocuments', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Dokumen tidak ditemukan atau bukan milik Anda.');
    }
    const existingData = snap.data();
    const category = asCleanStr(body.category, 40) || String(existingData.category || 'Refleksi Mengajar');
    const title = asCleanStr(body.title, 200);
    const docDate = asCleanStr(body.doc_date, 20);
    const dueDate = asCleanStr(body.due_date, 20);
    const notes = asCleanStr(body.notes, 1000);
    const status = body.status === 'Draf' ? 'Draf' : 'Lengkap';
    const reqFileId = body.file_id ? Number(body.file_id) : null;
    const finalFileId = reqFileId ?? (existingData.fileId ? Number(existingData.fileId) : null);
    let finalFileName = String(existingData.fileName || '');
    if (reqFileId && reqFileId !== existingData.fileId) {
      const f = await fetchFileDocByNumericId(reqFileId, ctx);
      finalFileName = String(f.originalName || '').slice(0, 200);
    }

    if (!title || !docDate) throw new Error('Judul dan tanggal wajib diisi.');

    try {
      await updateDoc(doc(db, 'teacherDocuments', docId), {
        category,
        title,
        docDate,
        dueDate,
        notes,
        status,
        fileId: finalFileId,
        fileName: finalFileName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacherDocuments/${docId}`);
    }
    return { ok: true } as T;
  }

  if (pathname.startsWith('/documents/') && method === 'DELETE') {
    const ctx = await requireSession('guru');
    const docId = `tdoc_${Number(pathname.split('/').pop())}`;
    const snap = await getDoc(doc(db, 'teacherDocuments', docId));
    if (!snap.exists() || snap.data()?.ownerUid !== ctx.uid) {
      throw new Error('Dokumen tidak ditemukan atau bukan milik Anda.');
    }
    try {
      await deleteDoc(doc(db, 'teacherDocuments', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teacherDocuments/${docId}`);
    }
    return { ok: true } as T;
  }

  // -----------------------------------------------------------------------
  // ADMIN SEKOLAH (/admin/*)
  // -----------------------------------------------------------------------
  if (pathname === '/admin/overview' && method === 'GET') {
    const ctx = await requireSession('admin');
    try {
      const [ySnap, sSnap, cSnap, tSnap, stSnap] = await Promise.all([
        listCollectionForAdmin('academicYears', ctx, 'memberUids'),
        listCollectionForAdmin('subjects', ctx, 'memberUids'),
        listCollectionForAdmin('classes', ctx, 'adminUids'),
        listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
        listCollectionForAdmin('students', ctx, 'adminUids'),
      ]);

      const academicYears = ySnap.docs
        .map(mapYearDoc)
        .sort((a, b) => b.is_active - a.is_active || b.id - a.id);
      const yearById = new Map(academicYears.map((y) => [y.id, y]));

      const subjects = sSnap.docs
        .map(mapSubjectDoc)
        .sort((a, b) => a.name.localeCompare(b.name));
      const subjectById = new Map(subjects.map((s) => [s.id, s]));

      const studentCountByClass = new Map<number, number>();
      const studentsRaw = stSnap.docs.map((d) => {
        const data = d.data();
        const cid = Number(data.classId || 0);
        studentCountByClass.set(cid, (studentCountByClass.get(cid) || 0) + 1);
        return {
          id: Number(data.numericId || 0),
          nis: String(data.nis || ''),
          name: String(data.name || ''),
          gender: data.gender === 'P' ? ('P' as const) : ('L' as const),
          class_id: cid,
          class_name: String(data.className || ''),
          class_jurusan: String(data.classJurusan || ''),
        };
      });

      const classes: ClassItem[] = cSnap.docs
        .map((d) => {
          const data = d.data();
          const cid = Number(data.numericId || 0);
          const yr = yearById.get(Number(data.academicYearId || 1));
          return {
            id: cid,
            name: String(data.name || ''),
            grade_level: String(data.gradeLevel || ''),
            jurusan: String(data.jurusan || ''),
            academic_year_id: Number(data.academicYearId || 1),
            academic_year_name: yr?.name || '',
            semester: yr?.semester || '',
            student_count: studentCountByClass.get(cid) || 0,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const classById = new Map(classes.map((c) => [c.id, c]));

      const students: Student[] = studentsRaw
        .map((s) => {
          const cls = classById.get(s.class_id);
          return {
            ...s,
            class_name: cls?.name || s.class_name,
            class_jurusan: cls?.jurusan || s.class_jurusan,
          };
        })
        .sort((a, b) => (a.class_name || '').localeCompare(b.class_name || '') || a.name.localeCompare(b.name));

      const teachers = tSnap.docs
        .map((d) => {
          const data = d.data();
          const subj = subjectById.get(Number(data.subjectId || 0));
          const email = String(data.email || '');
          return {
            id: Number(data.numericId || 0),
            name: String(data.name || ''),
            username: String(data.username || authEmailToUsername(email)),
            email,
            nip: String(data.nip || ''),
            has_auth: Boolean(data.authUid),
            is_synthetic_email: isSyntheticUsernameEmail(email),
            subject_id: data.subjectId ? Number(data.subjectId) : null,
            subject_name: subj?.name || String(data.subjectName || ''),
            accent_color: subj?.accent_color || String(data.accentColor || '#0D6EFD'),
            has_lab: (subj ? Boolean(subj.has_lab) : Boolean(data.hasLab)) ? 1 : 0,
            is_active: data.isActive ? 1 : 0,
            class_ids: Array.isArray(data.classIds) ? data.classIds.map(Number) : [],
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      return { academicYears, subjects, classes, teachers, students } as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin/overview');
    }
  }

  if (pathname === '/admin/academic-years' && method === 'POST') {
    const ctx = await requireSession('admin');
    const name = asCleanStr(body.name, 30);
    const semester = body.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const startDate = asCleanStr(body.start_date, 20);
    const endDate = asCleanStr(body.end_date, 20);
    const isActive = Boolean(body.is_active);
    if (!name || !startDate || !endDate) {
      throw new Error('Nama tahun ajaran, tanggal mulai, dan tanggal selesai wajib diisi.');
    }

    const [teachersSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    const activeTeacherDocs = teachersSnap.docs.filter((d) => d.data().isActive === true);
    const memberEmails = Array.from(
      new Set(
        activeTeacherDocs
          .map((d) => String(d.data().email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const memberUids = Array.from(
      new Set([
        ...adminUids,
        ...activeTeacherDocs.map((d) => String(d.data().authUid || '').trim()).filter(Boolean),
      ])
    ).sort();

    const numericId = nextNumericId();
    if (isActive) {
      const ySnap = await listCollectionForAdmin('academicYears', ctx, 'memberUids');
      const batch = writeBatch(db);
      for (const d of ySnap.docs) {
        if (d.data().isActive) batch.update(d.ref, { isActive: false, updatedAt: serverTimestamp() });
      }
      await batch.commit();
    }

    try {
      await setDoc(doc(db, 'academicYears', `year_${numericId}`), {
        numericId,
        name,
        semester,
        isActive,
        startDate,
        endDate,
        memberEmails,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `academicYears/year_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/admin/academic-years/') && pathname.endsWith('/activate') && method === 'PATCH') {
    const ctx = await requireSession('admin');
    const id = Number(pathname.split('/')[3]);
    const ySnap = await listCollectionForAdmin('academicYears', ctx, 'memberUids');
    const target = ySnap.docs.find((d) => Number(d.data().numericId) === id);
    if (!target) throw new Error('Tahun ajaran tidak ditemukan.');

    const batch = writeBatch(db);
    for (const d of ySnap.docs) {
      batch.update(d.ref, { isActive: d.id === target.id, updatedAt: serverTimestamp() });
    }
    batch.update(doc(db, 'schoolMeta', 'seed'), {
      activeYearNumericId: id,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'academicYears');
    }
    return { ok: true } as T;
  }

  if (pathname === '/admin/subjects' && method === 'POST') {
    const ctx = await requireSession('admin');
    const code = asCleanStr(body.code, 20).toUpperCase();
    const name = asCleanStr(body.name, 80);
    const accentColor = asCleanStr(body.accent_color, 20) || '#059669';
    const hasLab = Boolean(body.has_lab);
    if (!code || !name) throw new Error('Kode dan nama mata pelajaran wajib diisi.');

    const [sSnap, tSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('subjects', ctx, 'memberUids'),
      listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    const dup = sSnap.docs.find(
      (d) =>
        String(d.data().code || '').toUpperCase() === code ||
        String(d.data().name || '').toLowerCase() === name.toLowerCase()
    );
    if (dup) throw new Error('Kode atau nama mata pelajaran sudah digunakan.');

    const activeTeacherDocs = tSnap.docs.filter((d) => d.data().isActive === true);
    const memberEmails = Array.from(
      new Set(
        activeTeacherDocs
          .map((d) => String(d.data().email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const memberUids = Array.from(
      new Set([
        ...adminUids,
        ...activeTeacherDocs.map((d) => String(d.data().authUid || '').trim()).filter(Boolean),
      ])
    ).sort();

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'subjects', `subj_${numericId}`), {
        numericId,
        code,
        name,
        accentColor,
        hasLab,
        memberEmails,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `subjects/subj_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/admin/subjects/') && method === 'DELETE') {
    const ctx = await requireSession('admin');
    const id = Number(pathname.split('/').pop());
    const sSnap = await listCollectionForAdmin('subjects', ctx, 'memberUids');
    const target = sSnap.docs.find((d) => Number(d.data().numericId) === id);
    if (target) {
      try {
        await deleteDoc(target.ref);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `subjects/${target.id}`);
      }
    }
    return { ok: true } as T;
  }

  if (pathname === '/admin/classes' && method === 'POST') {
    const ctx = await requireSession('admin');
    const name = asCleanStr(body.name, 40);
    const gradeLevel = asCleanStr(body.grade_level, 20);
    const jurusan = asCleanStr(body.jurusan, 40);
    const academicYearId = body.academic_year_id ? Number(body.academic_year_id) : ctx.activeYear?.id ?? 1;
    if (!name || !gradeLevel) throw new Error('Nama kelas dan tingkat kelas wajib diisi.');

    const [cSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('classes', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    const dup = cSnap.docs.find(
      (d) =>
        String(d.data().name || '').toLowerCase() === name.toLowerCase() &&
        Number(d.data().academicYearId) === academicYearId
    );
    if (dup) throw new Error('Nama kelas sudah ada pada tahun ajaran ini.');

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'classes', `class_${numericId}`), {
        numericId,
        name,
        gradeLevel,
        jurusan,
        academicYearId,
        teacherEmails: [],
        teacherUids: [],
        adminUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `classes/class_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/admin/classes/') && method === 'DELETE') {
    const ctx = await requireSession('admin');
    const id = Number(pathname.split('/').pop());
    const cSnap = await listCollectionForAdmin('classes', ctx, 'adminUids');
    const target = cSnap.docs.find((d) => Number(d.data().numericId) === id);
    if (target) {
      try {
        await deleteDoc(target.ref);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `classes/${target.id}`);
      }
    }
    return { ok: true } as T;
  }

  // Helper to resolve or create a subject when adding/editing a teacher
  async function resolveSubjectForTeacher(
    ctx: SessionContext,
    reqBody: Record<string, unknown>
  ): Promise<{
    subjectId: number;
    subjectName: string;
    subjectCode: string;
    accentColor: string;
    hasLab: boolean;
  }> {
    const sSnap = await listCollectionForAdmin('subjects', ctx, 'memberUids');
    const existingSubjects = sSnap.docs.map(mapSubjectDoc);

    const newSubj = reqBody.new_subject as Record<string, unknown> | undefined;
    if (newSubj && typeof newSubj === 'object') {
      const subjName = asCleanStr(newSubj.name, 80);
      if (!subjName) throw new Error('Nama mata pelajaran baru wajib diisi.');
      const matchName = existingSubjects.find((s) => s.name.toLowerCase() === subjName.toLowerCase());
      if (matchName) {
        return {
          subjectId: matchName.id,
          subjectName: matchName.name,
          subjectCode: matchName.code,
          accentColor: matchName.accent_color,
          hasLab: Boolean(matchName.has_lab),
        };
      }

      const rawCode = asCleanStr(newSubj.code, 20)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (rawCode && existingSubjects.some((s) => s.code.toUpperCase() === rawCode)) {
        throw new Error(`Kode mata pelajaran "${rawCode}" sudah digunakan.`);
      }

      let code = rawCode;
      if (!code) {
        const words = subjName
          .toUpperCase()
          .replace(/[^A-Z0-9\s]/g, ' ')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        let base = words.length >= 2 ? words.map((w) => w[0]).join('').slice(0, 6) : (words[0] || 'MPL').slice(0, 4);
        if (base.length < 2) base = 'MPL';
        code = base;
        let idx = 2;
        while (existingSubjects.some((s) => s.code.toUpperCase() === code)) {
          code = `${base.slice(0, 12)}${idx}`;
          idx++;
        }
      }

      const accentColor = asCleanStr(newSubj.accent_color, 20) || '#0D9488';
      const hasLab = Boolean(newSubj.has_lab);
      const numericId = nextNumericId();

      const [tSnap, adminUids] = await Promise.all([
        listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
        getAdminUidsFromMeta(ctx.uid),
      ]);
      const activeDocs = tSnap.docs.filter((d) => d.data().isActive === true);
      const memberEmails = Array.from(
        new Set(
          activeDocs
            .map((d) => String(d.data().email || '').trim().toLowerCase())
            .filter(Boolean)
        )
      );
      const memberUids = Array.from(
        new Set([
          ...adminUids,
          ...activeDocs.map((d) => String(d.data().authUid || '').trim()).filter(Boolean),
        ])
      ).sort();

      await setDoc(doc(db, 'subjects', `subj_${numericId}`), {
        numericId,
        code,
        name: subjName,
        accentColor,
        hasLab,
        memberEmails,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return { subjectId: numericId, subjectName: subjName, subjectCode: code, accentColor, hasLab };
    }

    const sid = Number(reqBody.subject_id || 0);
    const chosen = existingSubjects.find((s) => s.id === sid);
    if (!chosen) throw new Error('Mata pelajaran wajib dipilih atau diisi.');
    return {
      subjectId: chosen.id,
      subjectName: chosen.name,
      subjectCode: chosen.code,
      accentColor: chosen.accent_color,
      hasLab: Boolean(chosen.has_lab),
    };
  }

  if (pathname === '/admin/teachers' && method === 'POST') {
    const ctx = await requireSession('admin');
    const name = asCleanStr(body.name, 120);
    const rawLogin = asCleanStr(body.username ?? body.email, 160).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const nip = asCleanStr(body.nip, 40);
    const classIds = Array.isArray(body.class_ids) ? body.class_ids.map(Number).slice(0, 60) : [];

    const authEmail = usernameToAuthEmail(rawLogin);
    const cleanUsername = authEmailToUsername(authEmail);

    if (!name || !cleanUsername || cleanUsername.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) {
      throw new Error('Nama lengkap dan username login guru (minimal 3 karakter) wajib diisi.');
    }
    if (!password || password.length < 8) {
      throw new Error('Kata sandi awal guru wajib diisi (minimal 8 karakter).');
    }
    if (authEmail === ADMIN_BOOTSTRAP_EMAIL || authEmail === ctx.email) {
      throw new Error('Username atau email ini sudah digunakan sebagai akun Admin Sekolah.');
    }

    const [tSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    if (
      tSnap.docs.some(
        (d) =>
          String(d.data().email || '').toLowerCase() === authEmail ||
          String(d.data().username || '').toLowerCase() === cleanUsername
      )
    ) {
      throw new Error(`Username "${cleanUsername}" sudah terdaftar pada Data Guru.`);
    }

    const subj = await resolveSubjectForTeacher(ctx, body);
    const numericId = nextNumericId();
    const docId = `teacher_${numericId}`;

    let teacherUid = '';
    let provUser: import('firebase/auth').User | null = null;
    try {
      const cred = await createUserWithEmailAndPassword(provisionAuth, authEmail, password);
      provUser = cred.user;
      teacherUid = cred.user.uid;
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'Gagal membuat akun login guru di Firebase Auth.'));
    }

    try {
      await setDoc(doc(db, 'teacherProfiles', docId), {
        numericId,
        name,
        username: cleanUsername,
        email: authEmail,
        nip,
        authUid: teacherUid,
        adminUids,
        subjectId: subj.subjectId,
        subjectName: subj.subjectName.slice(0, 80),
        subjectCode: subj.subjectCode.slice(0, 20),
        accentColor: subj.accentColor.slice(0, 20),
        hasLab: subj.hasLab,
        isActive: true,
        classIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'userBindings', teacherUid), {
        uid: teacherUid,
        email: authEmail,
        role: 'guru',
        teacherDocId: docId,
        numericTeacherId: numericId,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (provUser) {
        await deleteUser(provUser).catch(() => {});
      }
      handleFirestoreError(err, OperationType.CREATE, `teacherProfiles/${docId}`);
    } finally {
      await signOut(provisionAuth).catch(() => {});
    }

    await syncAllMemberAndClassAccess(ctx.uid);
    return { id: numericId, subject_id: subj.subjectId, username: cleanUsername, email: authEmail } as T;
  }

  if (pathname.startsWith('/admin/teachers/') && pathname.endsWith('/reset-password') && method === 'POST') {
    const ctx = await requireSession('admin');
    const parts = pathname.split('/');
    const teacherId = Number(parts[3]);
    const tSnap = await listCollectionForAdmin('teacherProfiles', ctx, 'adminUids');
    const targetDoc = tSnap.docs.find((d) => Number(d.data().numericId) === teacherId);
    if (!targetDoc) throw new Error('Data guru tidak ditemukan.');
    const tData = targetDoc.data();
    const teacherEmail = String(tData.email || '').trim().toLowerCase();

    if (isSyntheticUsernameEmail(teacherEmail)) {
      throw new Error(
        `Akun guru menggunakan username "${tData.username || authEmailToUsername(teacherEmail)}" (tanpa email pribadi). Minta guru mengubah kata sandi dari menu Pengaturan setelah login.`
      );
    }

    try {
      await sendPasswordResetEmail(auth, teacherEmail);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err, 'Gagal mengirim email reset kata sandi.'));
    }
    return { ok: true, email: teacherEmail } as T;
  }

  if (pathname.startsWith('/admin/teachers/') && method === 'PUT') {
    const ctx = await requireSession('admin');
    const teacherId = Number(pathname.split('/').pop());
    const [tSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('teacherProfiles', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    const targetDoc = tSnap.docs.find((d) => Number(d.data().numericId) === teacherId);
    if (!targetDoc) throw new Error('Data guru tidak ditemukan.');

    const existing = targetDoc.data();
    const name = asCleanStr(body.name, 120);
    const nip = asCleanStr(body.nip, 40);
    const rawLogin = asCleanStr(body.username ?? body.email, 160).toLowerCase();
    const newPassword = typeof body.password === 'string' ? body.password : '';
    const existingEmail = String(existing.email || '').toLowerCase();
    const existingAuthUid = String(existing.authUid || '');

    const authEmail = existingAuthUid
      ? existingEmail
      : rawLogin
      ? usernameToAuthEmail(rawLogin)
      : existingEmail;
    const cleanUsername = existingAuthUid
      ? String(existing.username || authEmailToUsername(existingEmail))
      : authEmailToUsername(authEmail);

    const isActive = body.is_active === false ? false : true;
    const classIds = Array.isArray(body.class_ids) ? body.class_ids.map(Number).slice(0, 60) : [];

    if (!name || !cleanUsername || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) {
      throw new Error('Nama guru dan username/email yang valid wajib diisi.');
    }
    if (
      tSnap.docs.some(
        (d) =>
          d.id !== targetDoc.id &&
          (String(d.data().email || '').toLowerCase() === authEmail ||
            String(d.data().username || '').toLowerCase() === cleanUsername)
      )
    ) {
      throw new Error(`Username "${cleanUsername}" sudah digunakan guru lain.`);
    }

    const subj = await resolveSubjectForTeacher(ctx, body);

    // Allow Admin to activate Email/Password login for legacy Google-only teachers without authUid yet
    let nextAuthUid = existingAuthUid;
    if (!existingAuthUid && newPassword) {
      if (newPassword.length < 8) {
        throw new Error('Kata sandi baru minimal 8 karakter.');
      }
      try {
        const cred = await createUserWithEmailAndPassword(provisionAuth, authEmail, newPassword);
        nextAuthUid = cred.user.uid;
        await setDoc(doc(db, 'userBindings', nextAuthUid), {
          uid: nextAuthUid,
          email: authEmail,
          role: 'guru',
          teacherDocId: targetDoc.id,
          numericTeacherId: Number(existing.numericId || 1),
          isActive,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err, 'Gagal mengaktifkan kata sandi login untuk guru ini.'));
      } finally {
        await signOut(provisionAuth).catch(() => {});
      }
    }

    try {
      await updateDoc(targetDoc.ref, {
        name,
        username: cleanUsername,
        email: authEmail,
        nip,
        authUid: nextAuthUid,
        adminUids,
        subjectId: subj.subjectId,
        subjectName: subj.subjectName.slice(0, 80),
        subjectCode: subj.subjectCode.slice(0, 20),
        accentColor: subj.accentColor.slice(0, 20),
        hasLab: subj.hasLab,
        isActive,
        classIds,
        updatedAt: serverTimestamp(),
      });

      if (existingAuthUid) {
        const bindingRef = doc(db, 'userBindings', existingAuthUid);
        const bSnap = await getDoc(bindingRef);
        if (bSnap.exists()) {
          await updateDoc(bindingRef, {
            isActive,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacherProfiles/${targetDoc.id}`);
    }

    await syncAllMemberAndClassAccess(ctx.uid);
    return { ok: true, subject_id: subj.subjectId } as T;
  }

  if (pathname.startsWith('/admin/teachers/') && method === 'DELETE') {
    const ctx = await requireSession('admin');
    const teacherId = Number(pathname.split('/').pop());
    const tSnap = await listCollectionForAdmin('teacherProfiles', ctx, 'adminUids');
    const targetDoc = tSnap.docs.find((d) => Number(d.data().numericId) === teacherId);
    if (targetDoc) {
      const authUid = String(targetDoc.data().authUid || '');
      try {
        await deleteDoc(targetDoc.ref);
        if (authUid) {
          const bRef = doc(db, 'userBindings', authUid);
          const bSnap = await getDoc(bRef);
          if (bSnap.exists()) await deleteDoc(bRef);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `teacherProfiles/${targetDoc.id}`);
      }
      await syncAllMemberAndClassAccess(ctx.uid);
    }
    return { ok: true } as T;
  }

  if (pathname === '/admin/students' && method === 'POST') {
    const ctx = await requireSession('admin');
    const nis = asCleanStr(body.nis, 30);
    const name = asCleanStr(body.name, 120);
    const gender = body.gender === 'P' ? 'P' : 'L';
    const classId = Number(body.class_id);
    if (!nis || !name || !classId) throw new Error('NIS, nama siswa, dan kelas wajib diisi.');

    const [cSnap, stSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('classes', ctx, 'adminUids'),
      listCollectionForAdmin('students', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);
    if (stSnap.docs.some((d) => String(d.data().nis || '') === nis)) {
      throw new Error('NIS sudah terdaftar.');
    }
    const clsDoc = cSnap.docs.find((d) => Number(d.data().numericId) === classId);
    if (!clsDoc) throw new Error('Kelas tidak valid.');
    const cls = clsDoc.data();

    const numericId = nextNumericId();
    try {
      await setDoc(doc(db, 'students', `student_${numericId}`), {
        numericId,
        nis,
        name,
        gender,
        classId,
        className: String(cls.name || '').slice(0, 40),
        classJurusan: String(cls.jurusan || '').slice(0, 40),
        teacherEmails: Array.isArray(cls.teacherEmails) ? cls.teacherEmails : [],
        teacherUids: Array.isArray(cls.teacherUids) ? cls.teacherUids : [],
        adminUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `students/student_${numericId}`);
    }
    return { id: numericId } as T;
  }

  if (pathname.startsWith('/admin/students/') && method === 'DELETE') {
    const ctx = await requireSession('admin');
    const studentId = Number(pathname.split('/').pop());
    const stSnap = await listCollectionForAdmin('students', ctx, 'adminUids');
    const targetDoc = stSnap.docs.find((d) => Number(d.data().numericId) === studentId);
    if (targetDoc) {
      try {
        await deleteDoc(targetDoc.ref);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `students/${targetDoc.id}`);
      }
    }
    return { ok: true } as T;
  }

  if (pathname === '/admin/students/import' && method === 'POST') {
    const ctx = await requireSession('admin');
    const parsedItems = Array.isArray(body.items)
      ? (body.items as Array<{
          rowNum?: number;
          nis: string;
          name: string;
          gender: 'L' | 'P';
          className: string;
          jurusan?: string;
        }>)
      : [];

    if (parsedItems.length === 0) {
      throw new Error('Tidak ada baris data siswa yang dapat diimpor.');
    }

    const activeYearId = ctx.activeYear?.id ?? 1;
    const [cSnap, stSnap, adminUids] = await Promise.all([
      listCollectionForAdmin('classes', ctx, 'adminUids'),
      listCollectionForAdmin('students', ctx, 'adminUids'),
      getAdminUidsFromMeta(ctx.uid),
    ]);

    const classByLowerName = new Map<
      string,
      { numericId: number; name: string; jurusan: string; teacherEmails: string[]; teacherUids: string[] }
    >();
    let maxClassId = 0;
    for (const d of cSnap.docs) {
      const c = d.data();
      const cid = Number(c.numericId || 0);
      if (cid > maxClassId) maxClassId = cid;
      classByLowerName.set(String(c.name || '').trim().toLowerCase(), {
        numericId: cid,
        name: String(c.name || ''),
        jurusan: String(c.jurusan || ''),
        teacherEmails: Array.isArray(c.teacherEmails) ? c.teacherEmails.map(String) : [],
        teacherUids: Array.isArray(c.teacherUids) ? c.teacherUids.map(String) : [],
      });
    }

    const studentDocByNis = new Map<string, string>();
    let maxStudentId = 0;
    for (const d of stSnap.docs) {
      const s = d.data();
      const sid = Number(s.numericId || 0);
      if (sid > maxStudentId) maxStudentId = sid;
      studentDocByNis.set(String(s.nis || '').trim(), d.id);
    }

    const newClassOps: Array<{ docId: string; data: Record<string, unknown> }> = [];
    const studentOps: Array<{ docId: string; isUpdate: boolean; data: Record<string, unknown> }> = [];
    let importedCount = 0;
    let updatedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < parsedItems.length; i++) {
      const item = parsedItems[i];
      const rowNum = item.rowNum || i + 2;
      const nis = asCleanStr(item.nis, 30);
      const name = asCleanStr(item.name, 120);
      const className = asCleanStr(item.className, 40);
      const jurusan = asCleanStr(item.jurusan || '', 40);
      const gender: 'L' | 'P' = item.gender === 'P' ? 'P' : 'L';

      if (!nis || !name || !className) {
        errors.push(`Baris ${rowNum}: Kolom NIS/NISN, Nama, dan Kelas wajib terisi.`);
        continue;
      }

      let clsInfo = classByLowerName.get(className.toLowerCase());
      if (!clsInfo) {
        maxClassId += 1;
        const cid = maxClassId;
        clsInfo = {
          numericId: cid,
          name: className,
          jurusan,
          teacherEmails: [],
          teacherUids: [],
        };
        classByLowerName.set(className.toLowerCase(), clsInfo);
        newClassOps.push({
          docId: `class_${cid}`,
          data: {
            numericId: cid,
            name: className,
            gradeLevel: deriveGradeLevel(className),
            jurusan,
            academicYearId: activeYearId,
            teacherEmails: [],
            teacherUids: [],
            adminUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }

      const existingDocId = studentDocByNis.get(nis);
      if (existingDocId) {
        updatedCount++;
        studentOps.push({
          docId: existingDocId,
          isUpdate: true,
          data: {
            name,
            gender,
            classId: clsInfo.numericId,
            className: clsInfo.name.slice(0, 40),
            classJurusan: clsInfo.jurusan.slice(0, 40),
            teacherEmails: clsInfo.teacherEmails,
            teacherUids: clsInfo.teacherUids,
            adminUids,
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        importedCount++;
        maxStudentId += 1;
        const sid = maxStudentId;
        const newDocId = `student_${sid}`;
        studentDocByNis.set(nis, newDocId);
        studentOps.push({
          docId: newDocId,
          isUpdate: false,
          data: {
            numericId: sid,
            nis,
            name,
            gender,
            classId: clsInfo.numericId,
            className: clsInfo.name.slice(0, 40),
            classJurusan: clsInfo.jurusan.slice(0, 40),
            teacherEmails: clsInfo.teacherEmails,
            teacherUids: clsInfo.teacherUids,
            adminUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    for (let i = 0; i < newClassOps.length; i += 400) {
      const chunk = newClassOps.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, 'classes', op.docId), op.data);
      }
      await batch.commit();
    }

    for (let i = 0; i < studentOps.length; i += 400) {
      const chunk = studentOps.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'students', op.docId);
        if (op.isUpdate) batch.update(ref, op.data);
        else batch.set(ref, op.data);
      }
      await batch.commit();
    }

    return { importedCount, updatedCount, errors } as T;
  }

  throw new Error(`Operasi tidak dikenali: ${method} ${pathname}`);
}
