import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Camera,
  Download,
  FileSpreadsheet,
  FileText,
  FileType2,
  Printer,
  Search,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile, fetchProtectedFileUrl } from '../lib/api.ts';
import {
  exportToExcel,
  exportToPDF,
  exportToWord,
  prepareEmbeddedImages,
  printDocument,
} from '../lib/exportUtils.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import type {
  ClassItem,
  CurriculumDoc,
  GradeRow,
  JournalActivityType,
  LabInventoryItem,
  StudentAttendanceRecap,
  TeacherDocument,
  TeachingJournal,
  User,
} from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';

interface ReportsViewProps {
  user: User;
  classes: ClassItem[];
}

type PeriodMode = 'month' | 'semester' | 'year';
type RecapSection = 'journals' | 'students' | 'daily';

interface DailyAttendanceRecap {
  date: string;
  class_id: number;
  class_name: string;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
}

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const JOURNAL_ACTIVITY_OPTIONS: JournalActivityType[] = [
  'Jurnal Mengajar',
  'Rapat Bulanan',
  'Kegiatan Pelatihan',
  'MGMP',
  'Dinas Luar',
];

function getJournalBadgeClass(type?: JournalActivityType): string {
  switch (type) {
    case 'Rapat Bulanan':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800';
    case 'Kegiatan Pelatihan':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
    case 'MGMP':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
    case 'Dinas Luar':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
    default:
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800';
  }
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  return MONTH_NAMES[idx] ? `${MONTH_NAMES[idx]} ${y}` : ym;
}

const ReportJournalPhotoThumb: React.FC<{
  fileId: number;
  fileName: string;
  topic: string;
  onZoom: (info: { url: string; fileId: number; fileName: string; title: string }) => void;
}> = ({ fileId, fileName, topic, onZoom }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    fetchProtectedFileUrl(fileId)
      .then((u) => {
        if (active) {
          objectUrl = u;
          setUrl(u);
        } else {
          URL.revokeObjectURL(u);
        }
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId]);

  if (!url) {
    return (
      <div className="w-32 h-20 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse mx-auto" />
    );
  }

  return (
    <button
      type="button"
      onClick={() => onZoom({ url, fileId, fileName, title: topic })}
      className="group relative w-32 h-20 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 block mx-auto"
      title={`Lihat foto: ${fileName}`}
    >
      <img
        src={url}
        alt={`Dokumentasi ${topic}`}
        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
      />
      <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
        <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
      </span>
    </button>
  );
};

