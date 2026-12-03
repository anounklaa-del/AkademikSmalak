import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Calendar,
  Check,
  CheckCircle2,
  Download,
  Edit2,
  GraduationCap,
  KeyRound,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { parseStudentCsvText } from '../lib/firebaseCsvSeed.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import {
  downloadStudentImportTemplate,
  exportToExcel,
  exportToPDF,
  exportToWord,
  printDocument,
} from '../lib/exportUtils.ts';
import type { AcademicYear, ClassItem, Student, Subject } from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';

interface AdminTeacher {
  id: number;
  name: string;
  username?: string;
  email: string;
  nip: string;
  has_auth?: boolean;
  is_synthetic_email?: boolean;
  subject_id: number | null;
  subject_name: string | null;
  accent_color: string | null;
  has_lab: number;
  is_active: number;
  class_ids: number[];
}

type AdminSubTab = 'guru' | 'mapel' | 'kelassiswa' | 'tahun';

interface AdminViewProps {
  initialSubTab?: AdminSubTab;
}

const ACCENT_PRESETS = [
  { label: 'Emerald (Biologi)', value: '#059669' },
  { label: 'Azure (Geografi)', value: '#0284C7' },
  { label: 'Violet (Kimia)', value: '#7C3AED' },
  { label: 'Amber (Ekonomi)', value: '#D97706' },
  { label: 'Rose (Bahasa)', value: '#E11D48' },
  { label: 'Teal (Fisika)', value: '#0D9488' },
];

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('');
}

