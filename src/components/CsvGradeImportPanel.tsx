import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ClassItem, GradeRow } from '../types.ts';

interface CsvGradeImportPanelProps {
  classes: ClassItem[];
  selectedClassId: number;
  onSelectClass: (classId: number) => void;
  grades: GradeRow[];
  loading: boolean;
  onImported: (savedCount: number, targetLabel: string) => Promise<void>;
  onGoToGrades: () => void;
}

type CsvImportTarget = 'all' | 'f1' | 'f2' | 'f3' | 'slm' | 'sas';
type ScorePartKey = 'f1' | 'f2' | 'f3' | 'slm' | 'sas';

type CanonicalCol =
  | 'nis'
  | 'name'
  | 'f1'
  | 'f2'
  | 'f3'
  | 'slm'
  | 'sas'
  | 'kktp'
  | 'report_description'
  | 'generic_score';

interface TargetOption {
  id: CsvImportTarget;
  label: string;
  shortLabel: string;
  subtitle: string;
}

const TARGET_OPTIONS: TargetOption[] = [
  { id: 'all', label: 'Semua Nilai (Lengkap)', shortLabel: 'Semua Bagian', subtitle: 'T1, T2, T3, UTS, UAS & KKM' },
  { id: 'f1', label: 'CSV T1', shortLabel: 'CSV T1', subtitle: 'Khusus Tugas 1' },
  { id: 'f2', label: 'CSV T2', shortLabel: 'CSV T2', subtitle: 'Khusus Tugas 2' },
  { id: 'f3', label: 'CSV T3', shortLabel: 'CSV T3', subtitle: 'Khusus Tugas 3' },
  { id: 'slm', label: 'CSV UTS', shortLabel: 'CSV UTS', subtitle: 'Khusus Ujian Tengah Semester' },
  { id: 'sas', label: 'CSV UAS', shortLabel: 'CSV UAS', subtitle: 'Khusus Ujian Akhir Semester' },
];

const PART_COL_LABEL: Record<ScorePartKey, string> = {
  f1: 'T1',
  f2: 'T2',
  f3: 'T3',
  slm: 'UTS',
  sas: 'UAS',
};

interface ParsedPreviewRow {
  lineNumber: number;
  student: GradeRow;
  f1: number;
  f2: number;
  f3: number;
  slm: number;
  sas: number;
  kktp: number;
  report_description: string;
  final_score: number;
  predicate: string;
  status: GradeRow['status'];
  changed: boolean;
}

