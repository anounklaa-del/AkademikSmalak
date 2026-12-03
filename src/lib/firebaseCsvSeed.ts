import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_BOOTSTRAP_EMAIL, auth, db, handleFirestoreError, OperationType } from './firebase.ts';

export interface CsvStudentRecord {
  no: string;
  noPeserta: string;
  nisn: string;
  name: string;
  className: string;
  jurusan: string;
  gradeLevel: 'X' | 'XI' | 'XII';
  gender: 'L' | 'P';
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

export function deriveGradeLevel(className: string): 'X' | 'XI' | 'XII' {
  const upper = className.trim().toUpperCase();
  if (upper.startsWith('XII')) return 'XII';
  if (upper.startsWith('XI')) return 'XI';
  return 'X';
}

export function parseStudentCsvText(rawText: string): CsvStudentRecord[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headerCols = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const hasExamHeader = headerCols.some((h) => h.includes('nisn') || h.includes('nama peserta'));
  if (!hasExamHeader) return [];

  const records: CsvStudentRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i];
    if (line.startsWith('"') && line.endsWith('"') && line.includes('""')) {
      line = line.slice(1, -1).replace(/""/g, '"');
    }
    const cols = splitCsvLine(line);
    if (cols.length < 7) continue;

    const no = cols[0] || '';
    const noPeserta = cols[1] || '';
    const nisn = (cols[2] || noPeserta || no).trim().slice(0, 30);
    const name = (cols[3] || '').trim().slice(0, 120);
    const className = (cols[4] || '').trim().slice(0, 40);
    const jurusan = (cols[5] || '').trim().slice(0, 40);
    const genderRaw = (cols[6] || 'L').trim().toUpperCase();
    const gender: 'L' | 'P' = genderRaw.startsWith('P') ? 'P' : 'L';

    if (!nisn || !name || !className) continue;

    records.push({
      no,
      noPeserta,
      nisn,
      name,
      className,
      jurusan,
      gradeLevel: deriveGradeLevel(className),
      gender,
    });
  }

  return records;
}

async function fetchBundledStudentCsv(): Promise<CsvStudentRecord[]> {
  const res = await fetch('/assets/aistudio/Data_Peserta_Ujian_SMAN1ALALAK_622Siswa_85e50a32.csv');
  if (!res.ok) {
    throw new Error('Gagal memuat berkas data siswa SMAN 1 Alalak (CSV).');
  }
  const text = await res.text();
  return parseStudentCsvText(text);
}

