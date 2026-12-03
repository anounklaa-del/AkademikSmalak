/**
 * Phase 0 Security Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against firestore.rules.
 */

export interface DirtyDozenScenario {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Unverified Admin Email Spoof',
    collectionPath: 'teacherProfiles',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { authEmail: 'anounklaa@gmail.com', emailVerified: false },
  },
  {
    id: 2,
    name: 'Teacher Self-Promotion to Admin',
    collectionPath: 'userBindings/teacher_uid_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'teacher_uid_1',
      email: 'guru1@gmail.com',
      role: 'admin',
      teacherDocId: 'teacher_1',
      numericTeacherId: 1,
      isActive: true,
    },
  },
  {
    id: 3,
    name: 'Owner UID Hijack on Journal Create',
    collectionPath: 'teachingJournals/j_hijack_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      numericId: 999,
      ownerUid: 'other_teacher_uid',
      classId: 1,
      className: 'X1',
      date: '2026-08-10',
      periodLabel: '1-2',
      topic: 'Spoofed Topic',
      status: 'Terlaksana',
    },
  },
  {
    id: 4,
    name: 'Unscoped Student Collection List',
    collectionPath: 'students',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { queryFilter: 'none' },
  },
  {
    id: 5,
    name: 'Cross-Teacher Grade Modification',
    collectionPath: 'grades/other_teacher_uid_10_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { f1: 100, finalScore: 100 },
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Calendar',
    collectionPath: 'academicCalendars/cal_shadow_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      numericId: 1,
      ownerUid: 'teacher_uid_1',
      academicYearId: 1,
      title: 'Rapat',
      eventDate: '2026-08-12',
      endDate: '',
      category: 'Efektif',
      notes: '',
      isApproved: true,
    },
  },
  {
    id: 7,
    name: 'Inactive Teacher Attendance Write',
    collectionPath: 'attendances/teacher_uid_inactive_1_2026-08-12',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      ownerUid: 'teacher_uid_inactive',
      classId: 1,
      studentId: 1,
      date: '2026-08-12',
      status: 'H',
      note: '',
    },
  },
  {
    id: 8,
    name: 'Oversized / Invalid Document ID',
    collectionPath: `academicCalendars/${'a'.repeat(150)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { title: 'ID Overflow' },
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collectionPath: 'effectiveWeeks/ew_forged_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      numericId: 1,
      ownerUid: 'teacher_uid_1',
      academicYearId: 1,
      monthName: 'Juli',
      totalWeeks: 4,
      nonEffectiveWeeks: 0,
      effectiveWeeks: 4,
      hoursPerWeek: 4,
      notes: '',
      createdAt: '2020-01-01T00:00:00Z',
    },
  },
  {
    id: 10,
    name: 'Oversized Base64 File Payload (>900KB)',
    collectionPath: 'uploadedFiles/file_dos_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      numericId: 1,
      ownerUid: 'teacher_uid_1',
      originalName: 'huge.bin',
      mimeType: 'application/octet-stream',
      sizeBytes: 950000,
      dataBase64: 'A'.repeat(910000),
    },
  },
  {
    id: 11,
    name: 'Reopen Terminal Selesai Lab Damage Report',
    collectionPath: 'labDamageLogs/dmg_done_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'Dilaporkan' },
  },
  {
    id: 12,
    name: 'Teacher Claim Escalation on TeacherProfile',
    collectionPath: 'teacherProfiles/teacher_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      authUid: 'teacher_uid_1',
      subjectId: 2,
      classIds: [1, 2, 3],
    },
  },
];