interface UnmatchedCsvRow {
  lineNumber: number;
  nis: string;
  name: string;
  reason: string;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function mapHeaderColumn(raw: string): CanonicalCol | null {
  const key = normalizeHeaderKey(raw);
  if (!key) return null;
  if (['nis', 'nisn', 'noinduk', 'nomorinduk'].includes(key)) return 'nis';
  if (['nama', 'namasiswa', 'siswa', 'studentname', 'namalengkap'].includes(key)) return 'name';
  if (['t1', 'f1', 'tugas1', 'formatif1'].includes(key)) return 'f1';
  if (['t2', 'f2', 'tugas2', 'formatif2'].includes(key)) return 'f2';
  if (['t3', 'f3', 'tugas3', 'formatif3'].includes(key)) return 'f3';
  if (['uts', 'uh', 'slm', 'mid', 'tengahsemester', 'sumatiflingkupmateri'].includes(key)) return 'slm';
  if (['uas', 'sas', 'pas', 'akhirsemester', 'sumatifakhirsemester'].includes(key)) return 'sas';
  if (['kkm', 'kktp'].includes(key)) return 'kktp';
  if (['deskripsirapor', 'deskripsi', 'reportdescription', 'catatanrapor'].includes(key)) {
    return 'report_description';
  }
  if (['nilai', 'skor', 'score', 'angka', 'hasil', 'poin', 'point'].includes(key)) {
    return 'generic_score';
  }
  return null;
}

function detectDelimiter(headerLine: string): string {
  const counts = [
    { delim: ';', count: (headerLine.match(/;/g) || []).length },
    { delim: '\t', count: (headerLine.match(/\t/g) || []).length },
    { delim: ',', count: (headerLine.match(/,/g) || []).length },
  ];
  counts.sort((a, b) => b.count - a.count);
  return counts[0].count > 0 ? counts[0].delim : ',';
}

function parseDelimitedText(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const firstLine = cleaned.split(/\r?\n/)[0] || '';
  const delim = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function parseScoreCell(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-') return null;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed * 10) / 10));
}

function computePreview(
  f1: number,
  f2: number,
  f3: number,
  slm: number,
  sas: number,
  kktp: number
) {
  const avgF = (f1 + f2 + f3) / 3;
  const final_score = Math.round((avgF * 0.4 + slm * 0.3 + sas * 0.3) * 10) / 10;
  let predicate = 'D';
  if (final_score >= 90) predicate = 'A';
  else if (final_score >= 80) predicate = 'B';
  else if (final_score >= kktp) predicate = 'C';
  const status: GradeRow['status'] =
    final_score < kktp ? 'Remedial' : final_score >= 88 ? 'Pengayaan' : 'Tuntas';
  return { final_score, predicate, status };
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",;\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const CsvGradeImportPanel: React.FC<CsvGradeImportPanelProps> = ({
  classes,
  selectedClassId,
  onSelectClass,
  grades,
  loading,
  onImported,
  onGoToGrades,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importTarget, setImportTarget] = useState<CsvImportTarget>('all');
  const [rawCsvText, setRawCsvText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [keepExistingOnEmpty, setKeepExistingOnEmpty] = useState(true);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastSavedInfo, setLastSavedInfo] = useState<{ count: number; label: string } | null>(null);

  const selectedClassName = classes.find((c) => c.id === selectedClassId)?.name || 'Kelas';
  const selectedTargetOption = TARGET_OPTIONS.find((t) => t.id === importTarget) || TARGET_OPTIONS[0];
  const isSinglePart = importTarget !== 'all';

  const parsedResult = useMemo(() => {
    if (!rawCsvText.trim()) {
      return {
        detectedCols: [] as CanonicalCol[],
        matchedRows: [] as ParsedPreviewRow[],
        unmatchedRows: [] as UnmatchedCsvRow[],
        headerError: null as string | null,
      };
    }

    const matrix = parseDelimitedText(rawCsvText);
    if (matrix.length < 2) {
      return {
        detectedCols: [] as CanonicalCol[],
        matchedRows: [] as ParsedPreviewRow[],
        unmatchedRows: [] as UnmatchedCsvRow[],
        headerError: 'File CSV minimal harus memiliki 1 baris header dan 1 baris data siswa.',
      };
    }

    const headerRow = matrix[0];
    const colIndexMap = new Map<CanonicalCol, number>();
    headerRow.forEach((col, idx) => {
      const mapped = mapHeaderColumn(col);
      if (mapped && !colIndexMap.has(mapped)) {
        colIndexMap.set(mapped, idx);
      }
    });

    const detectedCols = Array.from(colIndexMap.keys());
    const hasIdentifier = colIndexMap.has('nis') || colIndexMap.has('name');

    if (isSinglePart) {
      const targetPart = importTarget as ScorePartKey;
      const hasTargetCol = colIndexMap.has(targetPart) || colIndexMap.has('generic_score');
      if (!hasIdentifier || !hasTargetCol) {
        const partLabel = PART_COL_LABEL[targetPart];
        return {
          detectedCols,
          matchedRows: [] as ParsedPreviewRow[],
          unmatchedRows: [] as UnmatchedCsvRow[],
          headerError: `Header CSV untuk ${selectedTargetOption.label} harus memuat kolom NIS atau Nama Siswa serta kolom ${partLabel} (atau Nilai / Skor).`,
        };
      }
    } else {
      const hasAnyScoreCol =
        colIndexMap.has('f1') ||
        colIndexMap.has('f2') ||
        colIndexMap.has('f3') ||
        colIndexMap.has('slm') ||
        colIndexMap.has('sas') ||
        colIndexMap.has('kktp');
      if (!hasIdentifier || !hasAnyScoreCol) {
        return {
          detectedCols,
          matchedRows: [] as ParsedPreviewRow[],
          unmatchedRows: [] as UnmatchedCsvRow[],
          headerError:
            'Header CSV tidak dikenali. Pastikan minimal memuat kolom NIS atau Nama Siswa serta kolom nilai (T1, T2, T3, UTS, UAS).',
        };
      }
    }

    const byNis = new Map<string, GradeRow>();
    const byName = new Map<string, GradeRow>();
    for (const g of grades) {
      const nisKey = String(g.nis || '').trim().toLowerCase();
      if (nisKey) byNis.set(nisKey, g);
      const nameKey = g.student_name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (nameKey) byName.set(nameKey, g);
    }

    const matchedByStudent = new Map<number, ParsedPreviewRow>();
    const unmatchedRows: UnmatchedCsvRow[] = [];

    for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
      const cells = matrix[rIdx];
      const getCell = (col: CanonicalCol) => {
        const idx = colIndexMap.get(col);
        return idx !== undefined ? cells[idx] : undefined;
      };

      const nisRaw = (getCell('nis') || '').trim();
      const nameRaw = (getCell('name') || '').trim();

      let student: GradeRow | undefined;
      if (nisRaw) {
        student = byNis.get(nisRaw.toLowerCase());
      }
      if (!student && nameRaw) {
        student = byName.get(nameRaw.toLowerCase().replace(/\s+/g, ' '));
      }

      if (!student) {
        unmatchedRows.push({
          lineNumber: rIdx + 1,
          nis: nisRaw || '-',
          name: nameRaw || '-',
          reason: `Siswa tidak ditemukan di kelas ${selectedClassName}`,
        });
        continue;
      }

      let f1 = Number(student.f1);
      let f2 = Number(student.f2);
      let f3 = Number(student.f3);
      let slm = Number(student.slm);
      let sas = Number(student.sas);
      let kktp = Number(student.kktp) || 75;
      let report_description = student.report_description || '';

      if (isSinglePart) {
        const targetPart = importTarget as ScorePartKey;
        const rawScoreCell = colIndexMap.has(targetPart)
          ? getCell(targetPart)
          : getCell('generic_score');
        const parsed = parseScoreCell(rawScoreCell);
        const currentVal = Number(student[targetPart]);
        const nextVal = parsed !== null ? parsed : keepExistingOnEmpty ? currentVal : 0;

        if (targetPart === 'f1') f1 = nextVal;
        else if (targetPart === 'f2') f2 = nextVal;
        else if (targetPart === 'f3') f3 = nextVal;
        else if (targetPart === 'slm') slm = nextVal;
        else if (targetPart === 'sas') sas = nextVal;
      } else {
        const resolveNum = (col: ScorePartKey, current: number) => {
          if (!colIndexMap.has(col)) return keepExistingOnEmpty ? current : 0;
          const parsed = parseScoreCell(getCell(col));
          if (parsed === null) return keepExistingOnEmpty ? current : 0;
          return parsed;
        };

        f1 = resolveNum('f1', f1);
        f2 = resolveNum('f2', f2);
        f3 = resolveNum('f3', f3);
        slm = resolveNum('slm', slm);
        sas = resolveNum('sas', sas);
        const kkmParsed = colIndexMap.has('kktp') ? parseScoreCell(getCell('kktp')) : null;
        if (kkmParsed !== null) kktp = Math.max(1, kkmParsed);

        const rawDesc = colIndexMap.has('report_description')
          ? (getCell('report_description') || '').trim()
          : '';
        if (rawDesc) report_description = rawDesc;
      }

      const calc = computePreview(f1, f2, f3, slm, sas, kktp);
      const changed =
        f1 !== Number(student.f1) ||
        f2 !== Number(student.f2) ||
        f3 !== Number(student.f3) ||
        slm !== Number(student.slm) ||
        sas !== Number(student.sas) ||
        kktp !== Number(student.kktp) ||
        report_description !== (student.report_description || '');

      matchedByStudent.set(student.student_id, {
        lineNumber: rIdx + 1,
        student,
        f1,
        f2,
        f3,
        slm,
        sas,
        kktp,
        report_description,
        final_score: calc.final_score,
        predicate: calc.predicate,
        status: calc.status,
        changed,
      });
    }

    return {
      detectedCols,
      matchedRows: Array.from(matchedByStudent.values()),
      unmatchedRows,
      headerError: null as string | null,
    };
  }, [rawCsvText, grades, keepExistingOnEmpty, selectedClassName, importTarget, isSinglePart, selectedTargetOption.label]);

