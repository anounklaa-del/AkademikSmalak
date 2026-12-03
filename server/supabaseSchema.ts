export const SUPABASE_RLS_SQL = `-- ============================================================================
-- SKEMA DATABASE SUPABASE (POSTGRESQL) & ROW LEVEL SECURITY (RLS)
-- Aplikasi: Administrasi Guru
-- Jalankan skrip ini di Supabase SQL Editor untuk setup produksi Supabase
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Tabel Referensi Sekolah (Dikelola Admin)
CREATE TABLE academic_years (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL
);

CREATE TABLE subjects (
  id BIGSERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  accent_color TEXT NOT NULL DEFAULT '#059669',
  has_lab BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE classes (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE
);

-- 2. Profil Pengguna (Terhubung dengan auth.users Supabase)
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  nip TEXT DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('admin', 'guru')),
  subject_id BIGINT REFERENCES subjects(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE teacher_classes (
  teacher_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  PRIMARY KEY (teacher_id, class_id)
);

CREATE TABLE students (
  id BIGSERIAL PRIMARY KEY,
  nis TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('L', 'P')),
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE
);

-- 3. Tabel Administrasi Milik Guru (Wajib ada kolom teacher_id = auth.uid())
CREATE TABLE curriculum_docs (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('CP','TP','ATP','PROTA','PROMES','MODUL_AJAR','KKTP')),
  class_level TEXT NOT NULL,
  title TEXT NOT NULL,
  code TEXT DEFAULT '',
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'Draf',
  due_date DATE,
  file_path TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE attendances (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('H', 'I', 'S', 'A')),
  note TEXT DEFAULT '',
  UNIQUE (teacher_id, student_id, date)
);

CREATE TABLE teaching_journals (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  period_label TEXT NOT NULL,
  topic TEXT NOT NULL,
  learning_outcome TEXT DEFAULT '',
  method TEXT DEFAULT '',
  obstacles TEXT DEFAULT '',
  follow_up TEXT DEFAULT '',
  present_count INT DEFAULT 0,
  absent_count INT DEFAULT 0,
  status TEXT DEFAULT 'Terlaksana'
);

CREATE TABLE grades (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  f1 NUMERIC(5,2) DEFAULT 0,
  f2 NUMERIC(5,2) DEFAULT 0,
  f3 NUMERIC(5,2) DEFAULT 0,
  slm NUMERIC(5,2) DEFAULT 0,
  sas NUMERIC(5,2) DEFAULT 0,
  kktp NUMERIC(5,2) DEFAULT 75,
  final_score NUMERIC(5,2) GENERATED ALWAYS AS (ROUND(((f1+f2+f3)/3.0)*0.4 + slm*0.3 + sas*0.3, 1)) STORED,
  report_description TEXT DEFAULT '',
  UNIQUE (teacher_id, student_id, academic_year_id)
);

CREATE TABLE lab_schedules (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  time_slot TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT DEFAULT 'Terjadwal'
);

CREATE TABLE teacher_documents (
  id BIGSERIAL PRIMARY KEY,
  teacher_id UUID NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  doc_date DATE NOT NULL,
  due_date DATE,
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'Lengkap',
  file_path TEXT
);

-- ============================================================================
-- FUNGSI BANTU ROLE & AKTIFKAN ROW LEVEL SECURITY (RLS)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin' AND is_active = TRUE
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.teacher_has_lab()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.subjects s ON s.id = p.subject_id
    WHERE p.id = auth.uid() AND p.role = 'guru' AND s.has_lab = TRUE
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Aktifkan RLS di semua tabel
ALTER TABLE academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE curriculum_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE teaching_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_documents ENABLE ROW LEVEL SECURITY;

-- Kebijakan Tabel Master: Semua user login boleh baca, hanya Admin boleh ubah
CREATE POLICY "Baca tahun ajaran" ON academic_years FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "Admin kelola tahun ajaran" ON academic_years FOR ALL USING (public.is_admin());

CREATE POLICY "Baca mapel" ON subjects FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "Admin kelola mapel" ON subjects FOR ALL USING (public.is_admin());

CREATE POLICY "Guru hanya baca kelas yang diampu" ON classes FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM teacher_classes tc WHERE tc.class_id = classes.id AND tc.teacher_id = auth.uid()
  ));
CREATE POLICY "Admin kelola kelas" ON classes FOR ALL USING (public.is_admin());

CREATE POLICY "Guru hanya baca siswa di kelasnya" ON students FOR SELECT
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM teacher_classes tc WHERE tc.class_id = students.class_id AND tc.teacher_id = auth.uid()
  ));
CREATE POLICY "Admin kelola siswa" ON students FOR ALL USING (public.is_admin());

-- Kebijakan Isolasi Ketat Data Guru (Firman TIDAK BISA baca/ubah milik Irfan)
CREATE POLICY "Isolasi perangkat ajar guru" ON curriculum_docs
  FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());

CREATE POLICY "Isolasi presensi guru" ON attendances
  FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (
    teacher_id = auth.uid() AND EXISTS (
      SELECT 1 FROM teacher_classes tc WHERE tc.class_id = attendances.class_id AND tc.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Isolasi jurnal guru" ON teaching_journals
  FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());

CREATE POLICY "Isolasi nilai guru" ON grades
  FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());

-- Kebijakan Khusus Praktikum: Hanya pemilik DAN mapel harus memiliki has_lab = TRUE
CREATE POLICY "Isolasi praktikum mapel lab" ON lab_schedules
  FOR ALL USING (teacher_id = auth.uid() AND public.teacher_has_lab())
  WITH CHECK (teacher_id = auth.uid() AND public.teacher_has_lab());

CREATE POLICY "Isolasi dokumen guru" ON teacher_documents
  FOR ALL USING (teacher_id = auth.uid()) WITH CHECK (teacher_id = auth.uid());
`;
