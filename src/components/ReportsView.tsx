import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, FileType2, Printer } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  exportToExcel,
  exportToPDF,
  exportToWord,
  prepareEmbeddedImages,
  printDocument,
} from '../lib/exportUtils.ts';
import type {
  ClassItem,
  CurriculumDoc,
  GradeRow,
  LabInventoryItem,
  TeacherDocument,
  TeachingJournal,
  User,
} from '../types.ts';

interface ReportsViewProps {
  user: User;
  classes: ClassItem[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({ user, classes }) => {
  const [selectedClassId, setSelectedClassId] = useState<number>(classes[0]?.id || 0);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedClassId && classes[0]) setSelectedClassId(classes[0].id);
  }, [classes, selectedClassId]);

  const className = classes.find((c) => c.id === selectedClassId)?.name || 'Kelas';
  const signer = {
    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
    name: user.name,
    nip: user.nip,
  };

  const exportGrades = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`grades-${format}`);
    setMessage(null);
    try {
      const res = await apiFetch<{ rows: GradeRow[] }>(`/grading/scores?class_id=${selectedClassId}`);
      const headers = ['NIS', 'Nama Siswa', 'T1', 'T2', 'T3', 'UH', 'UTS', 'N. Akhir', 'Predikat', 'Status'];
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
        exportToExcel(`laporan_nilai_${className}.xlsx`, 'Nilai Siswa', [...headers, 'Deskripsi Rapor'], res.rows.map((g) => [
          g.nis, g.student_name, g.f1, g.f2, g.f3, g.slm, g.sas, g.final_score, g.predicate, g.status, g.report_description,
        ]), { title, subtitle });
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
        exportToPDF(`laporan_nilai_${className}.pdf`, title, subtitle, headers, rows, { orientation: 'landscape', signer });
      }
      setMessage(format === 'print' ? `Jendela cetak Nilai ${className} dibuka.` : `Laporan Nilai ${className} berhasil diunduh.`);
    } finally {
      setBusy(null);
    }
  };

  const exportJournals = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`journal-${format}`);
    setMessage(null);
    try {
      const res = await apiFetch<{ journals: TeachingJournal[] }>('/teaching/overview');
      const headers = ['Tanggal', 'Kelas', 'Jam', 'Materi Pokok', 'Hadir', 'Absen', 'Status', 'Foto Dokumentasi'];
      const rows = res.journals.map((j) => [
        j.date,
        j.class_name,
        j.period_label,
        j.topic,
        j.present_count,
        j.absent_count,
        j.status,
        j.photo_name || 'Tidak ada foto',
      ]);
      const title = `Jurnal Mengajar — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name}`;
      if (format === 'excel') {
        exportToExcel('laporan_jurnal_mengajar.xlsx', 'Jurnal Mengajar', headers, rows, { title, subtitle });
      } else {
        const rowImages = await prepareEmbeddedImages(
          res.journals.map((j) => ({ fileId: j.photo_file_id, caption: j.photo_name || undefined }))
        );
        if (format === 'print') {
          printDocument({
            title,
            subtitle,
            headers,
            rows,
            orientation: 'landscape',
            signer,
            rowImages,
          });
        } else if (format === 'word') {
          await exportToWord(
            'laporan_jurnal_mengajar.docx',
            title,
            subtitle,
            headers,
            rows,
            undefined,
            signer,
            { rowImages }
          );
        } else {
          await exportToPDF('laporan_jurnal_mengajar.pdf', title, subtitle, headers, rows, {
            orientation: 'landscape',
            signer,
            rowImages,
          });
        }
      }
      setMessage(format === 'print' ? 'Jendela cetak Jurnal Mengajar dibuka.' : 'Laporan Jurnal Mengajar berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const exportCurriculum = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`curr-${format}`);
    setMessage(null);
    try {
      const res = await apiFetch<{ curriculumDocs: CurriculumDoc[] }>('/planning/overview');
      const headers = ['Jenis', 'Kode', 'Kelas/Fase', 'Judul Perangkat', 'Status', 'Tenggat'];
      const rows = res.curriculumDocs.map((d) => [d.doc_type, d.code || '-', d.class_level, d.title, d.status, d.due_date || '-']);
      const title = `Perangkat Perencanaan — ${user.subject_name}`;
      const subtitle = `Guru: ${user.name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_perangkat_ajar.xlsx', 'Perangkat Ajar', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_perangkat_ajar.docx', title, subtitle, headers, rows, undefined, signer);
      else exportToPDF('laporan_perangkat_ajar.pdf', title, subtitle, headers, rows, { signer });
      setMessage(format === 'print' ? 'Jendela cetak Perangkat Ajar dibuka.' : 'Laporan Perangkat Ajar berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const exportDocuments = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`doc-${format}`);
    setMessage(null);
    try {
      const res = await apiFetch<{ documents: TeacherDocument[] }>('/documents');
      const headers = ['Kategori', 'Judul Dokumen', 'Tanggal', 'Status', 'Catatan'];
      const rows = res.documents.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]);
      const title = `Portofolio Dokumen — ${user.name}`;
      const subtitle = `Mata Pelajaran: ${user.subject_name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_dokumen_guru.xlsx', 'Dokumen Guru', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_dokumen_guru.docx', title, subtitle, headers, rows, undefined, signer);
      else exportToPDF('laporan_dokumen_guru.pdf', title, subtitle, headers, rows, { signer });
      setMessage(format === 'print' ? 'Jendela cetak Dokumen Guru dibuka.' : 'Rekap Dokumen Guru berhasil diunduh.');
    } finally {
      setBusy(null);
    }
  };

  const exportLab = async (format: 'print' | 'excel' | 'word' | 'pdf') => {
    setBusy(`lab-${format}`);
    setMessage(null);
    try {
      const res = await apiFetch<{ inventory: LabInventoryItem[] }>('/lab/overview');
      const headers = ['Nama Alat/Bahan', 'Kategori', 'Jumlah', 'Satuan', 'Kondisi', 'Lokasi'];
      const rows = res.inventory.map((i) => [i.item_name, i.category, i.quantity, i.unit, i.condition, i.location]);
      const title = `Inventaris Laboratorium ${user.subject_name}`;
      const subtitle = `Penanggung Jawab: ${user.name}`;
      if (format === 'print') printDocument({ title, subtitle, headers, rows, signer });
      else if (format === 'excel') exportToExcel('laporan_inventaris_lab.xlsx', 'Inventaris Lab', headers, rows, { title, subtitle });
      else if (format === 'word') await exportToWord('laporan_inventaris_lab.docx', title, subtitle, headers, rows, undefined, signer);
      else exportToPDF('laporan_inventaris_lab.pdf', title, subtitle, headers, rows, { signer });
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
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />
        <span>Cetak</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('excel')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
        <span>Unduh Excel</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('word')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        <FileType2 className="w-4 h-4 text-blue-600" />
        <span>Unduh Word</span>
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void onAction('pdf')}
        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0D6EFD] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95"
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
              Cetak dan unduh seluruh laporan pembelajaran {user.subject_name} dalam format Excel, Word, dan PDF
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

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
          {message}
        </div>
      )}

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
            <h3 className="font-display font-semibold text-base">Laporan Jurnal Mengajar & Kehadiran</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Rekap catatan tatap muka, materi pokok, jumlah siswa hadir, kendala kelas, beserta foto dokumentasi pembelajaran.
            </p>
          </div>
          {renderCardActions(exportJournals)}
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
    </div>
  );
};
