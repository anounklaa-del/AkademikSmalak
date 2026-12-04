export type UserRole = 'admin' | 'guru';

export interface User {
  id: number;
  name: string;
  username?: string;
  email: string;
  nip: string;
  role: UserRole;
  subject_id: number | null;
  subject_name: string | null;
  subject_code: string | null;
  accent_color: string;
  has_lab: boolean;
}

export interface AcademicYear {
  id: number;
  name: string;
  semester: 'Ganjil' | 'Genap';
  is_active: number;
  start_date: string;
  end_date: string;
}

export interface ClassItem {
  id: number;
  name: string;
  grade_level: string;
  jurusan?: string;
  academic_year_id: number;
  student_count?: number;
  academic_year_name?: string;
  semester?: string;
}

export interface Student {
  id: number;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  class_id: number;
  class_name?: string;
  class_jurusan?: string;
}

export interface Subject {
  id: number;
  code: string;
  name: string;
  accent_color: string;
  has_lab: number;
}

export interface TeachingSchedule {
  id: number;
  class_id: number;
  class_name: string;
  day_of_week: number;
  period_label: string;
  start_time: string;
  end_time: string;
  room: string;
}

export interface PendingTask {
  id: string;
  module: 'perencanaan' | 'dokumen';
  category: string;
  title: string;
  status: string;
  due_date: string;
}

export interface DashboardData {
  role: UserRole;
  todayStr?: string;
  activeYear?: AcademicYear;
  todaySchedules?: TeachingSchedule[];
  pendingTasks?: PendingTask[];
  attendanceByClass?: Array<{
    class_id: number;
    class_name: string;
    hadir: number;
    izin: number;
    sakit: number;
    alpa: number;
    total: number;
  }>;
  gradesByClass?: Array<{
    class_id: number;
    class_name: string;
    avg_score: number | null;
    pengayaan: number;
    tuntas: number;
    remedial: number;
    total: number;
  }>;
  metrics?: {
    todayScheduleCount: number;
    attendanceRate: number;
    overallAvgScore: number;
    overallCompleteness: number;
    totalStudents: number;
    breakdown: {
      planningPct: number;
      teachingPct: number;
      gradingPct: number;
      docsPct: number;
    };
  };
  counts?: {
    teachers: number;
    subjects: number;
    classes: number;
    students: number;
  };
}

export interface CalendarEvent {
  id: number;
  title: string;
  event_date: string;
  end_date: string;
  category: 'Efektif' | 'Libur' | 'Ujian' | 'Kegiatan Sekolah';
  notes: string;
}

export interface EffectiveWeek {
  id: number;
  month_name: string;
  total_weeks: number;
  non_effective_weeks: number;
  effective_weeks: number;
  hours_per_week: number;
  notes: string;
}

export type CurriculumDocType = 'CP' | 'TP' | 'ATP' | 'PROTA' | 'PROMES' | 'MODUL_AJAR' | 'KKTP';

export interface CurriculumDoc {
  id: number;
  doc_type: CurriculumDocType;
  class_level: string;
  title: string;
  code: string;
  content_json: string;
  status: 'Selesai' | 'Draf' | 'Perlu Revisi';
  due_date: string;
  file_id: number | null;
  file_name?: string | null;
  updated_at: string;
}

export type JournalActivityType =
  | 'Jurnal Mengajar'
  | 'Rapat Bulanan'
  | 'Kegiatan Pelatihan'
  | 'MGMP'
  | 'Dinas Luar';

export interface TeachingJournal {
  id: number;
  activity_type?: JournalActivityType;
  class_id: number;
  class_name: string;
  date: string;
  period_label: string;
  topic: string;
  learning_outcome: string;
  method: string;
  obstacles: string;
  follow_up: string;
  present_count: number;
  absent_count: number;
  status: 'Terlaksana' | 'Tertunda';
  photo_file_id?: number | null;
  photo_name?: string | null;
}

export interface AttendanceRow {
  student_id: number;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  status: 'H' | 'I' | 'S' | 'A';
  note: string;
  is_recorded: number;
}

export interface StudentAttendanceRecap {
  student_id: number;
  nis: string;
  name: string;
  gender: 'L' | 'P';
  class_id: number;
  class_name: string;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
  total: number;
}

export interface AttitudeNote {
  id: number;
  class_id: number;
  class_name: string;
  student_id: number;
  student_name: string;
  nis: string;
  date: string;
  dimension: string;
  polarity: 'Positif' | 'Perlu Pembinaan';
  note: string;
  follow_up: string;
}

export interface LearningMaterial {
  id: number;
  class_id: number;
  class_name: string;
  title: string;
  material_type: 'LKPD' | 'Bahan Ajar' | 'Presentasi' | 'Tautan';
  topic: string;
  description: string;
  external_url: string;
  file_id: number | null;
  file_name?: string | null;
}

export interface QuestionItem {
  id: number;
  class_level: string;
  question_type: 'PG' | 'Uraian';
  difficulty: 'Mudah' | 'Sedang' | 'Sulit';
  tp_code: string;
  question_text: string;
  options_json: string;
  answer_key: string;
}

export interface ExamBlueprint {
  id: number;
  class_level: string;
  exam_name: string;
  tp_code: string;
  indicator: string;
  cognitive_level: string;
  question_type: 'PG' | 'Uraian';
  question_numbers: string;
}

export interface RubricItem {
  id: number;
  title: string;
  class_level: string;
  criteria_json: string;
  max_score: number;
}

export interface GradeRow {
  student_id: number;
  nis: string;
  student_name: string;
  gender: 'L' | 'P';
  f1: number;
  f2: number;
  f3: number;
  slm: number;
  sas: number;
  kktp: number;
  final_score: number;
  predicate: string;
  status: 'Tuntas' | 'Remedial' | 'Pengayaan';
  report_description: string;
  remedial_note: string;
}

export interface LabSchedule {
  id: number;
  class_id: number;
  class_name: string;
  date: string;
  time_slot: string;
  title: string;
  status: 'Terjadwal' | 'Selesai' | 'Dibatalkan';
}

export interface LabGuide {
  id: number;
  title: string;
  class_level: string;
  objective: string;
  tools_materials: string;
  procedure_steps: string;
  safety_notes: string;
  file_id: number | null;
  file_name?: string | null;
}

export interface LabInventoryItem {
  id: number;
  item_name: string;
  category: 'Alat' | 'Bahan';
  quantity: number;
  unit: string;
  condition: 'Baik' | 'Rusak Ringan' | 'Habis/Perlu Beli';
  location: string;
}

export interface LabDamageLog {
  id: number;
  item_name: string;
  class_id: number | null;
  class_name?: string | null;
  report_date: string;
  severity: 'Ringan' | 'Sedang' | 'Berat';
  description: string;
  status: 'Dilaporkan' | 'Dalam Perbaikan' | 'Selesai';
}

export interface LabRule {
  id: number;
  rule_order: number;
  title: string;
  description: string;
}

export interface TeacherDocument {
  id: number;
  category: 'SK Tugas' | 'Refleksi Mengajar' | 'Dokumen Kinerja' | 'Sertifikat';
  title: string;
  doc_date: string;
  due_date: string;
  notes: string;
  status: 'Lengkap' | 'Draf';
  file_id: number | null;
  file_name?: string | null;
}
