import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BarChart3,
  CheckSquare,
  ClipboardList,
  Eraser,
  FileQuestion,
  FileSpreadsheet,
  GraduationCap,
  LayoutGrid,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, printDocument } from '../lib/exportUtils.ts';
import type { ClassItem, ExamBlueprint, GradeRow, QuestionItem, RubricItem, User } from '../types.ts';
import { CsvGradeImportPanel } from './CsvGradeImportPanel.tsx';
import { ExportButtons } from './ExportButtons.tsx';
import { SectionMenu } from './SectionMenu.tsx';

interface GradingViewProps {
  user: User;
  classes: ClassItem[];
}

type GradingSubTab =
  | 'nilai'
  | 'input_csv'
  | 'analisis'
  | 'banksoal'
  | 'kisikisi'
  | 'rubrik'
  | 'setting_kkm';

function previewCalc(row: GradeRow) {
  const avgF = (Number(row.f1) + Number(row.f2) + Number(row.f3)) / 3;
  const finalScore = Math.round((avgF * 0.4 + Number(row.slm) * 0.3 + Number(row.sas) * 0.3) * 10) / 10;
  let predicate = 'D';
  if (finalScore >= 90) predicate = 'A';
  else if (finalScore >= 80) predicate = 'B';
  else if (finalScore >= row.kktp) predicate = 'C';
  const status: GradeRow['status'] =
    finalScore < row.kktp ? 'Remedial' : finalScore >= 88 ? 'Pengayaan' : 'Tuntas';
  return { finalScore, predicate, status };
}