export const AdminView: React.FC<AdminViewProps> = ({ initialSubTab = 'guru' }) => {
  const [subTab, setSubTab] = useState<AdminSubTab>(initialSubTab);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Teacher search & filters matching screenshot
  const [teacherSearch, setTeacherSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [subjectFilter, setSubjectFilter] = useState<'all' | number>('all');
  const [gradeFilter, setGradeFilter] = useState<'all' | 'X' | 'XI' | 'XII'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 6;

  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<AdminTeacher | null>(null);

  // Teacher form
  const [tName, setTName] = useState('');
  const [tUsername, setTUsername] = useState('');
  const [tPassword, setTPassword] = useState('');
  const [tNip, setTNip] = useState('');
  const [tIsActive, setTIsActive] = useState(true);
  const [tSubjId, setTSubjId] = useState<number>(0);
  const [tClassIds, setTClassIds] = useState<number[]>([]);
  const [useNewSubject, setUseNewSubject] = useState(false);
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjCode, setNewSubjCode] = useState('');
  const [newSubjAccent, setNewSubjAccent] = useState('#0D9488');
  const [newSubjHasLab, setNewSubjHasLab] = useState(false);
  const [teacherModalError, setTeacherModalError] = useState<string | null>(null);
  const [savingTeacher, setSavingTeacher] = useState(false);

  // Subject form
  const [sCode, setSCode] = useState('');
  const [sName, setSName] = useState('');
  const [sAccent, setSAccent] = useState('#059669');
  const [sHasLab, setSHasLab] = useState(false);

  // Class & Student forms
  const [cName, setCName] = useState('');
  const [cGrade, setCGrade] = useState('X');
  const [stNis, setStNis] = useState('');
  const [stName, setStName] = useState('');
  const [stGender, setStGender] = useState<'L' | 'P'>('L');
  const [stClassId, setStClassId] = useState<number>(0);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState<'all' | number>('all');
  const [studentPage, setStudentPage] = useState(1);
  const studentPageSize = 15;

  // Year form
  const [yName, setYName] = useState('2026/2027');
  const [ySem, setYSem] = useState<'Ganjil' | 'Genap'>('Genap');
  const [yStart, setYStart] = useState('2027-01-04');
  const [yEnd, setYEnd] = useState('2027-06-18');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{
        academicYears: AcademicYear[];
        subjects: Subject[];
        classes: ClassItem[];
        teachers: AdminTeacher[];
        students: Student[];
      }>('/admin/overview');
      setYears(res.academicYears);
      setSubjects(res.subjects);
      setClasses(res.classes);
      setTeachers(res.teachers);
      setStudents(res.students);
      if (res.subjects[0] && !tSubjId) setTSubjId(res.subjects[0].id);
      if (res.classes[0] && !stClassId) setStClassId(res.classes[0].id);
      setLastUpdated(
        new Date().toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      );
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data admin.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
  }, []);

  useRealtimeRefresh(['admin', 'all'], () => {
    void loadAll(true);
  });

  const teacherGrades = (t: AdminTeacher): string[] => {
    const set = new Set<string>();
    for (const cid of t.class_ids) {
      const cls = classes.find((c) => c.id === cid);
      if (cls) set.add(cls.grade_level);
    }
    return Array.from(set);
  };

  const filteredTeachers = useMemo(() => {
    return teachers.filter((t) => {
      if (statusFilter === 'active' && !t.is_active) return false;
      if (statusFilter === 'inactive' && t.is_active) return false;
      if (subjectFilter !== 'all' && t.subject_id !== subjectFilter) return false;
      if (gradeFilter !== 'all' && !teacherGrades(t).includes(gradeFilter)) return false;
      if (teacherSearch.trim()) {
        const q = teacherSearch.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          (t.username || '').toLowerCase().includes(q) ||
          t.email.toLowerCase().includes(q) ||
          t.nip.toLowerCase().includes(q) ||
          (t.subject_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [teachers, statusFilter, subjectFilter, gradeFilter, teacherSearch, classes]);

  const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / pageSize));
  const pagedTeachers = filteredTeachers.slice((page - 1) * pageSize, page * pageSize);

  const activeTeachersCount = teachers.filter((t) => t.is_active).length;
  const inactiveTeachersCount = teachers.length - activeTeachersCount;
  const activePct = teachers.length > 0 ? Math.round((activeTeachersCount / teachers.length) * 1000) / 10 : 0;
  const inactivePct = teachers.length > 0 ? Math.round((inactiveTeachersCount / teachers.length) * 1000) / 10 : 0;
  const labTeachersCount = teachers.filter((t) => t.has_lab).length;
  const labPct = teachers.length > 0 ? Math.round((labTeachersCount / teachers.length) * 1000) / 10 : 0;

  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      if (studentClassFilter !== 'all' && st.class_id !== studentClassFilter) return false;
      if (studentSearch.trim()) {
        const q = studentSearch.toLowerCase();
        return (
          st.name.toLowerCase().includes(q) ||
          st.nis.toLowerCase().includes(q) ||
          (st.class_name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [students, studentClassFilter, studentSearch]);

  const studentTotalPages = Math.max(1, Math.ceil(filteredStudents.length / studentPageSize));
  const pagedStudents = filteredStudents.slice(
    (studentPage - 1) * studentPageSize,
    studentPage * studentPageSize
  );

  const openCreateTeacher = () => {
    setEditingTeacher(null);
    setTName('');
    setTUsername('');
    setTPassword('');
    setTNip('');
    setTIsActive(true);
    setTSubjId(subjects[0]?.id || 0);
    setTClassIds([]);
    setUseNewSubject(subjects.length === 0);
    setNewSubjName('');
    setNewSubjCode('');
    setNewSubjAccent('#0D9488');
    setNewSubjHasLab(false);
    setTeacherModalError(null);
    setShowTeacherModal(true);
  };

  const openEditTeacher = (t: AdminTeacher) => {
    setEditingTeacher(t);
    setTName(t.name);
    setTUsername(t.username || (t.email ? t.email.split('@')[0] : ''));
    setTPassword('');
    setTNip(t.nip);
    setTIsActive(Boolean(t.is_active));
    setTSubjId(t.subject_id || subjects[0]?.id || 0);
    setTClassIds(t.class_ids);
    setUseNewSubject(false);
    setNewSubjName('');
    setNewSubjCode('');
    setNewSubjAccent('#0D9488');
    setNewSubjHasLab(false);
    setTeacherModalError(null);
    setShowTeacherModal(true);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTeacherModalError(null);

    const cleanLogin = tUsername.trim().toLowerCase().replace(/\s+/g, '');
    if (!cleanLogin || cleanLogin.length < 3) {
      setTeacherModalError('Username login guru wajib diisi (minimal 3 karakter tanpa spasi).');
      return;
    }

    if (!editingTeacher && tPassword.length < 8) {
      setTeacherModalError('Kata sandi awal guru wajib diisi minimal 8 karakter.');
      return;
    }
    if (editingTeacher && !editingTeacher.has_auth && tPassword && tPassword.length < 8) {
      setTeacherModalError('Kata sandi aktivasi minimal 8 karakter.');
      return;
    }

    if (useNewSubject && !newSubjName.trim()) {
      setTeacherModalError('Nama mata pelajaran baru wajib diisi.');
      return;
    }
    if (!useNewSubject && !tSubjId) {
      setTeacherModalError('Pilih mata pelajaran atau tambahkan mapel baru.');
      return;
    }

    const subjectPayload = useNewSubject
      ? {
          new_subject: {
            name: newSubjName.trim(),
            code: newSubjCode.trim() || undefined,
            accent_color: newSubjAccent,
            has_lab: newSubjHasLab,
          },
        }
      : { subject_id: tSubjId };

    setSavingTeacher(true);
    try {
      if (editingTeacher) {
        await apiFetch(`/admin/teachers/${editingTeacher.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: tName.trim(),
            username: cleanLogin,
            nip: tNip.trim(),
            ...(tPassword ? { password: tPassword } : {}),
            ...subjectPayload,
            class_ids: tClassIds,
            is_active: tIsActive,
          }),
        });
        setFeedback(`Data guru ${tName.trim()} berhasil diperbarui.`);
      } else {
        const res = await apiFetch<{ username?: string }>('/admin/teachers', {
          method: 'POST',
          body: JSON.stringify({
            name: tName.trim(),
            username: cleanLogin,
            password: tPassword,
            nip: tNip.trim(),
            ...subjectPayload,
            class_ids: tClassIds,
          }),
        });
        const shownUser = res.username || cleanLogin;
        setFeedback(
          useNewSubject
            ? `Akun guru ${tName.trim()} (@${shownUser}) & mata pelajaran "${newSubjName.trim()}" berhasil dibuat.`
            : `Akun guru ${tName.trim()} (@${shownUser}) berhasil dibuat dan siap login.`
        );
      }
      setShowTeacherModal(false);
      await loadAll();
    } catch (err) {
      setTeacherModalError(err instanceof Error ? err.message : 'Gagal menyimpan data guru.');
    } finally {
      setSavingTeacher(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportMsg(null);
    try {
      type ImportItem = {
        rowNum: number;
        nis: string;
        name: string;
        gender: 'L' | 'P';
        className: string;
        jurusan?: string;
      };
      let items: ImportItem[] = [];

      if (file.name.toLowerCase().endsWith('.csv')) {
        const csvRecords = parseStudentCsvText(await file.text());
        if (csvRecords.length > 0) {
          items = csvRecords.map((r, idx) => ({
            rowNum: idx + 2,
            nis: r.nisn,
            name: r.name,
            gender: r.gender,
            className: r.className,
            jurusan: r.jurusan,
          }));
        }
      }

      if (items.length === 0) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) throw new Error('Berkas Excel tidak memiliki lembar kerja.');
        const sheet = workbook.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

        items = rawRows.map((row, idx) => {
          const norm = new Map<string, string>();
          for (const [k, v] of Object.entries(row)) {
            norm.set(k.trim().toLowerCase(), String(v ?? '').trim());
          }
          const getCol = (candidates: string[]) => {
            for (const c of candidates) {
              const direct = norm.get(c);
              if (direct) return direct;
            }
            for (const [key, val] of norm.entries()) {
              if (val && candidates.some((c) => key.includes(c))) return val;
            }
            return '';
          };
          const nis = getCol(['nisn', 'nis', 'nis / nisn', 'nis/nisn', 'no peserta']);
          const name = getCol(['nama lengkap', 'nama peserta', 'nama siswa', 'nama', 'name']);
          const className = getCol(['kelas', 'class', 'rombel']);
          const jurusan = getCol(['jurusan', 'peminatan', 'program']);
          const genderRaw = getCol(['l/p', 'lp', 'jenis kelamin', 'jk', 'gender']).toUpperCase();
          const gender: 'L' | 'P' = genderRaw.startsWith('P') || genderRaw.includes('PEREMPUAN') ? 'P' : 'L';
          return {
            rowNum: idx + 2,
            nis,
            name,
            gender,
            className,
            jurusan,
          };
        });
      }

      const data = await apiFetch<{ importedCount: number; updatedCount: number; errors?: string[] }>(
        '/admin/students/import',
        {
          method: 'POST',
          body: JSON.stringify({ items }),
        }
      );
      setImportMsg(
        `Impor selesai: ${data.importedCount} siswa ditambahkan, ${data.updatedCount} diperbarui.${
          data.errors?.length ? ` (${data.errors.length} baris dilewati: ${data.errors[0]})` : ''
        }`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor file Excel.');
    } finally {
      e.target.value = '';
    }
  };

  const adminSigner = {
    role: 'Admin / Operator Sekolah',
    name: 'SMA Negeri 1 Alalak',
  };

  const teacherExportHeaders = ['No', 'Username', 'Nama Guru', 'NIP', 'Mata Pelajaran', 'Jenjang', 'Status'];
  const teacherExportRows = filteredTeachers.map((t, idx) => [
    idx + 1,
    t.username || t.email,
    t.name,
    t.nip || '-',
    t.subject_name || '-',
    teacherGrades(t).join(', ') || '-',
    t.is_active ? 'Aktif' : 'Nonaktif',
  ]);

  const studentExportHeaders = ['No', 'NIS / NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Jurusan'];
  const studentExportRows = filteredStudents.map((st, idx) => [
    idx + 1,
    st.nis,
    st.name,
    st.gender,
    st.class_name || '-',
    st.class_jurusan || '-',
  ]);

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="h-56 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : subTab === 'guru' ? (
        <div className="space-y-5">
          {/* Page Header Row matching attached "Data Guru" screenshot */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-[#0D6EFD] flex items-center justify-center shrink-0">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-display text-2xl font-bold text-[#0A265A] dark:text-white leading-tight">
                  Data Guru
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  Kelola data guru di SMA Negeri 1 Alalak
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs">
                <Calendar className="w-4 h-4 text-[#0D6EFD] shrink-0" />
                <div>
                  <p className="text-[10px] text-slate-400 leading-none">Terakhir diperbarui:</p>
                  <p className="font-mono font-semibold text-slate-700 dark:text-slate-200 mt-0.5">
                    {lastUpdated}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadAll()}
                title="Muat ulang data"
                className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 4 Soft Pastel Stat Cards matching attached screenshot */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/35 border border-blue-200/80 dark:border-blue-900 p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-blue-100 dark:bg-blue-900/70 text-[#0D6EFD] flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Total Guru</p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {teachers.length}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-900 p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Guru Aktif</p>
                <div className="flex items-baseline gap-2">
                  <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {activeTeachersCount}
                  </p>
                  <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {activePct}%
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900 p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                <PauseCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Guru Nonaktif</p>
                <div className="flex items-baseline gap-2">
                  <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {inactiveTeachersCount}
                  </p>
                  <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400">
                    {inactivePct}%
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-violet-50 dark:bg-violet-950/35 border border-violet-200/80 dark:border-violet-900 p-4 flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Guru Lab</p>
                <div className="flex items-baseline gap-2">
                  <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {labTeachersCount}
                  </p>
                  <span className="font-mono text-xs font-semibold text-violet-700 dark:text-violet-400">
                    {labPct}%
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Search, Filters & Table Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Search & Filters Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
              <div className="flex-1 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => {
                    setTeacherSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari nama guru, NIP, atau mata pelajaran..."
                  className="w-full min-h-[40px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
                    setPage(1);
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="all">Semua Status</option>
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>
                <select
                  value={subjectFilter}
                  onChange={(e) => {
                    setSubjectFilter(e.target.value === 'all' ? 'all' : Number(e.target.value));
                    setPage(1);
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="all">Semua Mapel</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={gradeFilter}
                  onChange={(e) => {
                    setGradeFilter(e.target.value as 'all' | 'X' | 'XI' | 'XII');
                    setPage(1);
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                >
                  <option value="all">Semua Jenjang</option>
                  <option value="X">Kelas X</option>
                  <option value="XI">Kelas XI</option>
                  <option value="XII">Kelas XII</option>
                </select>
                <button
                  type="button"
                  onClick={openCreateTeacher}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0D6EFD] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Guru</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-500">
                Cetak atau unduh data guru sesuai filter aktif ({filteredTeachers.length} guru)
              </span>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: 'Daftar Pendidik & Mata Pelajaran',
                    subtitle: `SMA Negeri 1 Alalak · Total ${filteredTeachers.length} Guru`,
                    headers: teacherExportHeaders,
                    rows: teacherExportRows,
                    signer: adminSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel('data_guru_sman1alalak.xlsx', 'Data Guru', teacherExportHeaders, teacherExportRows, {
                    title: 'Daftar Pendidik & Mata Pelajaran',
                    subtitle: `SMA Negeri 1 Alalak · ${filteredTeachers.length} Guru`,
                  })
                }
                onWord={() =>
                  void exportToWord(
                    'data_guru_sman1alalak.docx',
                    'Daftar Pendidik & Mata Pelajaran',
                    `SMA Negeri 1 Alalak · ${filteredTeachers.length} Guru`,
                    teacherExportHeaders,
                    teacherExportRows,
                    undefined,
                    adminSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'data_guru_sman1alalak.pdf',
                    'Daftar Pendidik & Mata Pelajaran',
                    `SMA Negeri 1 Alalak · ${filteredTeachers.length} Guru`,
                    teacherExportHeaders,
                    teacherExportRows,
                    { signer: adminSigner }
                  )
                }
              />
            </div>

            {/* Table with Royal Blue Header matching attached screenshot */}
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#0B4EA6] dark:bg-[#0A3472] text-white text-left text-xs font-semibold">
                    <th className="py-3 px-3.5 w-12">No</th>
                    <th className="py-3 px-3 w-16">Foto</th>
                    <th className="py-3 px-3.5">Nama Guru</th>
                    <th className="py-3 px-3.5">NIP</th>
                    <th className="py-3 px-3.5">Mata Pelajaran</th>
                    <th className="py-3 px-3.5">Jenjang</th>
                    <th className="py-3 px-3.5">Status</th>
                    <th className="py-3 px-3.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedTeachers.map((t, idx) => {
                    const rowNum = (page - 1) * pageSize + idx + 1;
                    const grades = teacherGrades(t);
                    return (
                      <React.Fragment key={t.id}>
                        <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3.5 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                            {rowNum}
                          </td>
                          <td className="py-2.5 px-3">
                            <div
                              className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center"
                              style={{ backgroundColor: t.accent_color || '#0D6EFD' }}
                            >
                              {getInitials(t.name)}
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{t.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              @{t.username || t.email.split('@')[0]}
                              {!t.is_synthetic_email && t.email ? ` · ${t.email}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                            {t.nip || '-'}
                          </td>
                          <td className="py-3 px-3.5 font-medium text-slate-800 dark:text-slate-200">
                            {t.subject_name || '-'}
                          </td>
                          <td className="py-3 px-3.5 text-xs font-mono font-semibold text-blue-700 dark:text-sky-400">
                            {grades.join(', ') || '-'}
                          </td>
                          <td className="py-3 px-3.5">
                            <span
                              className={`text-xs font-semibold ${
                                t.is_active ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                              }`}
                            >
                              {t.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {!t.is_synthetic_email && t.has_auth && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setError(null);
                                    try {
                                      await apiFetch(`/admin/teachers/${t.id}/reset-password`, {
                                        method: 'POST',
                                      });
                                      setFeedback(`Tautan reset kata sandi telah dikirim ke ${t.email}.`);
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Gagal mengirim reset sandi.');
                                    }
                                  }}
                                  title="Kirim email reset kata sandi"
                                  className="w-8 h-8 rounded-lg bg-amber-500 hover:bg-amber-600 text-white flex items-center justify-center"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditTeacher(t)}
                                title="Ubah data guru"
                                className="w-8 h-8 rounded-lg bg-[#0D6EFD] hover:bg-blue-700 text-white flex items-center justify-center"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/admin/teachers/${t.id}`, { method: 'DELETE' });
                                  await loadAll();
                                }}
                                title="Hapus guru"
                                className="w-8 h-8 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 pt-1">
              <span>
                Menampilkan {filteredTeachers.length === 0 ? 0 : (page - 1) * pageSize + 1} -{' '}
                {Math.min(page * pageSize, filteredTeachers.length)} dari {filteredTeachers.length} data
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage(1)}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  «
                </button>
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  ‹
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    className={`w-8 h-8 rounded-lg font-mono text-xs font-semibold ${
                      page === p
                        ? 'bg-[#0D6EFD] text-white'
                        : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={page === totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  ›
                </button>
                <button
                  type="button"
                  disabled={page === totalPages}
                  onClick={() => setPage(totalPages)}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  »
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : subTab === 'mapel' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/admin/subjects', {
                method: 'POST',
                body: JSON.stringify({
                  code: sCode,
                  name: sName,
                  accent_color: sAccent,
                  has_lab: sHasLab,
                }),
              });
              setSCode('');
              setSName('');
              await loadAll();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Mata Pelajaran</h3>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={sCode}
                onChange={(e) => setSCode(e.target.value)}
                placeholder="Kode (FIS)"
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
              />
              <input
                type="text"
                required
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="Nama Mata Pelajaran"
                className="col-span-2 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">Warna Aksen Mapel</label>
              <div className="grid grid-cols-2 gap-2">
                {ACCENT_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setSAccent(p.value)}
                    className={`px-2.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                      sAccent === p.value
                        ? 'border-slate-900 dark:border-white font-semibold'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: p.value }} />
                    <span className="truncate">{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={sHasLab}
                onChange={(e) => setSHasLab(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              <span>Membutuhkan menu Praktikum Laboratorium</span>
            </label>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold"
            >
              Simpan Mata Pelajaran
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display font-semibold text-base">Daftar Mata Pelajaran</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: 'Daftar Mata Pelajaran Kurikulum',
                    subtitle: `SMA Negeri 1 Alalak · ${subjects.length} Mata Pelajaran`,
                    headers: ['No', 'Kode', 'Nama Mata Pelajaran', 'Praktikum Lab', 'Warna Aksen'],
                    rows: subjects.map((s, i) => [
                      i + 1,
                      s.code,
                      s.name,
                      s.has_lab ? 'Ya' : 'Tidak',
                      s.accent_color,
                    ]),
                    signer: adminSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'daftar_mata_pelajaran.xlsx',
                    'Mata Pelajaran',
                    ['No', 'Kode', 'Nama Mata Pelajaran', 'Praktikum Lab', 'Warna Aksen'],
                    subjects.map((s, i) => [
                      i + 1,
                      s.code,
                      s.name,
                      s.has_lab ? 'Ya' : 'Tidak',
                      s.accent_color,
                    ]),
                    { title: 'Daftar Mata Pelajaran Kurikulum', subtitle: 'SMA Negeri 1 Alalak' }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'daftar_mata_pelajaran.docx',
                    'Daftar Mata Pelajaran Kurikulum',
                    'SMA Negeri 1 Alalak',
                    ['No', 'Kode', 'Nama Mata Pelajaran', 'Praktikum Lab'],
                    subjects.map((s, i) => [i + 1, s.code, s.name, s.has_lab ? 'Aktif' : 'Tidak']),
                    undefined,
                    adminSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'daftar_mata_pelajaran.pdf',
                    'Daftar Mata Pelajaran Kurikulum',
                    'SMA Negeri 1 Alalak',
                    ['No', 'Kode', 'Nama Mata Pelajaran', 'Praktikum Lab'],
                    subjects.map((s, i) => [i + 1, s.code, s.name, s.has_lab ? 'Aktif' : 'Tidak']),
                    { signer: adminSigner }
                  )
                }
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {subjects.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-4 h-4 rounded-md shrink-0" style={{ backgroundColor: s.accent_color }} />
                    <div>
                      <p className="font-semibold text-sm">
                        {s.name} <span className="font-mono text-xs text-slate-400">({s.code})</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.has_lab ? 'Menu Praktikum Aktif' : 'Tanpa Praktikum Lab'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/admin/subjects/${s.id}`, { method: 'DELETE' });
                      await loadAll();
                    }}
                    className="w-8 h-8 rounded-lg bg-[#DC2626] text-white flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'kelassiswa' ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-semibold text-base">Impor Data Siswa dari Excel / CSV</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah berkas .xlsx/.csv dengan kolom <strong>NIS/NISN</strong>, <strong>Nama</strong>,{' '}
                <strong>L/P</strong>, dan <strong>Kelas</strong>.
              </p>
              {importMsg && <p className="text-xs text-emerald-600 font-semibold mt-2">{importMsg}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => downloadStudentImportTemplate(classes.map((c) => c.name))}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Template Excel</span>
              </button>
              <label className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Impor File Excel</span>
                <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImportExcel} />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/admin/classes', {
                    method: 'POST',
                    body: JSON.stringify({ name: cName, grade_level: cGrade }),
                  });
                  setCName('');
                  await loadAll();
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <h3 className="font-display font-semibold text-base">Tambah Kelas</h3>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    placeholder="XII IPA 1"
                    className="col-span-2 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <select
                    value={cGrade}
                    onChange={(e) => setCGrade(e.target.value)}
                    className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="X">X</option>
                    <option value="XI">XI</option>
                    <option value="XII">XII</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[40px] rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold"
                >
                  Simpan Kelas
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/admin/students', {
                    method: 'POST',
                    body: JSON.stringify({
                      nis: stNis,
                      name: stName,
                      gender: stGender,
                      class_id: stClassId,
                    }),
                  });
                  setStNis('');
                  setStName('');
                  await loadAll();
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
              >
                <h3 className="font-display font-semibold text-base">Tambah Siswa Manual</h3>
                <input
                  type="text"
                  required
                  value={stNis}
                  onChange={(e) => setStNis(e.target.value)}
                  placeholder="NIS"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
                <input
                  type="text"
                  required
                  value={stName}
                  onChange={(e) => setStName(e.target.value)}
                  placeholder="Nama lengkap siswa"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={stGender}
                    onChange={(e) => setStGender(e.target.value as 'L' | 'P')}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                  <select
                    value={stClassId}
                    onChange={(e) => setStClassId(Number(e.target.value))}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[40px] rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold"
                >
                  Simpan Siswa
                </button>
              </form>
            </div>

            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="font-display font-semibold text-base">
                  Daftar Siswa ({students.length} Siswa · {classes.length} Kelas)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => {
                        setStudentSearch(e.target.value);
                        setStudentPage(1);
                      }}
                      placeholder="Cari nama / NISN..."
                      className="min-h-[36px] w-48 pl-8 pr-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                    />
                  </div>
                  <select
                    value={studentClassFilter}
                    onChange={(e) => {
                      setStudentClassFilter(e.target.value === 'all' ? 'all' : Number(e.target.value));
                      setStudentPage(1);
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                  >
                    <option value="all">Semua Kelas ({classes.length})</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.jurusan ? ` (${c.jurusan})` : ''} · {c.student_count ?? 0}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-slate-500">
                  Ekspor daftar siswa sesuai filter ({filteredStudents.length} siswa)
                </span>
                <ExportButtons
                  compact
                  onPrint={() =>
                    printDocument({
                      title: 'Daftar Siswa Terdaftar',
                      subtitle: `SMA Negeri 1 Alalak · Total ${filteredStudents.length} Siswa`,
                      headers: studentExportHeaders,
                      rows: studentExportRows,
                      signer: adminSigner,
                    })
                  }
                  onExcel={() =>
                    exportToExcel('daftar_siswa_sman1alalak.xlsx', 'Daftar Siswa', studentExportHeaders, studentExportRows, {
                      title: 'Daftar Siswa Terdaftar',
                      subtitle: `SMA Negeri 1 Alalak · ${filteredStudents.length} Siswa`,
                    })
                  }
                  onWord={() =>
                    void exportToWord(
                      'daftar_siswa_sman1alalak.docx',
                      'Daftar Siswa Terdaftar',
                      `SMA Negeri 1 Alalak · ${filteredStudents.length} Siswa`,
                      studentExportHeaders,
                      studentExportRows,
                      undefined,
                      adminSigner
                    )
                  }
                  onPdf={() =>
                    exportToPDF(
                      'daftar_siswa_sman1alalak.pdf',
                      'Daftar Siswa Terdaftar',
                      `SMA Negeri 1 Alalak · ${filteredStudents.length} Siswa`,
                      studentExportHeaders,
                      studentExportRows,
                      { signer: adminSigner }
                    )
                  }
                />
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#0B4EA6] text-white text-left text-xs">
                      <th className="py-2.5 px-3 w-12">No</th>
                      <th className="py-2.5 px-3">NIS / NISN</th>
                      <th className="py-2.5 px-3">Nama Lengkap</th>
                      <th className="py-2.5 px-3">L/P</th>
                      <th className="py-2.5 px-3">Kelas</th>
                      <th className="py-2.5 px-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedStudents.map((st, idx) => (
                      <tr key={st.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 tabular-nums">
                          {(studentPage - 1) * studentPageSize + idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs tabular-nums">{st.nis}</td>
                        <td className="py-2.5 px-3 font-medium">{st.name}</td>
                        <td className="py-2.5 px-3 text-xs">{st.gender}</td>
                        <td className="py-2.5 px-3 text-xs font-medium">
                          {st.class_name}
                          {st.class_jurusan ? (
                            <span className="text-slate-400 font-normal"> · {st.class_jurusan}</span>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/admin/students/${st.id}`, { method: 'DELETE' });
                              await loadAll();
                            }}
                            className="w-7 h-7 rounded-lg bg-[#DC2626] text-white inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Menampilkan {filteredStudents.length === 0 ? 0 : (studentPage - 1) * studentPageSize + 1} -{' '}
                  {Math.min(studentPage * studentPageSize, filteredStudents.length)} dari {filteredStudents.length} siswa
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={studentPage === 1}
                    onClick={() => setStudentPage(1)}
                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    «
                  </button>
                  <button
                    type="button"
                    disabled={studentPage === 1}
                    onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    ‹
                  </button>
                  <span className="px-2.5 font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {studentPage} / {studentTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={studentPage === studentTotalPages}
                    onClick={() => setStudentPage((p) => Math.min(studentTotalPages, p + 1))}
                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    ›
                  </button>
                  <button
                    type="button"
                    disabled={studentPage === studentTotalPages}
                    onClick={() => setStudentPage(studentTotalPages)}
                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                  >
                    »
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/admin/academic-years', {
                method: 'POST',
                body: JSON.stringify({
                  name: yName,
                  semester: ySem,
                  start_date: yStart,
                  end_date: yEnd,
                  is_active: false,
                }),
              });
              await loadAll();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Tahun Ajaran</h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={yName}
                onChange={(e) => setYName(e.target.value)}
                placeholder="2026/2027"
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
              <select
                value={ySem}
                onChange={(e) => setYSem(e.target.value as 'Ganjil' | 'Genap')}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={yStart}
                onChange={(e) => setYStart(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
              <input
                type="date"
                value={yEnd}
                onChange={(e) => setYEnd(e.target.value)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold"
            >
              Simpan Tahun Ajaran
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display font-semibold text-base">Daftar Tahun Ajaran</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: 'Daftar Tahun Ajaran & Semester',
                    subtitle: 'SMA Negeri 1 Alalak',
                    headers: ['Tahun Ajaran', 'Semester', 'Tanggal Mulai', 'Tanggal Selesai', 'Status'],
                    rows: years.map((y) => [
                      y.name,
                      y.semester,
                      y.start_date,
                      y.end_date,
                      y.is_active ? 'Aktif' : 'Nonaktif',
                    ]),
                    signer: adminSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'daftar_tahun_ajaran.xlsx',
                    'Tahun Ajaran',
                    ['Tahun Ajaran', 'Semester', 'Tanggal Mulai', 'Tanggal Selesai', 'Status'],
                    years.map((y) => [
                      y.name,
                      y.semester,
                      y.start_date,
                      y.end_date,
                      y.is_active ? 'Aktif' : 'Nonaktif',
                    ]),
                    { title: 'Daftar Tahun Ajaran & Semester', subtitle: 'SMA Negeri 1 Alalak' }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'daftar_tahun_ajaran.docx',
                    'Daftar Tahun Ajaran & Semester',
                    'SMA Negeri 1 Alalak',
                    ['Tahun Ajaran', 'Semester', 'Tanggal Mulai', 'Tanggal Selesai', 'Status'],
                    years.map((y) => [
                      y.name,
                      y.semester,
                      y.start_date,
                      y.end_date,
                      y.is_active ? 'Aktif' : 'Nonaktif',
                    ]),
                    undefined,
                    adminSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'daftar_tahun_ajaran.pdf',
                    'Daftar Tahun Ajaran & Semester',
                    'SMA Negeri 1 Alalak',
                    ['Tahun Ajaran', 'Semester', 'Tanggal Mulai', 'Tanggal Selesai', 'Status'],
                    years.map((y) => [
                      y.name,
                      y.semester,
                      y.start_date,
                      y.end_date,
                      y.is_active ? 'Aktif' : 'Nonaktif',
                    ]),
                    { signer: adminSigner }
                  )
                }
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {years.map((y) => (
                <div key={y.id} className="py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">
                      Tahun {y.name} · Semester {y.semester}
                    </p>
                    <p className="text-xs text-slate-500 font-mono">
                      {y.start_date} s/d {y.end_date}
                    </p>
                  </div>
                  {y.is_active ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                      <Check className="w-4 h-4" />
                      <span>Aktif</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/admin/academic-years/${y.id}/activate`, { method: 'PATCH' });
                        await loadAll();
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Guru */}
      {showTeacherModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">
                {editingTeacher ? 'Ubah Data Guru' : 'Tambah Akun Guru Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowTeacherModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {teacherModalError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {teacherModalError}
              </div>
            )}
            <form onSubmit={handleSaveTeacher} className="space-y-3.5">
              <input
                type="text"
                required
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                placeholder="Nama lengkap & gelar"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Username Login (atau Email)
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingTeacher?.has_auth)}
                    value={tUsername}
                    onChange={(e) => setTUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="mis. budi.biologi"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">NIP</label>
                  <input
                    type="text"
                    value={tNip}
                    onChange={(e) => setTNip(e.target.value)}
                    placeholder="NIP"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>

              {!editingTeacher ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Kata Sandi Awal (min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={tPassword}
                    onChange={(e) => setTPassword(e.target.value)}
                    placeholder="Buat kata sandi awal untuk login guru"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              ) : !editingTeacher.has_auth ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Aktifkan Login Kata Sandi (Opsional, min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={tPassword}
                    onChange={(e) => setTPassword(e.target.value)}
                    placeholder="Isi jika ingin membuatkan kata sandi login"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Akun login aktif dengan username <strong className="font-mono">@{tUsername}</strong>. Guru dapat mengubah kata sandi secara mandiri melalui menu <strong>Pengaturan</strong>.
                </p>
              )}

              {editingTeacher && (
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tIsActive}
                    onChange={(e) => setTIsActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>Akun Guru Aktif (dapat mengakses portal dan kelasnya)</span>
                </label>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Mata Pelajaran
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUseNewSubject((prev) => !prev);
                      setTeacherModalError(null);
                    }}
                    className="text-xs font-semibold text-[#0D6EFD] hover:underline flex items-center gap-1"
                  >
                    {useNewSubject ? (
                      <span>Pilih Mapel yang Ada</span>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Input Mapel Baru</span>
                      </>
                    )}
                  </button>
                </div>

                {!useNewSubject ? (
                  <select
                    value={tSubjId}
                    onChange={(e) => setTSubjId(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        value={newSubjName}
                        onChange={(e) => setNewSubjName(e.target.value)}
                        placeholder="Nama mapel baru (mis. Fisika)"
                        className="sm:col-span-2 min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                      <input
                        type="text"
                        maxLength={12}
                        value={newSubjCode}
                        onChange={(e) => setNewSubjCode(e.target.value.toUpperCase())}
                        placeholder="Kode (opsional)"
                        className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-500 mr-1">Warna:</span>
                        {ACCENT_PRESETS.map((preset) => (
                          <button
                            key={preset.value}
                            type="button"
                            title={preset.label}
                            onClick={() => setNewSubjAccent(preset.value)}
                            className={`w-5 h-5 rounded-full border-2 transition-transform ${
                              newSubjAccent === preset.value
                                ? 'border-slate-900 dark:border-white scale-110'
                                : 'border-transparent opacity-80 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: preset.value }}
                          />
                        ))}
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newSubjHasLab}
                          onChange={(e) => setNewSubjHasLab(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>Membutuhkan Lab / Praktikum</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-500">
                    Kelas yang Diampu ({tClassIds.length} dipilih)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTClassIds(classes.map((c) => c.id))}
                      className="text-[11px] font-medium text-[#0D6EFD] hover:underline"
                    >
                      Pilih Semua
                    </button>
                    {tClassIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTClassIds([])}
                        className="text-[11px] font-medium text-slate-500 hover:underline"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                  {classes.map((c) => {
                    const checked = tClassIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setTClassIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                          checked
                            ? 'bg-[#0D6EFD] text-white border-[#0D6EFD]'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTeacherModal(false)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTeacher}
                  className="min-h-[40px] px-5 rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {savingTeacher ? 'Menyimpan...' : 'Simpan Data Guru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
