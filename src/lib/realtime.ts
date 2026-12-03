import { useEffect, useRef } from 'react';
import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { ADMIN_BOOTSTRAP_EMAIL, auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { getActiveSessionContext } from './firebaseApi.ts';

type SyncListener = (domains: string[]) => void;

const listeners = new Set<SyncListener>();
let activeUnsubs: Unsubscribe[] = [];
let currentRevokeHandler: ((reason: string) => void) | null = null;

function notifyListeners(domains: string[]) {
  for (const fn of listeners) {
    try {
      fn(domains);
    } catch {
      // ignore listener errors
    }
  }
}

export function notifyRealtimeDomains(domains: string[]): void {
  notifyListeners(domains);
}

function subscribeGuarded(
  q: Parameters<typeof onSnapshot>[0],
  pathLabel: string,
  domains: string[]
): Unsubscribe {
  let isInitial = true;
  return onSnapshot(
    q as Parameters<typeof onSnapshot>[0],
    () => {
      if (isInitial) {
        isInitial = false;
        return;
      }
      notifyListeners(domains);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, pathLabel);
    }
  );
}

export function connectRealtime(_token: string, onRevoked: (reason: string) => void): void {
  disconnectRealtime();
  const fbUser = auth.currentUser;
  const ctx = getActiveSessionContext();
  if (!fbUser || !fbUser.email || !ctx) return;

  currentRevokeHandler = onRevoked;
  const uid = fbUser.uid;
  const email = fbUser.email.trim().toLowerCase();
  const isBootstrapAdmin = fbUser.emailVerified === true && email === ADMIN_BOOTSTRAP_EMAIL;
  const unsubs: Unsubscribe[] = [];

  if (ctx.role === 'admin') {
    const adminDomains = ['admin', 'dashboard', 'auth'];
    if (isBootstrapAdmin) {
      unsubs.push(subscribeGuarded(collection(db, 'teacherProfiles'), 'teacherProfiles', adminDomains));
      unsubs.push(subscribeGuarded(collection(db, 'academicYears'), 'academicYears', adminDomains));
      unsubs.push(subscribeGuarded(collection(db, 'subjects'), 'subjects', adminDomains));
      unsubs.push(subscribeGuarded(collection(db, 'classes'), 'classes', adminDomains));
      unsubs.push(subscribeGuarded(collection(db, 'students'), 'students', adminDomains));
    } else {
      unsubs.push(
        subscribeGuarded(
          query(collection(db, 'teacherProfiles'), where('adminUids', 'array-contains', uid)),
          'teacherProfiles',
          adminDomains
        )
      );
      unsubs.push(
        subscribeGuarded(
          query(collection(db, 'academicYears'), where('memberUids', 'array-contains', uid)),
          'academicYears',
          adminDomains
        )
      );
      unsubs.push(
        subscribeGuarded(
          query(collection(db, 'subjects'), where('memberUids', 'array-contains', uid)),
          'subjects',
          adminDomains
        )
      );
      unsubs.push(
        subscribeGuarded(
          query(collection(db, 'classes'), where('adminUids', 'array-contains', uid)),
          'classes',
          adminDomains
        )
      );
      unsubs.push(
        subscribeGuarded(
          query(collection(db, 'students'), where('adminUids', 'array-contains', uid)),
          'students',
          adminDomains
        )
      );
    }
    activeUnsubs = unsubs;
    return;
  }

  // Watch teacher's own profile for deactivation or class/subject reassignment
  let initialProfile = true;
  const profileQuery = fbUser.emailVerified
    ? query(collection(db, 'teacherProfiles'), where('email', '==', email))
    : query(collection(db, 'teacherProfiles'), where('authUid', '==', uid));

  unsubs.push(
    onSnapshot(
      profileQuery,
      (snap) => {
        if (snap.empty) {
          currentRevokeHandler?.('Akun Anda telah dihapus oleh Admin Sekolah.');
          return;
        }
        const profile = snap.docs[0].data();
        if (profile.isActive !== true) {
          currentRevokeHandler?.('Akun Anda dinonaktifkan oleh Admin Sekolah.');
          return;
        }
        if (initialProfile) {
          initialProfile = false;
          return;
        }
        notifyListeners(['auth', 'dashboard', 'teaching', 'grading']);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'teacherProfiles');
      }
    )
  );

  // Scoped school reference listeners (prefer UID lists; verified email only when emailVerified is true)
  const useVerifiedEmailFallback = fbUser.emailVerified === true && ctx.classes.length > 0;
  unsubs.push(
    subscribeGuarded(
      query(collection(db, 'academicYears'), where('memberUids', 'array-contains', uid)),
      'academicYears',
      ['auth', 'dashboard', 'planning', 'grading']
    )
  );
  unsubs.push(
    subscribeGuarded(
      query(collection(db, 'subjects'), where('memberUids', 'array-contains', uid)),
      'subjects',
      ['auth', 'dashboard']
    )
  );
  unsubs.push(
    subscribeGuarded(
      query(
        collection(db, 'classes'),
        useVerifiedEmailFallback ? where('teacherEmails', 'array-contains', email) : where('teacherUids', 'array-contains', uid)
      ),
      'classes',
      ['auth', 'dashboard', 'teaching', 'grading']
    )
  );
  unsubs.push(
    subscribeGuarded(
      query(
        collection(db, 'students'),
        useVerifiedEmailFallback ? where('teacherEmails', 'array-contains', email) : where('teacherUids', 'array-contains', uid)
      ),
      'students',
      ['dashboard', 'teaching', 'grading']
    )
  );

  // Private teacher-owned listeners
  const ownerFilter = where('ownerUid', '==', uid);
  unsubs.push(subscribeGuarded(query(collection(db, 'academicCalendars'), ownerFilter), 'academicCalendars', ['planning', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'effectiveWeeks'), ownerFilter), 'effectiveWeeks', ['planning', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'curriculumDocs'), ownerFilter), 'curriculumDocs', ['planning', 'dashboard']));

  unsubs.push(subscribeGuarded(query(collection(db, 'teachingSchedules'), ownerFilter), 'teachingSchedules', ['teaching', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'teachingJournals'), ownerFilter), 'teachingJournals', ['teaching', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'attendances'), ownerFilter), 'attendances', ['teaching', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'attitudeNotes'), ownerFilter), 'attitudeNotes', ['teaching', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'learningMaterials'), ownerFilter), 'learningMaterials', ['teaching', 'dashboard']));

  unsubs.push(subscribeGuarded(query(collection(db, 'questionBank'), ownerFilter), 'questionBank', ['grading', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'examBlueprints'), ownerFilter), 'examBlueprints', ['grading', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'rubrics'), ownerFilter), 'rubrics', ['grading', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'grades'), ownerFilter), 'grades', ['grading', 'dashboard']));
  unsubs.push(subscribeGuarded(query(collection(db, 'gradingKkmSettings'), ownerFilter), 'gradingKkmSettings', ['grading', 'dashboard']));

  if (ctx.user.has_lab) {
    unsubs.push(subscribeGuarded(query(collection(db, 'labSchedules'), ownerFilter), 'labSchedules', ['lab', 'dashboard']));
    unsubs.push(subscribeGuarded(query(collection(db, 'labGuides'), ownerFilter), 'labGuides', ['lab', 'dashboard']));
    unsubs.push(subscribeGuarded(query(collection(db, 'labInventory'), ownerFilter), 'labInventory', ['lab', 'dashboard']));
    unsubs.push(subscribeGuarded(query(collection(db, 'labDamageLogs'), ownerFilter), 'labDamageLogs', ['lab', 'dashboard']));
    unsubs.push(subscribeGuarded(query(collection(db, 'labRules'), ownerFilter), 'labRules', ['lab', 'dashboard']));
  }

  unsubs.push(subscribeGuarded(query(collection(db, 'teacherDocuments'), ownerFilter), 'teacherDocuments', ['documents', 'dashboard']));

  activeUnsubs = unsubs;
}

export function disconnectRealtime(): void {
  currentRevokeHandler = null;
  for (const unsub of activeUnsubs) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  activeUnsubs = [];
}

export function useRealtimeRefresh(domains: string[], onRefresh: () => void): void {
  const fnRef = useRef(onRefresh);
  fnRef.current = onRefresh;
  const domainsKey = domains.join('|');

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const targets = new Set(domainsKey.split('|').filter(Boolean));

    const handler: SyncListener = (incoming) => {
      const matched = incoming.some((d) => targets.has(d));
      if (!matched) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fnRef.current();
      }, 150);
    };

    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [domainsKey]);
}
