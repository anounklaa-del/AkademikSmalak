import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const uploadsDir = path.resolve(dataDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const dbPath = path.resolve(dataDir, 'administrasi_guru.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS academic_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      semester TEXT NOT NULL CHECK(semester IN ('Ganjil', 'Genap')),
      is_active INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      accent_color TEXT NOT NULL DEFAULT '#059669',
      has_lab INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      jurusan TEXT NOT NULL DEFAULT '',
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      UNIQUE(name, academic_year_id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL UNIQUE,
      nip TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'guru')),
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teacher_classes (
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      PRIMARY KEY (teacher_id, class_id)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nis TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      gender TEXT NOT NULL CHECK(gender IN ('L', 'P')),
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      last_active_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      reset_code TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS uploaded_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS academic_calendars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      end_date TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL CHECK(category IN ('Efektif', 'Libur', 'Ujian', 'Kegiatan Sekolah')),
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS effective_weeks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      month_name TEXT NOT NULL,
      total_weeks INTEGER NOT NULL,
      non_effective_weeks INTEGER NOT NULL DEFAULT 0,
      effective_weeks INTEGER NOT NULL,
      hours_per_week INTEGER NOT NULL DEFAULT 4,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS curriculum_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL CHECK(doc_type IN ('CP', 'TP', 'ATP', 'PROTA', 'PROMES', 'MODUL_AJAR', 'KKTP')),
      class_level TEXT NOT NULL,
      title TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      content_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'Draf' CHECK(status IN ('Selesai', 'Draf', 'Perlu Revisi')),
      due_date TEXT NOT NULL DEFAULT '',
      file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teaching_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 1 AND 6),
      period_label TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'Ruang Kelas'
    );

    CREATE TABLE IF NOT EXISTS teaching_journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      period_label TEXT NOT NULL,
      topic TEXT NOT NULL,
      learning_outcome TEXT NOT NULL DEFAULT '',
      method TEXT NOT NULL DEFAULT 'Diskusi & Tanya Jawab',
      obstacles TEXT NOT NULL DEFAULT '',
      follow_up TEXT NOT NULL DEFAULT '',
      present_count INTEGER NOT NULL DEFAULT 0,
      absent_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Terlaksana' CHECK(status IN ('Terlaksana', 'Tertunda')),
      photo_file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('H', 'I', 'S', 'A')),
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(teacher_id, student_id, date)
    );

    CREATE TABLE IF NOT EXISTS attitude_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      dimension TEXT NOT NULL,
      polarity TEXT NOT NULL CHECK(polarity IN ('Positif', 'Perlu Pembinaan')),
      note TEXT NOT NULL,
      follow_up TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS learning_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      material_type TEXT NOT NULL CHECK(material_type IN ('LKPD', 'Bahan Ajar', 'Presentasi', 'Tautan')),
      topic TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      external_url TEXT NOT NULL DEFAULT '',
      file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS question_bank (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_level TEXT NOT NULL,
      question_type TEXT NOT NULL CHECK(question_type IN ('PG', 'Uraian')),
      difficulty TEXT NOT NULL CHECK(difficulty IN ('Mudah', 'Sedang', 'Sulit')),
      tp_code TEXT NOT NULL DEFAULT '',
      question_text TEXT NOT NULL,
      options_json TEXT NOT NULL DEFAULT '[]',
      answer_key TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS exam_blueprints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_level TEXT NOT NULL,
      exam_name TEXT NOT NULL,
      tp_code TEXT NOT NULL,
      indicator TEXT NOT NULL,
      cognitive_level TEXT NOT NULL DEFAULT 'C2 - Memahami',
      question_type TEXT NOT NULL DEFAULT 'PG',
      question_numbers TEXT NOT NULL DEFAULT '1'
    );

    CREATE TABLE IF NOT EXISTS rubrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      class_level TEXT NOT NULL,
      criteria_json TEXT NOT NULL DEFAULT '[]',
      max_score INTEGER NOT NULL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      f1 REAL NOT NULL DEFAULT 0,
      f2 REAL NOT NULL DEFAULT 0,
      f3 REAL NOT NULL DEFAULT 0,
      slm REAL NOT NULL DEFAULT 0,
      sas REAL NOT NULL DEFAULT 0,
      kktp REAL NOT NULL DEFAULT 75,
      final_score REAL NOT NULL DEFAULT 0,
      predicate TEXT NOT NULL DEFAULT 'C',
      status TEXT NOT NULL DEFAULT 'Tuntas' CHECK(status IN ('Tuntas', 'Remedial', 'Pengayaan')),
      report_description TEXT NOT NULL DEFAULT '',
      remedial_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(teacher_id, student_id, academic_year_id)
    );

    CREATE TABLE IF NOT EXISTS lab_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Terjadwal' CHECK(status IN ('Terjadwal', 'Selesai', 'Dibatalkan'))
    );

    CREATE TABLE IF NOT EXISTS lab_guides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      class_level TEXT NOT NULL,
      objective TEXT NOT NULL,
      tools_materials TEXT NOT NULL,
      procedure_steps TEXT NOT NULL,
      safety_notes TEXT NOT NULL DEFAULT '',
      file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS lab_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Alat', 'Bahan')),
      quantity INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'Buah',
      condition TEXT NOT NULL DEFAULT 'Baik' CHECK(condition IN ('Baik', 'Rusak Ringan', 'Habis/Perlu Beli')),
      location TEXT NOT NULL DEFAULT 'Lemari Lab'
    );

    CREATE TABLE IF NOT EXISTS lab_damage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_name TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      report_date TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('Ringan', 'Sedang', 'Berat')),
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Dilaporkan' CHECK(status IN ('Dilaporkan', 'Dalam Perbaikan', 'Selesai'))
    );

    CREATE TABLE IF NOT EXISTS lab_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rule_order INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('SK Tugas', 'Refleksi Mengajar', 'Dokumen Kinerja', 'Sertifikat')),
      title TEXT NOT NULL,
      doc_date TEXT NOT NULL,
      due_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Lengkap' CHECK(status IN ('Lengkap', 'Draf')),
      file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grading_kkm_settings (
      teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
      kktp REAL NOT NULL DEFAULT 75,
      PRIMARY KEY (teacher_id, class_id, academic_year_id)
    );
  `);

  const classCols = db.prepare('PRAGMA table_info(classes)').all() as Array<{ name: string }>;
  if (!classCols.some((c) => c.name === 'jurusan')) {
    db.exec("ALTER TABLE classes ADD COLUMN jurusan TEXT NOT NULL DEFAULT ''");
  }

  const journalCols = db.prepare('PRAGMA table_info(teaching_journals)').all() as Array<{ name: string }>;
  if (!journalCols.some((c) => c.name === 'photo_file_id')) {
    db.exec('ALTER TABLE teaching_journals ADD COLUMN photo_file_id INTEGER REFERENCES uploaded_files(id) ON DELETE SET NULL');
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'username')) {
    db.exec("ALTER TABLE users ADD COLUMN username TEXT NOT NULL DEFAULT ''");
  }

  const usersMissingUsername = db
    .prepare("SELECT id, name, email, role FROM users WHERE TRIM(COALESCE(username, '')) = ''")
    .all() as Array<{ id: number; name: string; email: string; role: string }>;
  for (const u of usersMissingUsername) {
    let base = '';
    if (u.email.includes('@')) {
      base = u.email.split('@')[0].trim();
    } else {
      base = u.name.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    }
    if (!base) base = `user${u.id}`;
    let candidate = base;
    let suffix = 2;
    while (
      db
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?')
        .get(candidate, u.id)
    ) {
      candidate = `${base}${suffix}`;
      suffix++;
    }
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(candidate, u.id);
  }

  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(LOWER(username)) WHERE username <> ''"
  );
}
