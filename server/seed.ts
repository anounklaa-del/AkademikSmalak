import { db } from './db.ts';
import { hashPassword } from './auth.ts';
import { loadBundledStudentRecords } from './csvStudents.ts';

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

function seedClassesAndStudents(yearActiveId: number): void {
  const records = loadBundledStudentRecords();

  const classMeta = new Map<string, { gradeLevel: string; jurusan: string }>();
  for (const r of records) {
    if (!classMeta.has(r.className)) {
      classMeta.set(r.className, { gradeLevel: r.gradeLevel, jurusan: r.jurusan });
    }
  }

  const insertClass = db.prepare(
    `INSERT OR IGNORE INTO classes (name, grade_level, jurusan, academic_year_id) VALUES (?, ?, ?, ?)`
  );
  const selectClass = db.prepare(`SELECT id FROM classes WHERE name = ? AND academic_year_id = ?`);
  const classIdByName = new Map<string, number>();

  for (const [name, meta] of classMeta.entries()) {
    insertClass.run(name, meta.gradeLevel, meta.jurusan, yearActiveId);
    const row = selectClass.get(name, yearActiveId) as { id: number } | undefined;
    if (row) classIdByName.set(name, row.id);
  }

  const insertStudent = db.prepare(
    `INSERT OR IGNORE INTO students (nis, name, gender, class_id) VALUES (?, ?, ?, ?)`
  );
  for (const rec of records) {
    const cid = classIdByName.get(rec.className);
    if (!cid) continue;
    insertStudent.run(rec.nisn, rec.name, rec.gender, cid);
  }
}

function ensureSingleAdminUser(): void {
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim() || '8Delapan';
  db.prepare(
    `INSERT INTO users (name, username, email, nip, password_hash, role, subject_id, is_active)
     VALUES (?, ?, ?, ?, ?, 'admin', NULL, 1)`
  ).run(
    'Admin SMA Negeri 1 Alalak',
    'adminsmalak',
    'adminsmalak@sekolah.sch.id',
    'ADM-SMAN1ALALAK',
    hashPassword(initialPassword)
  );
}

export function syncRealStudentsIfPlaceholder(): void {
  const hasPlaceholder = db
    .prepare("SELECT COUNT(*) AS cnt FROM classes WHERE name = 'X IPA 1'")
    .get() as { cnt: number };
  if (hasPlaceholder.cnt === 0) return;

  const activeYear = db
    .prepare('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1')
    .get() as { id: number } | undefined;
  if (!activeYear) return;

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM lab_damage_logs');
    db.exec('DELETE FROM lab_schedules');
    db.exec('DELETE FROM grades');
    db.exec('DELETE FROM learning_materials');
    db.exec('DELETE FROM attitude_notes');
    db.exec('DELETE FROM attendances');
    db.exec('DELETE FROM teaching_journals');
    db.exec('DELETE FROM teaching_schedules');
    db.exec('DELETE FROM teacher_classes');
    db.exec('DELETE FROM students');
    db.exec('DELETE FROM classes');

    seedClassesAndStudents(activeYear.id);

    db.exec('COMMIT');
    console.log('Migrated database to 622 real SMAN 1 Alalak students across 20 classes.');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Failed migrating placeholder students to CSV dataset:', err);
    throw err;
  }
}

export function seedIfEmpty(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt > 0) return;

  const existingYears = db.prepare('SELECT COUNT(*) AS cnt FROM academic_years').get() as { cnt: number };
  let yearActiveId: number;
  if (existingYears.cnt === 0) {
    const insertYear = db.prepare(
      `INSERT INTO academic_years (name, semester, is_active, start_date, end_date) VALUES (?, ?, ?, ?, ?)`
    );
    yearActiveId = Number(
      insertYear.run('2026/2027', 'Ganjil', 1, '2026-07-13', '2026-12-18').lastInsertRowid
    );
    insertYear.run('2025/2026', 'Genap', 0, '2026-01-05', '2026-06-19');
  } else {
    const active = db.prepare('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1').get() as
      | { id: number }
      | undefined;
    yearActiveId = active?.id ?? 1;
  }

  const existingSubjects = db.prepare('SELECT COUNT(*) AS cnt FROM subjects').get() as { cnt: number };
  if (existingSubjects.cnt === 0) {
    const insertSubject = db.prepare(
      `INSERT INTO subjects (code, name, accent_color, has_lab) VALUES (?, ?, ?, ?)`
    );
    insertSubject.run('BIO', 'Biologi', '#059669', 1);
    insertSubject.run('GEO', 'Geografi', '#0284C7', 0);
    insertSubject.run('KIM', 'Kimia', '#7C3AED', 1);
  }

  const existingStudents = db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as { cnt: number };
  if (existingStudents.cnt === 0) {
    seedClassesAndStudents(yearActiveId);
  }

  ensureSingleAdminUser();
  db.prepare(
    `INSERT OR REPLACE INTO app_meta (key, value) VALUES ('single_admin_adminsmalak_v1', datetime('now'))`
  ).run();
}

export function applySingleAdminMigration(): void {
  const alreadyMigrated = db
    .prepare("SELECT value FROM app_meta WHERE key = 'single_admin_adminsmalak_v1'")
    .get() as { value: string } | undefined;
  if (alreadyMigrated) return;

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM sessions');
    db.exec('DELETE FROM password_resets');
    db.exec('DELETE FROM users');

    ensureSingleAdminUser();

    const activeYear = db
      .prepare('SELECT id FROM academic_years WHERE is_active = 1 LIMIT 1')
      .get() as { id: number } | undefined;
    const studentCount = (db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as { cnt: number }).cnt;
    if (activeYear && studentCount === 0) {
      seedClassesAndStudents(activeYear.id);
    }

    db.prepare(
      `INSERT OR REPLACE INTO app_meta (key, value) VALUES ('single_admin_adminsmalak_v1', datetime('now'))`
    ).run();

    db.exec('COMMIT');
    console.log('Applied single-admin migration: only adminsmalak remains.');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Failed applying single-admin migration:', err);
    throw err;
  }
}