export async function ensureAdminSeeded(
  adminUid: string,
  adminEmail: string,
  displayName?: string | null
): Promise<void> {
  const normalizedEmail = adminEmail.trim().toLowerCase();
  const isBootstrapGoogle =
    normalizedEmail === ADMIN_BOOTSTRAP_EMAIL && auth.currentUser?.emailVerified === true;

  let metaSnap;
  try {
    metaSnap = await getDoc(doc(db, 'schoolMeta', 'seed'));
  } catch {
    metaSnap = null;
  }

  const adminRef = doc(db, 'admins', adminUid);
  const bindingRef = doc(db, 'userBindings', adminUid);
  const metaRef = doc(db, 'schoolMeta', 'seed');

  // Case A: First-ever Admin setup when schoolMeta/seed does not exist yet
  if (!metaSnap || !metaSnap.exists()) {
    const batch = writeBatch(db);
    batch.set(adminRef, {
      uid: adminUid,
      email: normalizedEmail,
      name: (displayName?.trim() || 'Admin SMA Negeri 1 Alalak').slice(0, 120),
      nip: 'ADM-SMAN1ALALAK',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(bindingRef, {
      uid: adminUid,
      email: normalizedEmail,
      role: 'admin',
      teacherDocId: '',
      numericTeacherId: 0,
      isActive: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(metaRef, {
      initialized: false,
      activeYearNumericId: 1,
      adminEmail: normalizedEmail,
      adminUids: [adminUid],
      memberEmails: [],
      memberUids: [adminUid],
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${adminUid}`);
    }
  } else {
    // Case B: schoolMeta/seed exists; ensure admin profile & UID lists include this Admin
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: adminUid,
          email: normalizedEmail,
          name: (displayName?.trim() || 'Admin SMA Negeri 1 Alalak').slice(0, 120),
          nip: 'ADM-SMAN1ALALAK',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await setDoc(bindingRef, {
        uid: adminUid,
        email: normalizedEmail,
        role: 'admin',
        teacherDocId: '',
        numericTeacherId: 0,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${adminUid}`);
    }
  }

  // Re-read schoolMeta/seed cleanly as authorized Admin
  try {
    metaSnap = await getDoc(metaRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'schoolMeta/seed');
  }

  const metaData = metaSnap.data() || {};
  const existingAdminUids: string[] = Array.isArray(metaData.adminUids)
    ? metaData.adminUids.map(String).filter(Boolean)
    : [];
  const adminUids = existingAdminUids.includes(adminUid)
    ? existingAdminUids
    : [...existingAdminUids, adminUid];

  const existingMemberUids: string[] = Array.isArray(metaData.memberUids)
    ? metaData.memberUids.map(String).filter(Boolean)
    : [];
  const memberUids = existingMemberUids.includes(adminUid)
    ? existingMemberUids
    : [...existingMemberUids, adminUid];

  if (metaData.initialized === true) {
    if (!existingAdminUids.includes(adminUid) || !existingMemberUids.includes(adminUid)) {
      await updateDoc(metaRef, {
        adminUids,
        memberUids,
        updatedAt: serverTimestamp(),
      });
    }
    return;
  }

  // Seed academic years, subjects, 20 classes & 622 CSV students
  const records = await fetchBundledStudentCsv();

  const colQuery = <T extends string>(colName: T) =>
    isBootstrapGoogle
      ? getDocs(collection(db, colName))
      : getDocs(query(collection(db, colName), where('memberUids', 'array-contains', adminUid)));

  const classStudentQuery = <T extends string>(colName: T) =>
    isBootstrapGoogle
      ? getDocs(collection(db, colName))
      : getDocs(query(collection(db, colName), where('adminUids', 'array-contains', adminUid)));

  const [existingYearsSnap, existingSubjectsSnap, existingClassesSnap, existingTeachersSnap] =
    await Promise.all([
      colQuery('academicYears'),
      colQuery('subjects'),
      classStudentQuery('classes'),
      classStudentQuery('teacherProfiles'),
    ]);

  const memberEmails = existingTeachersSnap.docs
    .map((d) => String(d.data()?.email || '').trim().toLowerCase())
    .filter(Boolean);
  const teacherUids = existingTeachersSnap.docs
    .map((d) => String(d.data()?.authUid || '').trim())
    .filter(Boolean);
  const combinedMemberUids = Array.from(new Set([...adminUids, ...teacherUids]));

  type BatchOp = {
    path: [string, string];
    data: Record<string, unknown>;
  };

  const ops: BatchOp[] = [];

  if (existingYearsSnap.empty) {
    ops.push({
      path: ['academicYears', 'year_1'],
      data: {
        numericId: 1,
        name: '2026/2027',
        semester: 'Ganjil',
        isActive: true,
        startDate: '2026-07-13',
        endDate: '2026-12-18',
        memberEmails,
        memberUids: combinedMemberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    ops.push({
      path: ['academicYears', 'year_2'],
      data: {
        numericId: 2,
        name: '2026/2027',
        semester: 'Genap',
        isActive: false,
        startDate: '2027-01-04',
        endDate: '2027-06-18',
        memberEmails,
        memberUids: combinedMemberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  if (existingSubjectsSnap.empty) {
    const initialSubjects = [
      { id: 1, code: 'BIO', name: 'Biologi', accentColor: '#059669', hasLab: true },
      { id: 2, code: 'GEO', name: 'Geografi', accentColor: '#0284C7', hasLab: false },
      { id: 3, code: 'KIM', name: 'Kimia', accentColor: '#7C3AED', hasLab: true },
    ];
    for (const s of initialSubjects) {
      ops.push({
        path: ['subjects', `subj_${s.id}`],
        data: {
          numericId: s.id,
          code: s.code,
          name: s.name,
          accentColor: s.accentColor,
          hasLab: s.hasLab,
          memberEmails,
          memberUids: combinedMemberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  if (existingClassesSnap.empty && records.length > 0) {
    const classMeta = new Map<string, { gradeLevel: string; jurusan: string }>();
    for (const r of records) {
      if (!classMeta.has(r.className)) {
        classMeta.set(r.className, { gradeLevel: r.gradeLevel, jurusan: r.jurusan });
      }
    }

    const sortedClassEntries = Array.from(classMeta.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );

    const classIdByName = new Map<string, number>();
    sortedClassEntries.forEach(([name, meta], idx) => {
      const numericId = idx + 1;
      classIdByName.set(name, numericId);
      ops.push({
        path: ['classes', `class_${numericId}`],
        data: {
          numericId,
          name,
          gradeLevel: meta.gradeLevel,
          jurusan: meta.jurusan,
          academicYearId: 1,
          teacherEmails: [],
          teacherUids: [],
          adminUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    records.forEach((rec, idx) => {
      const classId = classIdByName.get(rec.className);
      if (!classId) return;
      const numericId = idx + 1;
      ops.push({
        path: ['students', `student_${numericId}`],
        data: {
          numericId,
          nis: rec.nisn,
          name: rec.name,
          gender: rec.gender,
          classId,
          className: rec.className,
          classJurusan: rec.jurusan,
          teacherEmails: [],
          teacherUids: [],
          adminUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });
  }

  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.path[0], op.path[1]), op.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, chunk[0]?.path[0] || 'seed');
    }
  }

  try {
    await updateDoc(metaRef, {
      initialized: true,
      activeYearNumericId: 1,
      adminEmail: normalizedEmail,
      adminUids,
      memberEmails,
      memberUids: combinedMemberUids,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'schoolMeta/seed');
  }
}