export const ReportsView: React.FC<ReportsViewProps> = ({ user, classes }) => {
  const now = new Date();
  const [selectedClassId, setSelectedClassId] = useState<number>(classes[0]?.id || 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Period recap filters
  const [periodMode, setPeriodMode] = useState<PeriodMode>('month');
  const [recapMonth, setRecapMonth] = useState<string>(now.toISOString().slice(0, 7));
  const [recapSemester, setRecapSemester] = useState<'Ganjil' | 'Genap'>(
    now.getMonth() >= 6 ? 'Ganjil' : 'Genap'
  );
  const [recapYear, setRecapYear] = useState<string>(String(now.getFullYear()));
  const [recapClassId, setRecapClassId] = useState<number>(0); // 0 = Semua Kelas
  const [recapActivityType, setRecapActivityType] = useState<'Semua' | JournalActivityType>('Semua');
  const [recapSection, setRecapSection] = useState<RecapSection>('journals');
  const [recapSearch, setRecapSearch] = useState<string>('');

  // Recap data state
  const [recapLoading, setRecapLoading] = useState<boolean>(true);
  const [recapJournals, setRecapJournals] = useState<TeachingJournal[]>([]);
  const [recapDaily, setRecapDaily] = useState<DailyAttendanceRecap[]>([]);
  const [recapStudents, setRecapStudents] = useState<StudentAttendanceRecap[]>([]);
  const [availableYears, setAvailableYears] = useState<string[]>([String(now.getFullYear())]);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    fileId: number;
    fileName: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    if (!selectedClassId && classes[0]) setSelectedClassId(classes[0].id);
  }, [classes, selectedClassId]);

  const loadPeriodRecap = async (silent = false) => {
    if (!silent) setRecapLoading(true);
    try {
      const qs = new URLSearchParams({
        period: periodMode,
        month: recapMonth,
        semester: recapSemester,
        year: recapYear,
        class_id: String(recapClassId),
      });
      const res = await apiFetch<{
        journals: TeachingJournal[];
        attendanceRecaps: DailyAttendanceRecap[];
        studentAttendanceRecaps: StudentAttendanceRecap[];
        availableYears: string[];
      }>(`/reports/recap?${qs.toString()}`);

      setRecapJournals(res.journals || []);
      setRecapDaily(res.attendanceRecaps || []);
      setRecapStudents(res.studentAttendanceRecaps || []);
      if (res.availableYears?.length) {
        setAvailableYears(res.availableYears);
      }
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Gagal memuat rekap periode.');
      }
    } finally {
      if (!silent) setRecapLoading(false);
    }
  };

  useEffect(() => {
    void loadPeriodRecap(false);
  }, [periodMode, recapMonth, recapSemester, recapYear, recapClassId]);

  useRealtimeRefresh(['teaching', 'all'], () => {
    void loadPeriodRecap(true);
  });

  const className = classes.find((c) => c.id === selectedClassId)?.name || 'Kelas';
  const recapClassName =
    recapClassId === 0 ? 'Semua Kelas' : classes.find((c) => c.id === recapClassId)?.name || 'Kelas';

  const periodLabel =
    periodMode === 'month'
      ? `Bulan ${formatMonthLabel(recapMonth)}`
      : periodMode === 'semester'
      ? `Semester ${recapSemester} (${recapSemester === 'Ganjil' ? 'Jul–Des' : 'Jan–Jun'}) ${recapYear}`
      : `Tahun ${recapYear}`;

  const periodSlug =
    periodMode === 'month'
      ? recapMonth
      : periodMode === 'semester'
      ? `${recapYear}_sem_${recapSemester.toLowerCase()}`
      : recapYear;

  const signer = {
    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
    name: user.name,
    nip: user.nip,
  };

  const q = recapSearch.trim().toLowerCase();
  const filteredRecapJournals = recapJournals.filter((j) => {
    const jType = j.activity_type || 'Jurnal Mengajar';
    if (recapActivityType !== 'Semua' && jType !== recapActivityType) return false;
    if (!q) return true;
    return (
      j.topic.toLowerCase().includes(q) ||
      j.class_name.toLowerCase().includes(q) ||
      j.method.toLowerCase().includes(q) ||
      jType.toLowerCase().includes(q)
    );
  });
  const filteredRecapStudents = recapStudents.filter((s) =>
    !q
      ? true
      : s.name.toLowerCase().includes(q) ||
        s.nis.toLowerCase().includes(q) ||
        s.class_name.toLowerCase().includes(q)
  );
  const filteredRecapDaily = recapDaily.filter((d) =>
    !q ? true : d.class_name.toLowerCase().includes(q) || d.date.includes(q)
  );

  const periodAttTotals = recapStudents.reduce(
    (acc, s) => ({
      hadir: acc.hadir + s.hadir,
      izin: acc.izin + s.izin,
      sakit: acc.sakit + s.sakit,
      alpa: acc.alpa + s.alpa,
      total: acc.total + s.total,
    }),
    { hadir: 0, izin: 0, sakit: 0, alpa: 0, total: 0 }
  );
  const periodAttPct =
    periodAttTotals.total > 0 ? Math.round((periodAttTotals.hadir / periodAttTotals.total) * 100) : 0;
  const journalsWithPhotoCount = recapJournals.filter((j) => Boolean(j.photo_file_id)).length;

  const exportGrades = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`grades-${format}`);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ rows: GradeRow[] }>(`/grading/scores?class_id=${selectedClassId}`);
      const headers = ['NIS', 'Nama Siswa', 'T1', 'T2', 'T3', 'UTS', 'UAS', 'N. Akhir', 'Predikat', 'Status'];
      const rows = res.rows.map((g) => [
        g.nis,
        g.student_name,
        g.f1,
        g.f2,
        g.f3,
        g.slm,
        g.sas,
        g.final_score,
        g.predicate,
        g.status,
      ]);
      const title = `Laporan Nilai ${user.subject_name} — ${className}`;
      const subtitle = `Guru: ${user.name}`;
      if (format === 'print') {
        printDocument({ title, subtitle, headers, rows, orientation: 'landscape', signer });
      } else if (format === 'excel') {
        exportToExcel(
          `laporan_nilai_${className}.xlsx`,
          'Nilai Siswa',
          [...headers, 'Deskripsi Rapor'],
          res.rows.map((g) => [
            g.nis,
            g.student_name,
            g.f1,
            g.f2,
            g.f3,
            g.slm,
            g.sas,
            g.final_score,
            g.predicate,
            g.status,
            g.report_description,
          ]),
          { title, subtitle }
        );
      } else if (format === 'word') {
        await exportToWord(
          `laporan_nilai_${className}.docx`,
          title,
          subtitle,
          ['NIS', 'Nama Siswa', 'N. Akhir', 'Predikat', 'Status', 'Deskripsi Rapor'],
          res.rows.map((g) => [g.nis, g.student_name, g.final_score, g.predicate, g.status, g.report_description]),
          undefined,
          signer
        );
      } else {
        await exportToPDF(`laporan_nilai_${className}.pdf`, title, subtitle, headers, rows, {
          orientation: 'landscape',
          signer,
        });
      }
      setMessage(
        format === 'print' ? `Jendela cetak Nilai ${className} dibuka.` : `Laporan Nilai ${className} berhasil diunduh.`
      );
    } finally {
      setBusy(null);
    }
  };

  const exportPeriodJournals = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`journal-${format}`);
    setMessage(null);
    setError(null);
    try {
      const target = filteredRecapJournals;
      const headers = ['Tanggal', 'Jenis Kegiatan', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Hadir', 'Absen', 'Status', 'Foto Dokumentasi'];
      const rows = target.map((j) => {
        const jType = j.activity_type || 'Jurnal Mengajar';
        return [
          j.date,
          jType,
          j.class_name,
          j.period_label,
          j.topic,
          jType === 'Jurnal Mengajar' ? j.present_count : '-',
          jType === 'Jurnal Mengajar' ? j.absent_count : '-',
          j.status,
          j.photo_name || 'Tidak ada foto',
        ];
      });
      const title = `Rekap Jurnal & Kegiatan (${periodLabel}) — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name} · Kelas: ${recapClassName}${
        recapActivityType !== 'Semua' ? ` · Jenis: ${recapActivityType}` : ''
      }`;
      const notes = [
        `Total Catatan: ${target.length} entri · Dokumentasi Foto: ${
          target.filter((j) => Boolean(j.photo_file_id)).length
        } foto`,
        `Rekap Kehadiran Periode: Hadir ${periodAttTotals.hadir} · Sakit ${periodAttTotals.sakit} · Izin ${periodAttTotals.izin} · Alpa ${periodAttTotals.alpa} (${periodAttPct}% Hadir)`,
      ];

      if (format === 'excel') {
        exportToExcel(
          `rekap_jurnal_${periodSlug}.xlsx`,
          'Jurnal & Kegiatan',
          ['Tanggal', 'Jenis Kegiatan', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Metode / Lokasi', 'Hadir', 'Absen', 'Status', 'Hasil / Kendala', 'Foto Dokumentasi'],
          target.map((j) => [
            j.date,
            j.activity_type || 'Jurnal Mengajar',
            j.class_name,
            j.period_label,
            j.topic,
            j.method,
            j.present_count,
            j.absent_count,
            j.status,
            j.obstacles || j.learning_outcome || '-',
            j.photo_name || 'Tidak ada foto',
          ]),
          { title, subtitle }
        );
      } else {
        const rowImages = await prepareEmbeddedImages(
          target.map((j) => ({ fileId: j.photo_file_id, caption: j.photo_name || undefined }))
        );
        if (format === 'print') {
          printDocument({
            title,
            subtitle,
            headers,
            rows,
            notes,
            orientation: 'landscape',
            signer,
            rowImages,
          });
        } else if (format === 'word') {
          await exportToWord(
            `rekap_jurnal_${periodSlug}.docx`,
            title,
            subtitle,
            headers,
            rows,
            notes,
            signer,
            { rowImages }
          );
        } else {
          await exportToPDF(`rekap_jurnal_${periodSlug}.pdf`, title, subtitle, headers, rows, {
            notes,
            orientation: 'landscape',
            signer,
            rowImages,
          });
        }
      }
      setMessage(
        format === 'print'
          ? `Jendela cetak Rekap Jurnal ${periodLabel} dibuka.`
          : `Rekap Jurnal ${periodLabel} berhasil diunduh.`
      );
    } finally {
      setBusy(null);
    }
  };

  const exportPeriodStudents = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`att-students-${format}`);
    setMessage(null);
    setError(null);
    try {
      const target = filteredRecapStudents;
      const headers = ['No', 'NIS', 'Nama Siswa', 'Kelas', 'L/P', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir'];
      const rows = target.map((s, idx) => [
        idx + 1,
        s.nis,
        s.name,
        s.class_name,
        s.gender,
        s.hadir,
        s.sakit,
        s.izin,
        s.alpa,
        s.total,
        s.total > 0 ? `${Math.round((s.hadir / s.total) * 100)}%` : '0%',
      ]);
      const title = `Rekap Kehadiran Siswa (${periodLabel}) — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name} · Filter: ${recapClassName}`;
      const notes = [
        `Total Kehadiran: Hadir ${periodAttTotals.hadir} · Sakit ${periodAttTotals.sakit} · Izin ${periodAttTotals.izin} · Alpa ${periodAttTotals.alpa} (${periodAttPct}% Hadir)`,
      ];
      if (format === 'print') {
        printDocument({ title, subtitle, headers, rows, notes, orientation: 'landscape', signer });
      } else if (format === 'excel') {
        exportToExcel(`rekap_kehadiran_siswa_${periodSlug}.xlsx`, 'Kehadiran Siswa', headers, rows, {
          title,
          subtitle,
        });
      } else if (format === 'word') {
        await exportToWord(
          `rekap_kehadiran_siswa_${periodSlug}.docx`,
          title,
          subtitle,
          headers,
          rows,
          notes,
          signer
        );
      } else {
        await exportToPDF(`rekap_kehadiran_siswa_${periodSlug}.pdf`, title, subtitle, headers, rows, {
          notes,
          orientation: 'landscape',
          signer,
        });
      }
      setMessage(
        format === 'print'
          ? `Jendela cetak Rekap Kehadiran Siswa ${periodLabel} dibuka.`
          : `Rekap Kehadiran Siswa ${periodLabel} berhasil diunduh.`
      );
    } finally {
      setBusy(null);
    }
  };

  const exportPeriodDaily = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`att-daily-${format}`);
    setMessage(null);
    setError(null);
    try {
      const target = filteredRecapDaily;
      const headers = ['Tanggal', 'Kelas', 'Hadir', 'Izin', 'Sakit', 'Alpa', 'Total'];
      const rows = target.map((r) => [
        r.date,
        r.class_name,
        r.hadir,
        r.izin,
        r.sakit,
        r.alpa,
        r.hadir + r.izin + r.sakit + r.alpa,
      ]);
      const title = `Rekap Kehadiran Harian (${periodLabel}) — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name} · Filter: ${recapClassName}`;
      if (format === 'print') {
        printDocument({ title, subtitle, headers, rows, signer });
      } else if (format === 'excel') {
        exportToExcel(`rekap_kehadiran_harian_${periodSlug}.xlsx`, 'Kehadiran Harian', headers, rows, {
          title,
          subtitle,
        });
      } else if (format === 'word') {
        await exportToWord(`rekap_kehadiran_harian_${periodSlug}.docx`, title, subtitle, headers, rows, undefined, signer);
      } else {
        await exportToPDF(`rekap_kehadiran_harian_${periodSlug}.pdf`, title, subtitle, headers, rows, { signer });
      }
      setMessage(
        format === 'print'
          ? `Jendela cetak Kehadiran Harian ${periodLabel} dibuka.`
          : `Rekap Kehadiran Harian ${periodLabel} berhasil diunduh.`
      );
    } finally {
      setBusy(null);
    }
  };

  const exportCurriculum = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`curr-${format}`);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ curriculumDocs: CurriculumDoc[] }>('/planning/overview');
      const headers = ['Jenis', 'Kode', 'Kelas/Fase', 'Judul Perangkat', 'Status', 'Tenggat'];
      const rows = res.curriculumDocs.map((d) => [d.doc_type, d.code || '-', d.class_level, d.title, d.status, d.due_date || '-']);
      const title = `Perangkat Perencanaan — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_perangkat_ajar.xlsx', 'Perangkat Ajar', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_perangkat_ajar.docx', title, subtitle, headers, rows, undefined, signer);
      else await exportToPDF('laporan_perangkat_ajar.pdf', title, subtitle, headers, rows, { signer });
      setMessage(format === 'print' ? 'Jendela cetak Perangkat Ajar dibuka.' : 'Laporan Perangkat Ajar berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const exportDocuments = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`doc-${format}`);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ documents: TeacherDocument[] }>('/documents');
      const headers = ['Kategori', 'Judul Dokumen', 'Tanggal', 'Status', 'Catatan'];
      const rows = res.documents.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]);
      const title = `Portofolio Dokumen — ${user.name}`;
      const subtitle = `Mata Pelajaran: ${user.subject_name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_dokumen_guru.xlsx', 'Dokumen Guru', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_dokumen_guru.docx', title, subtitle, headers, rows, undefined, signer);
      else await exportToPDF('laporan_dokumen_guru.pdf', title, subtitle, headers, rows, { signer });
      setMessage(format === 'print' ? 'Jendela cetak Dokumen Guru dibuka.' : 'Rekap Dokumen Guru berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const exportLab = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`lab-${format}`);
    setMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ inventory: LabInventoryItem[] }>('/lab/overview');
      const headers = ['Nama Alat/Bahan', 'Kategori', 'Jumlah', 'Satuan', 'Kondisi', 'Lokasi'];
      const rows = res.inventory.map((i) => [i.item_name, i.category, i.quantity, i.unit, i.condition, i.location]);
      const title = `Inventaris Laboratorium ${user.subject_name}`;
      const subtitle = `Penanggung Jawab: ${user.name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_inventaris_lab.xlsx', 'Inventaris Lab', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_inventaris_lab.docx', title, subtitle, headers, rows, undefined, signer);
      else await exportToPDF('laporan_inventaris_lab.pdf', title, subtitle, headers, rows, { signer });
      setMessage(format === 'print' ? 'Jendela cetak Inventaris Lab dibuka.' : 'Laporan Inventaris Laboratorium berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const renderCardActions = (onAction: (fmt: 'print' | 'excel' | 'word' | 'pdf') => Promise<void>) => (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('print')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
      >
        <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
        <span>Cetak</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('excel')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
      >
        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
        <span>Unduh Excel</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('word')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
      >
        <FileType2 className="w-4 h-4 text-blue-600" />
        <span>Unduh Word</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('pdf')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-60"
      >
        <FileText className="w-4 h-4" />
        <span>Unduh PDF</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Printer className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold">Pusat Laporan Administrasi</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cetak, pratinjau, dan unduh rekap jurnal, foto dokumentasi, kehadiran, nilai, dan perangkat {user.subject_name}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500">Filter Kelas Nilai:</label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(Number(e.target.value))}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
          {message}
        </div>
      )}

      {/* Rekap Data Jurnal & Kehadiran Per Bulan / Semester / Tahun */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Rekap Data Jurnal & Kehadiran ({periodLabel})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Filter rekapitulasi jurnal mengajar beserta foto dokumentasi dan kehadiran siswa berdasarkan bulan, semester, atau tahun.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-950">
            {[
              { id: 'month' as const, label: 'Per Bulan' },
              { id: 'semester' as const, label: 'Per Semester' },
              { id: 'year' as const, label: 'Per Tahun' },
            ].map((tab, idx) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriodMode(tab.id)}
                className={`px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  idx > 0 ? 'border-l border-slate-200 dark:border-slate-700' : ''
                } ${
                  periodMode === tab.id
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Period & Class Controls */}
        <div className="flex flex-wrap items-end gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          {periodMode === 'month' && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Pilih Bulan</label>
              <input
                type="month"
                value={recapMonth}
                onChange={(e) => setRecapMonth(e.target.value)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          )}

          {periodMode === 'semester' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Semester</label>
                <select
                  value={recapSemester}
                  onChange={(e) => setRecapSemester(e.target.value === 'Genap' ? 'Genap' : 'Ganjil')}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium"
                >
                  <option value="Ganjil">Semester Ganjil (Jul–Des)</option>
                  <option value="Genap">Semester Genap (Jan–Jun)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Tahun</label>
                <select
                  value={recapYear}
                  onChange={(e) => setRecapYear(e.target.value)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {periodMode === 'year' && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Pilih Tahun</label>
              <select
                value={recapYear}
                onChange={(e) => setRecapYear(e.target.value)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Filter Kelas</label>
            <select
              value={recapClassId}
              onChange={(e) => setRecapClassId(Number(e.target.value))}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium"
            >
              <option value={0}>Semua Kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Jenis Jurnal</label>
            <select
              value={recapActivityType}
              onChange={(e) =>
                setRecapActivityType(e.target.value as 'Semua' | JournalActivityType)
              }
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium"
            >
              <option value="Semua">Semua Jenis</option>
              {JOURNAL_ACTIVITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-slate-500 mb-1">Cari Data</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={recapSearch}
                onChange={(e) => setRecapSearch(e.target.value)}
                placeholder="Cari materi, agenda, nama siswa, atau kelas..."
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Pertemuan Jurnal</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {recapJournals.length}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
              <Camera className="w-3 h-3 text-sky-600" />
              <span>{journalsWithPhotoCount} jurnal dengan foto</span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Total Kehadiran (Hadir)</p>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-600 mt-1">
              {periodAttTotals.hadir}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {periodAttTotals.total > 0 ? `${periodAttPct}% tingkat kehadiran` : 'Belum ada data presensi'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Sakit & Izin</p>
            <p className="text-xl font-bold font-mono tabular-nums text-amber-600 mt-1">
              {periodAttTotals.sakit + periodAttTotals.izin}
            </p>
            <p className="text-[11px] text-slate-500 font-mono mt-0.5">
              Sakit {periodAttTotals.sakit} · Izin {periodAttTotals.izin}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
            <p className="text-[11px] font-medium text-slate-500">Alpa (Tanpa Keterangan)</p>
            <p className="text-xl font-bold font-mono tabular-nums text-rose-600 mt-1">
              {periodAttTotals.alpa}
            </p>
            <p className="text-[11px] text-slate-500 font-mono mt-0.5">
              {recapDaily.length} sesi pertemuan tercatat
            </p>
          </div>
        </div>

        {/* Section Tabs + Action Export */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center border-b border-slate-200 dark:border-slate-800 gap-1">
            {[
              { id: 'journals' as const, label: `Jurnal & Foto (${filteredRecapJournals.length})` },
              { id: 'students' as const, label: `Kehadiran Per Siswa (${filteredRecapStudents.length})` },
              { id: 'daily' as const, label: `Kehadiran Harian (${filteredRecapDaily.length})` },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setRecapSection(s.id)}
                className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap -mb-px ${
                  recapSection === s.id
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {recapSection === 'journals' ? (
            <ExportButtons
              compact
              onPrint={() => void exportPeriodJournals('print')}
              onExcel={() => void exportPeriodJournals('excel')}
              onWord={() => void exportPeriodJournals('word')}
              onPdf={() => void exportPeriodJournals('pdf')}
            />
          ) : recapSection === 'students' ? (
            <ExportButtons
              compact
              onPrint={() => void exportPeriodStudents('print')}
              onExcel={() => void exportPeriodStudents('excel')}
              onWord={() => void exportPeriodStudents('word')}
              onPdf={() => void exportPeriodStudents('pdf')}
            />
          ) : (
            <ExportButtons
              compact
              onPrint={() => void exportPeriodDaily('print')}
              onExcel={() => void exportPeriodDaily('excel')}
              onWord={() => void exportPeriodDaily('word')}
              onPdf={() => void exportPeriodDaily('pdf')}
            />
          )}
        </div>

        {/* Table Content */}
        {recapLoading ? (
          <div className="h-44 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : recapSection === 'journals' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-2.5 pr-2 w-9">No</th>
                  <th className="py-2.5 px-2">Tanggal</th>
                  <th className="py-2.5 px-2">Jenis & Kelas</th>
                  <th className="py-2.5 px-2">Waktu/Jam</th>
                  <th className="py-2.5 px-2">Materi / Agenda & Catatan</th>
                  <th className="py-2.5 px-2 text-center">Hadir / Absen</th>
                  <th className="py-2.5 px-2">Status</th>
                  <th className="py-2.5 pl-2 text-center w-36">Foto Dokumentasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRecapJournals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                      Belum ada catatan jurnal pada {periodLabel} ({recapClassName}).
                    </td>
                  </tr>
                ) : (
                  filteredRecapJournals.map((j, idx) => {
                    const jType = j.activity_type || 'Jurnal Mengajar';
                    return (
                      <tr key={j.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-middle">
                        <td className="py-3 pr-2 font-mono tabular-nums text-xs text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-2 font-mono tabular-nums text-xs whitespace-nowrap">{j.date}</td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md border ${getJournalBadgeClass(
                              jType
                            )}`}
                          >
                            {jType}
                          </span>
                          <p className="text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
                            {j.class_name}
                          </p>
                        </td>
                        <td className="py-3 px-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {j.period_label}
                        </td>
                        <td className="py-3 px-2 min-w-[200px]">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{j.topic}</p>
                          {j.method && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {jType === 'Jurnal Mengajar' ? 'Metode:' : 'Lokasi/Penyelenggara:'} {j.method}
                            </p>
                          )}
                          {j.obstacles && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                              {jType === 'Jurnal Mengajar' ? 'Kendala:' : 'Catatan:'} {j.obstacles}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-2 text-center font-mono tabular-nums text-xs whitespace-nowrap">
                          {jType === 'Jurnal Mengajar' ? (
                            <>
                              <span className="text-emerald-600 font-semibold">{j.present_count} H</span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span className="text-rose-600 font-semibold">{j.absent_count} TH</span>
                            </>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              j.status === 'Terlaksana'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {j.status}
                          </span>
                        </td>
                        <td className="py-3 pl-2 text-center">
                          {j.photo_file_id ? (
                            <ReportJournalPhotoThumb
                              fileId={j.photo_file_id}
                              fileName={j.photo_name || 'Dokumentasi.jpg'}
                              topic={j.topic}
                              onZoom={setLightboxPhoto}
                            />
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Tidak ada foto</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : recapSection === 'students' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-2.5 pr-2 w-9">No</th>
                  <th className="py-2.5 px-2">NIS</th>
                  <th className="py-2.5 px-2">Nama Siswa</th>
                  <th className="py-2.5 px-2">Kelas</th>
                  <th className="py-2.5 px-2 text-center">L/P</th>
                  <th className="py-2.5 px-2 text-right text-emerald-700 dark:text-emerald-400">Hadir</th>
                  <th className="py-2.5 px-2 text-right text-amber-700 dark:text-amber-400">Sakit</th>
                  <th className="py-2.5 px-2 text-right text-sky-700 dark:text-sky-400">Izin</th>
                  <th className="py-2.5 px-2 text-right text-rose-700 dark:text-rose-400">Alpa</th>
                  <th className="py-2.5 px-2 text-right">Total</th>
                  <th className="py-2.5 pl-2 text-right">% Hadir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRecapStudents.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-xs text-slate-500">
                      Belum ada data kehadiran siswa pada {periodLabel} ({recapClassName}).
                    </td>
                  </tr>
                ) : (
                  filteredRecapStudents.map((s, idx) => {
                    const pct = s.total > 0 ? Math.round((s.hadir / s.total) * 100) : 0;
                    return (
                      <tr key={`${s.class_id}_${s.student_id}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 pr-2 font-mono tabular-nums text-xs text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-2 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                          {s.nis}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-900 dark:text-slate-100">{s.name}</td>
                        <td className="py-2.5 px-2 text-xs text-slate-600 dark:text-slate-400">{s.class_name}</td>
                        <td className="py-2.5 px-2 text-center text-xs">{s.gender}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-emerald-600">
                          {s.hadir}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-amber-600">
                          {s.sakit}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-sky-600">
                          {s.izin}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-rose-600">
                          {s.alpa}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{s.total}</td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-xs font-semibold">
                          {s.total > 0 ? `${pct}%` : '-'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredRecapStudents.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 font-semibold text-xs">
                    <td colSpan={5} className="py-2.5 pr-2 text-slate-700 dark:text-slate-300">
                      Total Periode ({periodLabel})
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-600">
                      {periodAttTotals.hadir}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-600">
                      {periodAttTotals.sakit}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-600">
                      {periodAttTotals.izin}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-600">
                      {periodAttTotals.alpa}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {periodAttTotals.total}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                      {periodAttTotals.total > 0 ? `${periodAttPct}%` : '-'}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-2.5 pr-3">Tanggal</th>
                  <th className="py-2.5 px-3">Kelas</th>
                  <th className="py-2.5 px-2 text-right">Hadir</th>
                  <th className="py-2.5 px-2 text-right">Izin</th>
                  <th className="py-2.5 px-2 text-right">Sakit</th>
                  <th className="py-2.5 px-2 text-right">Alpa</th>
                  <th className="py-2.5 pl-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRecapDaily.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                      Belum ada riwayat presensi harian pada {periodLabel} ({recapClassName}).
                    </td>
                  </tr>
                ) : (
                  filteredRecapDaily.map((r) => (
                    <tr key={`${r.class_id}|${r.date}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{r.date}</td>
                      <td className="py-2.5 px-3 font-medium">{r.class_name}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-600">{r.hadir}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-600">{r.izin}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-600">{r.sakit}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-600">{r.alpa}</td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-medium">
                        {r.hadir + r.izin + r.sakit + r.alpa}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Export Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Card 1: Rekap Nilai & Rapor */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display font-semibold text-base">Laporan Nilai & Deskripsi Rapor</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Nilai formatif, sumatif, predikat, status ketuntasan, dan deskripsi capaian untuk kelas {className}.
            </p>
          </div>
          {renderCardActions(exportGrades)}
        </div>

        {/* Card 2: Jurnal Mengajar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-base">Laporan Jurnal Mengajar & Foto</h3>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-300">
                {periodLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Ekspor cepat catatan tatap muka, materi pokok, kehadiran, dan foto dokumentasi lanskap sesuai filter periode aktif.
            </p>
          </div>
          {renderCardActions(exportPeriodJournals)}
        </div>

        {/* Card 3: Perangkat Perencanaan */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display font-semibold text-base">Laporan Perangkat Ajar (CP, TP, ATP, RPP)</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Daftar kelengkapan dokumen perencanaan pembelajaran Anda pada tahun ajaran aktif.
            </p>
          </div>
          {renderCardActions(exportCurriculum)}
        </div>

        {/* Card 4: Dokumen Kinerja */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display font-semibold text-base">Portofolio Dokumen & Kinerja Guru</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Rekap SK tugas, refleksi mengajar, dokumen kinerja, dan sertifikat pengembangan diri.
            </p>
          </div>
          {renderCardActions(exportDocuments)}
        </div>

        {/* Card 5: Inventaris Lab (hanya mapel dengan lab) */}
        {user.has_lab && (
          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-semibold text-base">Laporan Inventaris Alat & Bahan Laboratorium</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Daftar stok alat, bahan praktikum, kondisi kelayakan, dan lokasi penyimpanan laboratorium.
              </p>
            </div>
            {renderCardActions(exportLab)}
          </div>
        )}
      </div>

      {/* Lightbox Modal untuk Foto Jurnal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {lightboxPhoto.title}
                </p>
                <p className="text-xs text-slate-500 truncate">{lightboxPhoto.fileName}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void downloadProtectedFile(lightboxPhoto.fileId, lightboxPhoto.fileName)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Tutup foto"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="bg-slate-100 dark:bg-slate-950 p-4 flex items-center justify-center">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.title}
                className="max-h-[75vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