export const GradingView: React.FC<GradingViewProps> = ({ user, classes }) => {
  const [subTab, setSubTab] = useState<GradingSubTab>('nilai');
  const [selectedClassId, setSelectedClassId] = useState<number>(classes[0]?.id || 0);
  const [grades, setGrades] = useState<GradeRow[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [blueprints, setBlueprints] = useState<ExamBlueprint[]>([]);
  const [rubrics, setRubrics] = useState<RubricItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Question form
  const [qClassLevel, setQClassLevel] = useState('Kelas X');
  const [qType, setQType] = useState<'PG' | 'Uraian'>('PG');
  const [qDiff, setQDiff] = useState<'Mudah' | 'Sedang' | 'Sulit'>('Sedang');
  const [qTp, setQTp] = useState('');
  const [qText, setQText] = useState('');
  const [qOpts, setQOpts] = useState('');
  const [qKey, setQKey] = useState('');
  const [qSearch, setQSearch] = useState('');

  // Blueprint form
  const [bpExam, setBpExam] = useState('Asesmen Sumatif Akhir Semester');
  const [bpClass, setBpClass] = useState('Kelas X');
  const [bpTp, setBpTp] = useState('');
  const [bpInd, setBpInd] = useState('');
  const [bpCog, setBpCog] = useState('C3 - Menerapkan');
  const [bpNum, setBpNum] = useState('1, 2');

  // Rubric form
  const [rbTitle, setRbTitle] = useState('');
  const [rbClass, setRbClass] = useState('Kelas X');
  const [rbAspek1, setRbAspek1] = useState('Ketepatan Konsep');
  const [rbBobot1, setRbBobot1] = useState(50);
  const [rbAspek2, setRbAspek2] = useState('Sistematika & Penyajian');
  const [rbBobot2, setRbBobot2] = useState(50);

  // Setting KKM & Kosongkan Nilai
  const [kkmValue, setKkmValue] = useState<number>(75);
  const [kkmScope, setKkmScope] = useState<'class' | 'all'>('class');
  const [kkmSaving, setKkmSaving] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearScope, setClearScope] = useState<'class' | 'all'>('class');
  const [clearing, setClearing] = useState(false);

  const loadMeta = async () => {
    try {
      const res = await apiFetch<{
        questions: QuestionItem[];
        blueprints: ExamBlueprint[];
        rubrics: RubricItem[];
      }>('/grading/overview');
      setQuestions(res.questions);
      setBlueprints(res.blueprints);
      setRubrics(res.rubrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat perangkat penilaian.');
    }
  };

  const loadScores = async (cid: number, silent = false) => {
    if (!cid) return;
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ rows: GradeRow[]; class_kkm?: number }>(`/grading/scores?class_id=${cid}`);
      setGrades(res.rows);
      if (typeof res.class_kkm === 'number') {
        setKkmValue(res.class_kkm);
      } else if (res.rows[0]) {
        setKkmValue(res.rows[0].kktp);
      }
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat daftar nilai.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadMeta();
  }, [user.id]);

  useEffect(() => {
    void loadScores(selectedClassId, false);
  }, [selectedClassId]);

  useRealtimeRefresh(['grading', 'all'], () => {
    void loadMeta();
    void loadScores(selectedClassId, true);
  });

  const updateScoreField = (
    studentId: number,
    field: 'f1' | 'f2' | 'f3' | 'slm' | 'sas' | 'kktp' | 'report_description' | 'remedial_note',
    val: string | number
  ) => {
    setGrades((prev) =>
      prev.map((row) => {
        if (row.student_id !== studentId) return row;
        const updated = { ...row, [field]: val };
        if (field !== 'report_description' && field !== 'remedial_note') {
          const calc = previewCalc(updated);
          updated.final_score = calc.finalScore;
          updated.predicate = calc.predicate;
          updated.status = calc.status;
        }
        return updated;
      })
    );
  };

  const handleSaveGrades = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/grading/scores/save', {
        method: 'POST',
        body: JSON.stringify({
          class_id: selectedClassId,
          items: grades.map((g) => ({
            student_id: g.student_id,
            f1: Number(g.f1),
            f2: Number(g.f2),
            f3: Number(g.f3),
            slm: Number(g.slm),
            sas: Number(g.sas),
            kktp: Number(g.kktp),
            report_description: g.report_description,
            remedial_note: g.remedial_note,
          })),
        }),
      });
      await loadScores(selectedClassId);
      setFeedback('Seluruh nilai, predikat, dan deskripsi rapor berhasil dihitung dan disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan nilai.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKkm = async (e: React.FormEvent) => {
    e.preventDefault();
    setKkmSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; kkm: number; updatedClasses: number }>('/grading/kkm', {
        method: 'POST',
        body: JSON.stringify({
          kkm: Number(kkmValue),
          scope: kkmScope,
          class_id: selectedClassId,
        }),
      });
      await loadScores(selectedClassId);
      setFeedback(
        kkmScope === 'all'
          ? `KKM berhasil diatur ke ${res.kkm} untuk seluruh ${res.updatedClasses} kelas yang Anda ampu.`
          : `KKM kelas ${selectedClassName} berhasil diatur ke ${res.kkm}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan KKM.');
    } finally {
      setKkmSaving(false);
    }
  };

  const handleClearScores = async () => {
    setClearing(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/grading/scores/clear', {
        method: 'POST',
        body: JSON.stringify({
          scope: clearScope,
          class_id: selectedClassId,
        }),
      });
      setShowClearModal(false);
      await loadScores(selectedClassId);
      setFeedback(
        clearScope === 'all'
          ? 'Seluruh nilai pada semua kelas yang Anda ampu berhasil dikosongkan.'
          : `Seluruh nilai pada kelas ${selectedClassName} berhasil dikosongkan.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengosongkan nilai.');
    } finally {
      setClearing(false);
    }
  };

  const selectedClassName = classes.find((c) => c.id === selectedClassId)?.name || '';

  const analysisStats = useMemo(() => {
    if (grades.length === 0) {
      return { avg: 0, max: 0, min: 0, passRate: 0, remedial: [] as GradeRow[], pengayaan: [] as GradeRow[] };
    }
    const scores = grades.map((g) => g.final_score);
    const avg = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const passed = grades.filter((g) => g.status !== 'Remedial').length;
    const passRate = Math.round((passed / grades.length) * 100);
    return {
      avg,
      max,
      min,
      passRate,
      remedial: grades.filter((g) => g.status === 'Remedial'),
      pengayaan: grades.filter((g) => g.status === 'Pengayaan'),
    };
  }, [grades]);

  const exportRows = grades.map((g) => [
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
  ]);

  const filteredQuestions = questions.filter((q) =>
    !qSearch.trim()
      ? true
      : q.question_text.toLowerCase().includes(qSearch.toLowerCase()) ||
        q.tp_code.toLowerCase().includes(qSearch.toLowerCase())
  );

  const gradingSigner = {
    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
    name: user.name,
    nip: user.nip,
  };

  const rubricExportRows = rubrics.flatMap((r) => {
    let criteria: Array<{ aspek: string; bobot: number; deskripsi: string }> = [];
    try {
      criteria = JSON.parse(r.criteria_json || '[]');
    } catch {
      criteria = [];
    }
    if (criteria.length === 0) {
      return [[r.title, r.class_level, r.max_score, '-', '-', '-']];
    }
    return criteria.map((c) => [r.title, r.class_level, r.max_score, c.aspek, `${c.bobot}%`, c.deskripsi]);
  });

  const analysisRows = grades.map((g) => [
    g.nis,
    g.student_name,
    g.kktp,
    g.final_score,
    g.predicate,
    g.status,
      g.status === 'Remedial'
      ? g.remedial_note || 'Perlu bimbingan ulang & uji ulang KKM'
      : g.status === 'Pengayaan'
      ? g.remedial_note || 'Tugas pendalaman / tutor sebaya'
      : 'Tuntas',
  ]);

  const analysisNotes = [
    `Rata-rata Kelas: ${analysisStats.avg} · Nilai Tertinggi: ${analysisStats.max} · Terendah: ${analysisStats.min}`,
    `Ketuntasan Klasikal: ${analysisStats.passRate}% · Remedial: ${analysisStats.remedial.length} Siswa · Pengayaan: ${analysisStats.pengayaan.length} Siswa`,
  ];

  return (
    <div className="space-y-6">
      <SectionMenu
        title="Menu Penilaian & Ujian"
        subtitle={`Mata Pelajaran ${user.subject_name}`}
        icon={GraduationCap}
        activeId={subTab}
        onChange={setSubTab}
        groups={[
          {
            id: 'nilai_kelompok',
            label: 'Input, Impor & Analisis Nilai',
            items: [
              {
                id: 'nilai',
                label: 'Daftar Nilai & Rapor',
                description: 'Input T1–T3, UTS & UAS',
                icon: ClipboardList,
                tone: 'emerald',
                motif: 'grades',
              },
              {
                id: 'input_csv',
                label: 'Input Nilai CSV',
                description: 'Lengkap atau per T1–UAS',
                icon: FileSpreadsheet,
                tone: 'teal',
                motif: 'csv',
              },
              {
                id: 'analisis',
                label: 'Analisis & Remedial',
                description: 'Statistik ketuntasan kelas',
                icon: BarChart3,
                tone: 'sky',
                motif: 'chart',
              },
            ],
          },
          {
            id: 'perangkat_soal',
            label: 'Perangkat Soal & Ketuntasan',
            items: [
              {
                id: 'banksoal',
                label: 'Bank Soal',
                description: 'Koleksi butir evaluasi',
                icon: FileQuestion,
                badge: questions.length,
                tone: 'indigo',
                motif: 'quiz',
              },
              {
                id: 'kisikisi',
                label: 'Kisi-Kisi',
                description: 'Pemetaan indikator soal',
                icon: LayoutGrid,
                badge: blueprints.length,
                tone: 'violet',
                motif: 'grid',
              },
              {
                id: 'rubrik',
                label: 'Rubrik Penilaian',
                description: 'Pedoman skor kinerja',
                icon: CheckSquare,
                badge: rubrics.length,
                tone: 'amber',
                motif: 'rubric',
              },
              {
                id: 'setting_kkm',
                label: 'Setting KKM',
                description: 'Atur batas tuntas nilai',
                icon: SlidersHorizontal,
                tone: 'slate',
                motif: 'sliders',
              },
            ],
          },
        ]}
        rightSlot={
          <button
            type="button"
            onClick={() => {
              setClearScope('class');
              setShowClearModal(true);
            }}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Kosongkan Semua Nilai</span>
          </button>
        }
      />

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

      {(subTab === 'nilai' || subTab === 'analisis') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-500">Pilih Kelas:</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(Number(e.target.value))}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSubTab('setting_kkm')}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Setting KKM: {grades[0]?.kktp ?? kkmValue}</span>
            </button>
            <span className="text-xs text-slate-500">
              Rumus Otomatis: 40% Rata-rata Tugas (T1–T3) + 30% UTS + 30% UAS
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === 'analisis' ? (
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Analisis Ketuntasan, Remedial & Pengayaan — Kelas ${selectedClassName}`,
                    subtitle: `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    headers: ['NIS', 'Nama Siswa', 'KKM', 'N. Akhir', 'Predikat', 'Status', 'Tindak Lanjut'],
                    rows: analysisRows,
                    notes: analysisNotes,
                    signer: gradingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    `analisis_hasil_${selectedClassName}.xlsx`,
                    'Analisis Hasil',
                    ['NIS', 'Nama Siswa', 'KKM', 'N. Akhir', 'Predikat', 'Status', 'Tindak Lanjut'],
                    analysisRows,
                    {
                      title: `Analisis Ketuntasan, Remedial & Pengayaan — Kelas ${selectedClassName}`,
                      subtitle: `Guru: ${user.name} · ${user.subject_name}`,
                    }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    `analisis_hasil_${selectedClassName}.docx`,
                    `Analisis Ketuntasan, Remedial & Pengayaan — Kelas ${selectedClassName}`,
                    `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    ['NIS', 'Nama Siswa', 'KKM', 'N. Akhir', 'Predikat', 'Status', 'Tindak Lanjut'],
                    analysisRows,
                    analysisNotes,
                    gradingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    `analisis_hasil_${selectedClassName}.pdf`,
                    `Analisis Ketuntasan & Remedial — ${selectedClassName}`,
                    `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    ['NIS', 'Nama Siswa', 'KKM', 'N. Akhir', 'Pred', 'Status', 'Tindak Lanjut'],
                    analysisRows,
                    { notes: analysisNotes, signer: gradingSigner }
                  )
                }
              />
            ) : (
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Daftar Nilai & Deskripsi Rapor — Kelas ${selectedClassName}`,
                    subtitle: `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    headers: ['NIS', 'Nama Siswa', 'T1', 'T2', 'T3', 'UTS', 'UAS', 'N. Akhir', 'Pred', 'Status'],
                    rows: grades.map((g) => [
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
                    ]),
                    orientation: 'landscape',
                    notes: ['Rumus N. Akhir: 40% Rata-rata Tugas (T1–T3) + 30% UTS + 30% UAS'],
                    signer: gradingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    `nilai_${selectedClassName}.xlsx`,
                    'Daftar Nilai',
                    ['NIS', 'Nama', 'T1', 'T2', 'T3', 'UTS', 'UAS', 'N. Akhir', 'Predikat', 'Status', 'Deskripsi Rapor'],
                    exportRows,
                    {
                      title: `Daftar Nilai & Deskripsi Rapor — Kelas ${selectedClassName}`,
                      subtitle: `Guru: ${user.name} · ${user.subject_name}`,
                    }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    `nilai_rapor_${selectedClassName}.docx`,
                    `Laporan Nilai & Deskripsi Rapor — Kelas ${selectedClassName}`,
                    `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    ['NIS', 'Nama Siswa', 'N. Akhir', 'Predikat', 'Status', 'Deskripsi Capaian Rapor'],
                    grades.map((g) => [g.nis, g.student_name, g.final_score, g.predicate, g.status, g.report_description]),
                    undefined,
                    gradingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    `nilai_${selectedClassName}.pdf`,
                    `Rekap Nilai ${user.subject_name} — ${selectedClassName}`,
                    `Guru: ${user.name}`,
                    ['NIS', 'Nama', 'T1', 'T2', 'T3', 'UTS', 'UAS', 'N. Akhir', 'Pred', 'Status'],
                    grades.map((g) => [g.nis, g.student_name, g.f1, g.f2, g.f3, g.slm, g.sas, g.final_score, g.predicate, g.status]),
                    { orientation: 'landscape', signer: gradingSigner }
                  )
                }
              />
            )}
            {subTab === 'nilai' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveGrades()}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Nilai'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {subTab === 'nilai' ? (
        loading ? (
          <div className="h-56 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-left text-xs text-slate-500">
                    <th className="py-3 px-3">Siswa</th>
                    <th className="py-3 px-2 text-center w-16">T1</th>
                    <th className="py-3 px-2 text-center w-16">T2</th>
                    <th className="py-3 px-2 text-center w-16">T3</th>
                    <th className="py-3 px-2 text-center w-16">UTS</th>
                    <th className="py-3 px-2 text-center w-16">UAS</th>
                    <th className="py-3 px-2 text-center w-16">KKM</th>
                    <th className="py-3 px-2 text-right">N. Akhir</th>
                    <th className="py-3 px-2 text-center">Pred</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 min-w-[240px]">Deskripsi Rapor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {grades.map((g) => (
                    <tr key={g.student_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{g.student_name}</div>
                        <div className="text-[11px] font-mono text-slate-400">NIS {g.nis}</div>
                      </td>
                      {(['f1', 'f2', 'f3', 'slm', 'sas', 'kktp'] as const).map((field) => (
                        <td key={field} className="py-2 px-1">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={g[field]}
                            onChange={(e) => updateScoreField(g.student_id, field, Number(e.target.value))}
                            className="w-14 min-h-[34px] px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono tabular-nums text-xs"
                          />
                        </td>
                      ))}
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {g.final_score}
                      </td>
                      <td className="py-2 px-2 text-center font-mono font-semibold">{g.predicate}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            g.status === 'Pengayaan'
                              ? 'text-sky-600 dark:text-sky-400'
                              : g.status === 'Tuntas'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {g.status}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={g.report_description}
                          onChange={(e) => updateScoreField(g.student_id, 'report_description', e.target.value)}
                          placeholder="Deskripsi otomatis saat disimpan"
                          className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : subTab === 'input_csv' ? (
        <CsvGradeImportPanel
          classes={classes}
          selectedClassId={selectedClassId}
          onSelectClass={setSelectedClassId}
          grades={grades}
          loading={loading}
          onImported={async (savedCount, targetLabel) => {
            await loadScores(selectedClassId);
            setFeedback(
              `${savedCount} nilai siswa (${targetLabel}) berhasil disimpan dan dihitung otomatis.`
            );
          }}
          onGoToGrades={() => setSubTab('nilai')}
        />
      ) : subTab === 'analisis' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Rata-rata Kelas', val: analysisStats.avg },
              { label: 'Nilai Tertinggi', val: analysisStats.max },
              { label: 'Nilai Terendah', val: analysisStats.min },
              { label: 'Ketuntasan Klasikal', val: `${analysisStats.passRate}%` },
            ].map((s) => (
              <div
                key={s.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4"
              >
                <p className="text-xs text-slate-500">{s.label}</p>
                <p className="font-mono text-2xl font-bold tabular-nums mt-1">{s.val}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Remedial */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-4 h-4" />
                <h3 className="font-display font-semibold text-base">
                  Program Remedial ({analysisStats.remedial.length} Siswa)
                </h3>
              </div>
              {analysisStats.remedial.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Seluruh siswa di kelas ini telah melampaui KKM.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analysisStats.remedial.map((r) => (
                    <div key={r.student_id} className="py-3 space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold">{r.student_name}</span>
                        <span className="font-mono text-rose-600 font-semibold">
                          Nilai {r.final_score} (KKM {r.kktp})
                        </span>
                      </div>
                      <input
                        type="text"
                        value={r.remedial_note}
                        onChange={(e) => updateScoreField(r.student_id, 'remedial_note', e.target.value)}
                        placeholder="Catatan tindak lanjut remedial..."
                        className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => void handleSaveGrades()}
                    className="mt-3 min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
                  >
                    Simpan Catatan Remedial
                  </button>
                </div>
              )}
            </div>

            {/* Pengayaan */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400">
                <Award className="w-4 h-4" />
                <h3 className="font-display font-semibold text-base">
                  Program Pengayaan ({analysisStats.pengayaan.length} Siswa)
                </h3>
              </div>
              {analysisStats.pengayaan.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Belum ada siswa pada rentang pengayaan (&ge; 88).</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analysisStats.pengayaan.map((r) => (
                    <div key={r.student_id} className="py-3 flex items-center justify-between gap-2 text-sm">
                      <div>
                        <p className="font-semibold">{r.student_name}</p>
                        <p className="text-xs text-slate-500">
                          {r.remedial_note || 'Direkomendasikan tugas pendalaman / tutor sebaya'}
                        </p>
                      </div>
                      <span className="font-mono text-sky-600 font-semibold shrink-0">
                        {r.final_score} ({r.predicate})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : subTab === 'banksoal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/grading/questions', {
                method: 'POST',
                body: JSON.stringify({
                  class_level: qClassLevel,
                  question_type: qType,
                  difficulty: qDiff,
                  tp_code: qTp,
                  question_text: qText,
                  options: qType === 'PG' ? qOpts.split('\n').filter(Boolean) : [],
                  answer_key: qKey,
                }),
              });
              setQText('');
              setQOpts('');
              setQKey('');
              await loadMeta();
            }}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Butir Soal</h3>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={qClassLevel}
                onChange={(e) => setQClassLevel(e.target.value)}
                placeholder="Kelas X"
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <select
                value={qType}
                onChange={(e) => setQType(e.target.value as 'PG' | 'Uraian')}
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="PG">Pilihan Ganda</option>
                <option value="Uraian">Uraian</option>
              </select>
              <select
                value={qDiff}
                onChange={(e) => setQDiff(e.target.value as 'Mudah' | 'Sedang' | 'Sulit')}
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="Mudah">Mudah</option>
                <option value="Sedang">Sedang</option>
                <option value="Sulit">Sulit</option>
              </select>
            </div>
            <input
              type="text"
              value={qTp}
              onChange={(e) => setQTp(e.target.value)}
              placeholder="Kode TP (mis. TP-10.1)"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
            />
            <textarea
              rows={3}
              required
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              placeholder="Tuliskan pertanyaan soal..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            {qType === 'PG' && (
              <textarea
                rows={3}
                value={qOpts}
                onChange={(e) => setQOpts(e.target.value)}
                placeholder="Pilihan jawaban (1 opsi per baris, mis. A. ...)"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            )}
            <input
              type="text"
              value={qKey}
              onChange={(e) => setQKey(e.target.value)}
              placeholder="Kunci jawaban / pedoman penskoran"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan ke Bank Soal
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  placeholder="Cari soal atau kode TP..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Bank Soal — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['No', 'Kelas', 'Tipe', 'Kesulitan', 'Kode TP', 'Pertanyaan', 'Kunci'],
                    rows: filteredQuestions.map((q, idx) => [
                      idx + 1,
                      q.class_level,
                      q.question_type,
                      q.difficulty,
                      q.tp_code || '-',
                      q.question_text,
                      q.answer_key,
                    ]),
                    signer: gradingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'bank_soal.xlsx',
                    'Bank Soal',
                    ['No', 'Kelas', 'Tipe', 'Kesulitan', 'Kode TP', 'Pertanyaan', 'Opsi', 'Kunci'],
                    filteredQuestions.map((q, idx) => [
                      idx + 1,
                      q.class_level,
                      q.question_type,
                      q.difficulty,
                      q.tp_code || '-',
                      q.question_text,
                      q.options_json || '-',
                      q.answer_key,
                    ]),
                    { title: `Bank Soal — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'bank_soal.docx',
                    `Bank Soal — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Kelas', 'Tipe', 'Kesulitan', 'Pertanyaan', 'Kunci'],
                    filteredQuestions.map((q) => [q.class_level, q.question_type, q.difficulty, q.question_text, q.answer_key]),
                    undefined,
                    gradingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'bank_soal.pdf',
                    `Bank Soal — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['No', 'Kelas', 'Tipe', 'Kesulitan', 'Pertanyaan', 'Kunci'],
                    filteredQuestions.map((q, idx) => [
                      idx + 1,
                      q.class_level,
                      q.question_type,
                      q.difficulty,
                      q.question_text,
                      q.answer_key,
                    ]),
                    { signer: gradingSigner }
                  )
                }
              />
            </div>

            {filteredQuestions.map((q, idx) => {
              let opts: string[] = [];
              try {
                opts = JSON.parse(q.options_json || '[]');
              } catch {
                opts = [];
              }
              return (
                <div
                  key={q.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs text-slate-500">
                      <span className="font-mono font-semibold">No. {idx + 1}</span> · {q.class_level} · {q.question_type} ·{' '}
                      {q.difficulty} {q.tp_code ? `· ${q.tp_code}` : ''}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/grading/questions/${q.id}`, { method: 'DELETE' });
                        await loadMeta();
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{q.question_text}</p>
                  {opts.length > 0 && (
                    <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5 pl-2">
                      {opts.map((o, i) => (
                        <li key={i}>{o}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                    Kunci: {q.answer_key}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : subTab === 'kisikisi' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/grading/blueprints', {
                method: 'POST',
                body: JSON.stringify({
                  exam_name: bpExam,
                  class_level: bpClass,
                  tp_code: bpTp,
                  indicator: bpInd,
                  cognitive_level: bpCog,
                  question_type: 'PG',
                  question_numbers: bpNum,
                }),
              });
              setBpInd('');
              await loadMeta();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Kisi-Kisi</h3>
            <input
              type="text"
              required
              value={bpExam}
              onChange={(e) => setBpExam(e.target.value)}
              placeholder="Nama Ujian"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={bpClass}
                onChange={(e) => setBpClass(e.target.value)}
                placeholder="Kelas X"
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                value={bpTp}
                onChange={(e) => setBpTp(e.target.value)}
                placeholder="Kode TP"
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <textarea
              rows={3}
              required
              value={bpInd}
              onChange={(e) => setBpInd(e.target.value)}
              placeholder="Indikator pencapaian soal..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={bpCog}
                onChange={(e) => setBpCog(e.target.value)}
                placeholder="Level Kognitif"
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                value={bpNum}
                onChange={(e) => setBpNum(e.target.value)}
                placeholder="No. Soal"
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
            >
              Simpan Kisi-Kisi
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h3 className="font-display font-semibold text-base">Tabel Kisi-Kisi Penilaian</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Kisi-Kisi Soal — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Ujian', 'Kelas', 'TP', 'Indikator', 'Level', 'No. Soal'],
                    rows: blueprints.map((b) => [b.exam_name, b.class_level, b.tp_code, b.indicator, b.cognitive_level, b.question_numbers]),
                    signer: gradingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'kisi_kisi.xlsx',
                    'Kisi-Kisi',
                    ['Ujian', 'Kelas', 'TP', 'Indikator', 'Level Kognitif', 'No. Soal'],
                    blueprints.map((b) => [b.exam_name, b.class_level, b.tp_code, b.indicator, b.cognitive_level, b.question_numbers]),
                    { title: `Kisi-Kisi Soal — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'kisi_kisi.docx',
                    `Kisi-Kisi Soal — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Ujian', 'Kelas', 'TP', 'Indikator', 'Level', 'No. Soal'],
                    blueprints.map((b) => [b.exam_name, b.class_level, b.tp_code, b.indicator, b.cognitive_level, b.question_numbers]),
                    undefined,
                    gradingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'kisi_kisi.pdf',
                    `Kisi-Kisi Soal — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Ujian', 'Kelas', 'TP', 'Indikator', 'Level', 'No. Soal'],
                    blueprints.map((b) => [b.exam_name, b.class_level, b.tp_code, b.indicator, b.cognitive_level, b.question_numbers]),
                    { signer: gradingSigner }
                  )
                }
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {blueprints.map((b) => (
                <div key={b.id} className="py-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 font-mono">
                      {b.exam_name} · {b.class_level} · {b.tp_code} · {b.cognitive_level} · Soal {b.question_numbers}
                    </p>
                    <p className="text-sm font-medium mt-1">{b.indicator}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/grading/blueprints/${b.id}`, { method: 'DELETE' });
                      await loadMeta();
                    }}
                    className="p-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'rubrik' ? (
        /* Rubrik */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/grading/rubrics', {
                method: 'POST',
                body: JSON.stringify({
                  title: rbTitle,
                  class_level: rbClass,
                  max_score: 100,
                  criteria: [
                    { aspek: rbAspek1, bobot: rbBobot1, deskripsi: 'Kesesuaian dengan target kompetensi' },
                    { aspek: rbAspek2, bobot: rbBobot2, deskripsi: 'Kerapian, kelengkapan, dan ketepatan waktu' },
                  ],
                }),
              });
              setRbTitle('');
              await loadMeta();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Buat Rubrik Penilaian</h3>
            <input
              type="text"
              required
              value={rbTitle}
              onChange={(e) => setRbTitle(e.target.value)}
              placeholder="Judul Rubrik (mis. Presentasi Proyek)"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <input
              type="text"
              value={rbClass}
              onChange={(e) => setRbClass(e.target.value)}
              placeholder="Kelas X"
              className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={rbAspek1}
                onChange={(e) => setRbAspek1(e.target.value)}
                className="col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="number"
                value={rbBobot1}
                onChange={(e) => setRbBobot1(Number(e.target.value))}
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={rbAspek2}
                onChange={(e) => setRbAspek2(e.target.value)}
                className="col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="number"
                value={rbBobot2}
                onChange={(e) => setRbBobot2(Number(e.target.value))}
                className="min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Rubrik</span>
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display font-semibold text-base">Daftar Rubrik Penilaian</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Rubrik Penilaian — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Judul Rubrik', 'Kelas', 'Skor Maks', 'Aspek Penilaian', 'Bobot', 'Deskripsi'],
                    rows: rubricExportRows,
                    signer: gradingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'rubrik_penilaian.xlsx',
                    'Rubrik Penilaian',
                    ['Judul Rubrik', 'Kelas', 'Skor Maks', 'Aspek Penilaian', 'Bobot', 'Deskripsi'],
                    rubricExportRows,
                    { title: `Rubrik Penilaian — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'rubrik_penilaian.docx',
                    `Rubrik Penilaian — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Judul Rubrik', 'Kelas', 'Skor Maks', 'Aspek Penilaian', 'Bobot', 'Deskripsi'],
                    rubricExportRows,
                    undefined,
                    gradingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'rubrik_penilaian.pdf',
                    `Rubrik Penilaian — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Judul Rubrik', 'Kelas', 'Skor Maks', 'Aspek Penilaian', 'Bobot', 'Deskripsi'],
                    rubricExportRows,
                    { signer: gradingSigner }
                  )
                }
              />
            </div>
            {rubrics.map((r) => {
              let criteria: Array<{ aspek: string; bobot: number; deskripsi: string }> = [];
              try {
                criteria = JSON.parse(r.criteria_json || '[]');
              } catch {
                criteria = [];
              }
              return (
                <div
                  key={r.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-xs text-slate-500">
                        {r.class_level} · Skor Maksimal {r.max_score}
                      </p>
                      <h4 className="font-display font-semibold text-base mt-0.5">{r.title}</h4>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/grading/rubrics/${r.id}`, { method: 'DELETE' });
                        await loadMeta();
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {criteria.map((c, idx) => (
                      <div key={idx} className="py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">{c.aspek}</span>
                          <span className="text-slate-500 ml-2">{c.deskripsi}</span>
                        </div>
                        <span className="font-mono font-semibold text-[var(--accent)]">{c.bobot}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Setting KKM & Reset Nilai */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveKkm}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base">Pengaturan KKM (Kriteria Ketuntasan Minimal)</h3>
                <p className="text-xs text-slate-500">
                  Nilai KKM otomatis menghitung ulang status Tuntas/Remedial, predikat, dan deskripsi rapor.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Pilih Kelas Target
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(Number(e.target.value))}
                  disabled={kkmScope === 'all'}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-50"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Nilai KKM (1 – 100)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  required
                  value={kkmValue}
                  onChange={(e) => setKkmValue(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-semibold"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Cakupan Penerapan KKM</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-start gap-2.5 ${
                    kkmScope === 'class'
                      ? 'border-[var(--accent)] bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="kkmScope"
                    checked={kkmScope === 'class'}
                    onChange={() => setKkmScope('class')}
                    className="mt-1"
                  />
                  <div>
                    <span className="text-sm font-semibold block">Hanya Kelas {selectedClassName}</span>
                    <span className="text-xs text-slate-500">Terapkan KKM khusus pada kelas terpilih.</span>
                  </div>
                </label>
                <label
                  className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-start gap-2.5 ${
                    kkmScope === 'all'
                      ? 'border-[var(--accent)] bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="kkmScope"
                    checked={kkmScope === 'all'}
                    onChange={() => setKkmScope('all')}
                    className="mt-1"
                  />
                  <div>
                    <span className="text-sm font-semibold block">Semua Kelas ({classes.length} Kelas)</span>
                    <span className="text-xs text-slate-500">Samakan KKM untuk seluruh kelas yang diampu.</span>
                  </div>
                </label>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-100">Aturan Penilaian & Ketuntasan:</p>
              <p>• Rumus N. Akhir = 40% Rata-rata (T1, T2, T3) + 30% UTS + 30% UAS</p>
              <p>• Status Remedial apabila N. Akhir &lt; {kkmValue}, Tuntas apabila N. Akhir ≥ {kkmValue}, Pengayaan apabila N. Akhir ≥ 88</p>
            </div>

            <button
              type="submit"
              disabled={kkmSaving}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{kkmSaving ? 'Menyimpan KKM...' : 'Simpan & Terapkan KKM'}</span>
            </button>
          </form>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-6 space-y-4 h-fit">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Eraser className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base">Kosongkan Semua Nilai</h3>
                <p className="text-xs text-slate-500">Reset skor T1, T2, T3, UTS, UAS, dan N. Akhir siswa.</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Gunakan menu ini bila ingin membersihkan seluruh isian nilai semester sebelumnya atau mengulang pengisian nilai dari nol. Pengaturan KKM tetap tersimpan.
            </p>

            <button
              type="button"
              onClick={() => {
                setClearScope('all');
                setShowClearModal(true);
              }}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Eraser className="w-4 h-4" />
              <span>Kosongkan Semua Nilai</span>
            </button>
          </div>
        </div>
      )}

      {showClearModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                  Konfirmasi Kosongkan Nilai
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Nilai T1, T2, T3, UTS, UAS, N. Akhir, dan deskripsi rapor siswa akan dikosongkan. Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label
                className={`p-3 rounded-xl border cursor-pointer flex items-center gap-2.5 text-sm ${
                  clearScope === 'class'
                    ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/30'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="clearScope"
                  checked={clearScope === 'class'}
                  onChange={() => setClearScope('class')}
                />
                <span>Kosongkan Kelas <strong>{selectedClassName}</strong> saja</span>
              </label>
              <label
                className={`p-3 rounded-xl border cursor-pointer flex items-center gap-2.5 text-sm ${
                  clearScope === 'all'
                    ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/30'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="clearScope"
                  checked={clearScope === 'all'}
                  onChange={() => setClearScope('all')}
                />
                <span>Kosongkan <strong>Semua Kelas ({classes.length} Kelas)</strong></span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={clearing}
                onClick={() => setShowClearModal(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleClearScores()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {clearing ? 'Mengosongkan...' : 'Ya, Kosongkan Nilai'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