  const handleDownloadTemplate = () => {
    let header: string[];
    let rows: Array<Array<string | number>>;
    let slug: string;

    if (isSinglePart) {
      const partKey = importTarget as ScorePartKey;
      const colLabel = PART_COL_LABEL[partKey];
      header = ['NIS', 'Nama Siswa', colLabel];
      rows = grades.map((g) => [g.nis, g.student_name, g[partKey]]);
      slug = colLabel;
    } else {
      header = ['NIS', 'Nama Siswa', 'T1', 'T2', 'T3', 'UTS', 'UAS', 'KKM', 'Deskripsi Rapor'];
      rows = grades.map((g) => [
        g.nis,
        g.student_name,
        g.f1,
        g.f2,
        g.f3,
        g.slm,
        g.sas,
        g.kktp,
        g.report_description || '',
      ]);
      slug = 'lengkap';
    }

    const lines = [header.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))];
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `template_nilai_${slug}_${selectedClassName.replace(/\s+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    setLastSavedInfo(null);
    try {
      const content = await file.text();
      setFileName(file.name);
      setRawCsvText(content);
    } catch {
      setLocalError('Gagal membaca file CSV. Pastikan file berformat teks/CSV UTF-8.');
    }
    e.target.value = '';
  };

  const handleApplyImport = async () => {
    if (parsedResult.matchedRows.length === 0) return;
    setSaving(true);
    setLocalError(null);
    setLastSavedInfo(null);
    try {
      await apiFetch('/grading/scores/save', {
        method: 'POST',
        body: JSON.stringify({
          class_id: selectedClassId,
          items: parsedResult.matchedRows.map((row) => ({
            student_id: row.student.student_id,
            f1: row.f1,
            f2: row.f2,
            f3: row.f3,
            slm: row.slm,
            sas: row.sas,
            kktp: row.kktp,
            report_description: row.report_description,
            remedial_note: row.student.remedial_note,
          })),
        }),
      });
      const count = parsedResult.matchedRows.length;
      setLastSavedInfo({ count, label: selectedTargetOption.shortLabel });
      await onImported(count, selectedTargetOption.shortLabel);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal menyimpan nilai dari CSV.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setRawCsvText('');
    setFileName(null);
    setLocalError(null);
    setLastSavedInfo(null);
  };

  const colLabels: Record<CanonicalCol, string> = {
    nis: 'NIS',
    name: 'Nama Siswa',
    f1: 'T1',
    f2: 'T2',
    f3: 'T3',
    slm: 'UTS',
    sas: 'UAS',
    kktp: 'KKM',
    report_description: 'Deskripsi',
    generic_score: isSinglePart ? `${PART_COL_LABEL[importTarget as ScorePartKey]} (Nilai)` : 'Nilai',
  };

  const singlePartLabel = isSinglePart ? PART_COL_LABEL[importTarget as ScorePartKey] : null;
  const exampleText = isSinglePart
    ? `Contoh isi ${selectedTargetOption.label}:\nNIS,Nama Siswa,${singlePartLabel}\n1001,Ahmad Fauzi,86`
    : `Contoh isi CSV Lengkap:\nNIS,Nama Siswa,T1,T2,T3,UTS,UAS\n1001,Ahmad Fauzi,85,88,90,84,86`;

  return (
    <div className="space-y-6">
      {/* Sub-Menu Pilih Bagian Nilai CSV (Semua / T1 / T2 / T3 / UTS / UAS) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
              Pilih Bagian Nilai yang Ingin Diimpor
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Impor seluruh kolom sekaligus atau per bagian nilai (misalnya hanya CSV T1, T2, T3, UTS, atau UAS) tanpa menimpa bagian lain.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {TARGET_OPTIONS.map((opt) => {
            const active = importTarget === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setImportTarget(opt.id);
                  setLastSavedInfo(null);
                  setLocalError(null);
                }}
                className={`text-left rounded-xl p-3 border transition-all duration-150 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:bg-white dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-bold truncate ${
                      active ? 'text-[var(--accent)]' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {opt.shortLabel}
                  </span>
                  {active && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                  {opt.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 1 & 2: Target Class, Download Template, Upload / Paste CSV */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                1. Template {selectedTargetOption.shortLabel}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Unduh format CSV {isSinglePart ? `khusus kolom ${singlePartLabel}` : 'lengkap semua kolom'} untuk kelas terpilih.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Kelas Tujuan Impor
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                onSelectClass(Number(e.target.value));
                setLastSavedInfo(null);
              }}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={loading || grades.length === 0}
            onClick={handleDownloadTemplate}
            className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-[var(--accent)]" />
            <span>
              Unduh Template {selectedTargetOption.shortLabel} ({selectedClassName} · {grades.length} Siswa)
            </span>
          </button>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Format Kolom ({selectedTargetOption.shortLabel}):
            </p>
            <p>
              • Identitas siswa: <span className="font-mono text-slate-800 dark:text-slate-200">NIS</span> atau{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">Nama Siswa</span>
            </p>
            {isSinglePart ? (
              <p>
                • Kolom nilai: <span className="font-mono text-slate-800 dark:text-slate-200">{singlePartLabel}</span>{' '}
                (atau <span className="font-mono text-slate-800 dark:text-slate-200">Nilai / Skor</span>). Bagian lain tetap aman tersimpan.
              </p>
            ) : (
              <p>
                • Kolom nilai: <span className="font-mono text-slate-800 dark:text-slate-200">T1, T2, T3, UTS, UAS, KKM</span>
              </p>
            )}
            <p>• Mendukung pemisah koma (,), titik koma (;) dari Excel Indonesia, atau tempel dari spreadsheet.</p>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                2. Unggah atau Tempel {selectedTargetOption.shortLabel}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {fileName
                  ? `File dimuat: ${fileName}`
                  : `Pilih berkas .csv atau tempel data ${isSinglePart ? `nilai ${singlePartLabel}` : 'nilai lengkap'} dari Excel / Google Sheets.`}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv,.txt"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih File CSV</span>
              </button>
              {rawCsvText && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <textarea
            rows={6}
            value={rawCsvText}
            onChange={(e) => {
              setRawCsvText(e.target.value);
              setLastSavedInfo(null);
            }}
            placeholder={exampleText}
            className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-mono text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={keepExistingOnEmpty}
              onChange={(e) => setKeepExistingOnEmpty(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>
              Pertahankan nilai lama apabila sel pada CSV dibiarkan kosong.
            </span>
          </label>
        </div>
      </div>

      {localError && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {localError}
        </div>
      )}

      {parsedResult.headerError && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{parsedResult.headerError}</span>
        </div>
      )}

      {lastSavedInfo && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-200 font-medium">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>
              {lastSavedInfo.count} data nilai ({lastSavedInfo.label}) siswa kelas {selectedClassName} berhasil disimpan ke database.
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToGrades}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <span>Lihat di Daftar Nilai</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Step 3: Preview & Save */}
      {rawCsvText.trim() && !parsedResult.headerError && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                3. Pratinjau Nilai {selectedTargetOption.shortLabel} Sebelum Disimpan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kolom terdeteksi:{' '}
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {parsedResult.detectedCols.map((c) => colLabels[c]).join(' · ')}
                </span>{' '}
                · Cocok:{' '}
                <span className="font-mono font-semibold text-emerald-600">
                  {parsedResult.matchedRows.length} siswa
                </span>
                {parsedResult.unmatchedRows.length > 0 && (
                  <>
                    {' '}
                    · Dilewati:{' '}
                    <span className="font-mono font-semibold text-amber-600">
                      {parsedResult.unmatchedRows.length} baris
                    </span>
                  </>
                )}
              </p>
            </div>

            <button
              type="button"
              disabled={saving || parsedResult.matchedRows.length === 0}
              onClick={() => void handleApplyImport()}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving
                  ? 'Menyimpan ke Database...'
                  : `Simpan ${parsedResult.matchedRows.length} Nilai (${selectedTargetOption.shortLabel})`}
              </span>
            </button>
          </div>

          {parsedResult.unmatchedRows.length > 0 && (
            <div className="px-4 sm:px-5 py-3 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              <p className="font-semibold">Baris CSV yang tidak cocok dan dilewati:</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {parsedResult.unmatchedRows.slice(0, 8).map((u) => (
                  <span key={`${u.lineNumber}-${u.nis}`} className="font-mono">
                    Baris {u.lineNumber}: NIS {u.nis} ({u.name})
                  </span>
                ))}
                {parsedResult.unmatchedRows.length > 8 && (
                  <span>+{parsedResult.unmatchedRows.length - 8} baris lainnya</span>
                )}
              </div>
            </div>
          )}

          {parsedResult.matchedRows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Tidak ada NIS atau nama siswa dari CSV yang cocok dengan daftar siswa di kelas {selectedClassName}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-left text-xs text-slate-500">
                    <th className="py-2.5 px-3">Siswa</th>
                    {isSinglePart && singlePartLabel ? (
                      <>
                        <th className="py-2.5 px-2 text-center">{singlePartLabel} Lama</th>
                        <th className="py-2.5 px-2 text-center text-[var(--accent)] font-bold">
                          {singlePartLabel} Baru (CSV)
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="py-2.5 px-2 text-center">T1</th>
                        <th className="py-2.5 px-2 text-center">T2</th>
                        <th className="py-2.5 px-2 text-center">T3</th>
                        <th className="py-2.5 px-2 text-center">UTS</th>
                        <th className="py-2.5 px-2 text-center">UAS</th>
                        <th className="py-2.5 px-2 text-center">KKM</th>
                      </>
                    )}
                    <th className="py-2.5 px-2 text-right">N. Akhir</th>
                    <th className="py-2.5 px-2 text-center">Pred</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {parsedResult.matchedRows.map((row) => {
                    const partKey = isSinglePart ? (importTarget as ScorePartKey) : null;
                    const oldPartVal = partKey ? Number(row.student[partKey]) : null;
                    const newPartVal = partKey ? row[partKey] : null;
                    return (
                      <tr
                        key={row.student.student_id}
                        className={row.changed ? 'bg-teal-50/30 dark:bg-teal-950/15' : ''}
                      >
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {row.student.student_name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">NIS {row.student.nis}</div>
                        </td>
                        {partKey ? (
                          <>
                            <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-400">
                              {oldPartVal}
                            </td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums font-bold text-[var(--accent)]">
                              {newPartVal}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.f1}</td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.f2}</td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.f3}</td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.slm}</td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.sas}</td>
                            <td className="py-2 px-2 text-center font-mono tabular-nums">{row.kktp}</td>
                          </>
                        )}
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {row.final_score}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-semibold">{row.predicate}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${
                              row.status === 'Pengayaan'
                                ? 'text-sky-600 dark:text-sky-400'
                                : row.status === 'Tuntas'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
