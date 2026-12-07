import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CalendarDays,
  CalendarRange,
  Download,
  Edit3,
  ListChecks,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile, uploadFileToServer } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, printDocument } from '../lib/exportUtils.ts';
import type {
  CalendarEvent,
  CurriculumDoc,
  CurriculumDocType,
  EffectiveWeek,
  User,
} from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';
import { SectionMenu } from './SectionMenu.tsx';

interface PlanningViewProps {
  user: User;
  initialSubTab?: string;
}

type PlanningSubTab = 'kalender' | 'minggu' | 'cptpatp' | 'protapromes' | 'modul' | 'kktp';

export const PlanningView: React.FC<PlanningViewProps> = ({ user, initialSubTab }) => {
  const [subTab, setSubTab] = useState<PlanningSubTab>(
    (initialSubTab as PlanningSubTab) || 'modul'
  );
  const [calendars, setCalendars] = useState<CalendarEvent[]>([]);
  const [weeks, setWeeks] = useState<EffectiveWeek[]>([]);
  const [docs, setDocs] = useState<CurriculumDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Semua' | 'Selesai' | 'Draf' | 'Perlu Revisi'>('Semua');

  // Calendar Form
  const [calTitle, setCalTitle] = useState('');
  const [calDate, setCalDate] = useState(new Date().toISOString().slice(0, 10));
  const [calEnd, setCalEnd] = useState('');
  const [calCat, setCalCat] = useState<CalendarEvent['category']>('Kegiatan Sekolah');
  const [calNotes, setCalNotes] = useState('');

  // Effective Week Form
  const [wkMonth, setWkMonth] = useState('');
  const [wkTotal, setWkTotal] = useState(4);
  const [wkNonEff, setWkNonEff] = useState(0);
  const [wkHours, setWkHours] = useState(4);
  const [wkNotes, setWkNotes] = useState('');

  // Curriculum Form + Auto-Save Draft
  const draftKey = `draft_curr_${user.id}`;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [docType, setDocType] = useState<CurriculumDocType>('MODUL_AJAR');
  const [classLevel, setClassLevel] = useState('Kelas X');
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<'Selesai' | 'Draf' | 'Perlu Revisi'>('Draf');
  const [dueDate, setDueDate] = useState('');
  const [summary, setSummary] = useState('');
  const [tujuan, setTujuan] = useState('');
  const [langkah, setLangkah] = useState('');
  const [asesmen, setAsesmen] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{ id: number; name: string } | null>(null);
  const [autoSaveText, setAutoSaveText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{
        calendars: CalendarEvent[];
        effectiveWeeks: EffectiveWeek[];
        curriculumDocs: CurriculumDoc[];
      }>('/planning/overview');
      setCalendars(res.calendars);
      setWeeks(res.effectiveWeeks);
      setDocs(res.curriculumDocs);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat perencanaan.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
    // Restore auto-saved draft if present
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      try {
        const d = JSON.parse(saved);
        if (d.title || d.summary || d.tujuan) {
          setTitle(d.title || '');
          setCode(d.code || '');
          setSummary(d.summary || '');
          setTujuan(d.tujuan || '');
          setLangkah(d.langkah || '');
          setAsesmen(d.asesmen || '');
          setAutoSaveText('Draf sebelumnya dipulihkan otomatis');
        }
      } catch {
        // ignore
      }
    }
  }, [user.id]);

  useRealtimeRefresh(['planning', 'all'], () => {
    void loadData(true);
  });

  // Auto-save form draft on typing
  useEffect(() => {
    if (!title && !summary && !tujuan && !langkah) return;
    const timer = setTimeout(() => {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ title, code, summary, tujuan, langkah, asesmen })
      );
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      setAutoSaveText(`Tersimpan otomatis pukul ${now}`);
    }, 600);
    return () => clearTimeout(timer);
  }, [title, code, summary, tujuan, langkah, asesmen, draftKey]);

  const tabTypesMap: Record<string, CurriculumDocType[]> = {
    cptpatp: ['CP', 'TP', 'ATP'],
    protapromes: ['PROTA', 'PROMES'],
    modul: ['MODUL_AJAR'],
    kktp: ['KKTP'],
  };

  const filteredDocs = useMemo(() => {
    const allowed = tabTypesMap[subTab] || [];
    return docs.filter((d) => {
      if (allowed.length > 0 && !allowed.includes(d.doc_type)) return false;
      if (statusFilter !== 'Semua' && d.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          d.title.toLowerCase().includes(q) ||
          d.code.toLowerCase().includes(q) ||
          d.class_level.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [docs, subTab, statusFilter, search]);

  const handleAddCalendar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/planning/calendars', {
        method: 'POST',
        body: JSON.stringify({
          title: calTitle,
          event_date: calDate,
          end_date: calEnd,
          category: calCat,
          notes: calNotes,
        }),
      });
      setCalTitle('');
      setCalEnd('');
      setCalNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah kegiatan kalender.');
    }
  };

  const handleAddWeek = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/planning/effective-weeks', {
        method: 'POST',
        body: JSON.stringify({
          month_name: wkMonth,
          total_weeks: wkTotal,
          non_effective_weeks: wkNonEff,
          hours_per_week: wkHours,
          notes: wkNotes,
        }),
      });
      setWkMonth('');
      setWkNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah analisis minggu efektif.');
    }
  };

  const resetCurrForm = () => {
    setEditingId(null);
    setTitle('');
    setCode('');
    setDueDate('');
    setSummary('');
    setTujuan('');
    setLangkah('');
    setAsesmen('');
    setUploadedFile(null);
    setAutoSaveText(null);
    localStorage.removeItem(draftKey);
  };

  const handleSaveCurriculum = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const activeType =
      subTab === 'cptpatp'
        ? docType === 'CP' || docType === 'TP' || docType === 'ATP'
          ? docType
          : 'TP'
        : subTab === 'protapromes'
        ? docType === 'PROTA' || docType === 'PROMES'
          ? docType
          : 'PROTA'
        : subTab === 'kktp'
        ? 'KKTP'
        : 'MODUL_AJAR';

    const content =
      activeType === 'MODUL_AJAR'
        ? { summary, tujuan, langkah, asesmen }
        : { summary };

    try {
      if (editingId) {
        await apiFetch(`/planning/curriculum/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            doc_type: activeType,
            class_level: classLevel,
            title,
            code,
            status,
            due_date: dueDate,
            file_id: uploadedFile?.id || null,
            content,
          }),
        });
      } else {
        await apiFetch('/planning/curriculum', {
          method: 'POST',
          body: JSON.stringify({
            doc_type: activeType,
            class_level: classLevel,
            title,
            code,
            status,
            due_date: dueDate,
            file_id: uploadedFile?.id || null,
            content,
          }),
        });
      }
      resetCurrForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perangkat ajar.');
    } finally {
      setSaving(false);
    }
  };

  const handleEditDoc = (d: CurriculumDoc) => {
    setEditingId(d.id);
    setDocType(d.doc_type);
    setClassLevel(d.class_level);
    setTitle(d.title);
    setCode(d.code);
    setStatus(d.status);
    setDueDate(d.due_date || '');
    try {
      const parsed = JSON.parse(d.content_json || '{}');
      setSummary(parsed.summary || '');
      setTujuan(parsed.tujuan || '');
      setLangkah(parsed.langkah || '');
      setAsesmen(parsed.asesmen || '');
    } catch {
      setSummary('');
    }
    setUploadedFile(d.file_id ? { id: d.file_id, name: d.file_name || 'Lampiran' } : null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await uploadFileToServer(file);
      setUploadedFile({ id: res.id, name: res.original_name });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah lampiran.');
    }
  };

  const totalEffectiveWeeks = weeks.reduce((acc, w) => acc + w.effective_weeks, 0);
  const totalEffectiveHours = weeks.reduce((acc, w) => acc + w.effective_weeks * w.hours_per_week, 0);

  const exportDocsRows = filteredDocs.map((d) => {
    let summaryText = '';
    try {
      const c = JSON.parse(d.content_json || '{}');
      summaryText = c.tujuan || c.summary || '';
    } catch {
      summaryText = '';
    }
    return [d.doc_type, d.code || '-', d.class_level, d.title, d.status, d.due_date || '-', summaryText];
  });

  const signer = {
    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
    name: user.name,
    nip: user.nip,
  };

  const tabTitleMap: Record<string, string> = {
    cptpatp: 'Capaian, Tujuan & Alur Tujuan Pembelajaran (CP · TP · ATP)',
    protapromes: 'Program Tahunan & Program Semester (Prota & Promes)',
    modul: 'Daftar Modul Ajar / RPP',
    kktp: 'Kriteria Ketercapaian Tujuan Pembelajaran (KKTP)',
  };

  return (
    <div className="space-y-6">
      <SectionMenu
        title="Menu Perencanaan Pembelajaran"
        subtitle={`Mata Pelajaran ${user.subject_name}`}
        icon={BookOpen}
        activeId={subTab}
        onChange={setSubTab}
        groups={[
          {
            id: 'waktu',
            label: 'Kalender & Waktu Belajar',
            items: [
              {
                id: 'kalender',
                label: 'Kalender Pendidikan',
                description: 'Agenda & hari libur',
                icon: Calendar,
                badge: calendars.length,
                tone: 'sky',
                motif: 'calendar',
              },
              {
                id: 'minggu',
                label: 'Minggu Efektif',
                description: 'Hitung pekan belajar',
                icon: CalendarDays,
                badge: weeks.length,
                tone: 'teal',
                motif: 'weeks',
              },
            ],
          },
          {
            id: 'kurikulum',
            label: 'Perangkat Kurikulum & Ajar',
            items: [
              {
                id: 'cptpatp',
                label: 'CP · TP · ATP',
                description: 'Capaian & alur tujuan',
                icon: ListChecks,
                tone: 'indigo',
                motif: 'target',
              },
              {
                id: 'protapromes',
                label: 'Prota & Promes',
                description: 'Program tahunan & semester',
                icon: CalendarRange,
                tone: 'violet',
                motif: 'range',
              },
              {
                id: 'modul',
                label: 'Modul Ajar / RPP',
                description: 'Rencana pembelajaran',
                icon: BookOpen,
                tone: 'emerald',
                motif: 'book',
              },
              {
                id: 'kktp',
                label: 'KKTP',
                description: 'Kriteria ketercapaian',
                icon: Award,
                tone: 'amber',
                motif: 'award',
              },
            ],
          },
        ]}
        rightSlot={
          subTab !== 'kalender' && subTab !== 'minggu' ? (
            <ExportButtons
              compact
              onPrint={() =>
                printDocument({
                  title: `${tabTitleMap[subTab] || 'Perangkat Perencanaan'} — ${user.subject_name}`,
                  subtitle: `Disusun oleh: ${user.name}`,
                  headers: ['Jenis', 'Kode', 'Kelas/Fase', 'Judul', 'Status', 'Tenggat', 'Ringkasan'],
                  rows: exportDocsRows,
                  signer,
                })
              }
              onExcel={() =>
                exportToExcel(
                  `perencanaan_${subTab}.xlsx`,
                  'Perencanaan',
                  ['Jenis', 'Kode', 'Kelas/Fase', 'Judul', 'Status', 'Tenggat', 'Ringkasan'],
                  exportDocsRows,
                  {
                    title: `${tabTitleMap[subTab] || 'Perangkat Perencanaan'} — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                  }
                )
              }
              onWord={() =>
                void exportToWord(
                  `perencanaan_${subTab}.docx`,
                  `${tabTitleMap[subTab] || 'Perangkat Perencanaan'} (${user.subject_name})`,
                  `Guru: ${user.name}`,
                  ['Jenis', 'Kode', 'Kelas', 'Judul', 'Status', 'Ringkasan'],
                  exportDocsRows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[6]]),
                  undefined,
                  signer
                )
              }
              onPdf={() =>
                exportToPDF(
                  `perencanaan_${subTab}.pdf`,
                  `${tabTitleMap[subTab] || 'Perangkat Perencanaan'} — ${user.subject_name}`,
                  `Disusun oleh ${user.name}`,
                  ['Jenis', 'Kode', 'Kelas', 'Judul', 'Status', 'Tenggat'],
                  exportDocsRows.map((r) => r.slice(0, 6)),
                  { signer }
                )
              }
            />
          ) : undefined
        }
      />

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : subTab === 'kalender' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddCalendar}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Agenda Kalender</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Judul Kegiatan</label>
              <input
                type="text"
                required
                value={calTitle}
                onChange={(e) => setCalTitle(e.target.value)}
                placeholder="Mis. Penilaian Tengah Semester"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  required
                  value={calDate}
                  onChange={(e) => setCalDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tanggal Selesai</label>
                <input
                  type="date"
                  value={calEnd}
                  onChange={(e) => setCalEnd(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Kategori</label>
              <select
                value={calCat}
                onChange={(e) => setCalCat(e.target.value as CalendarEvent['category'])}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="Efektif">Efektif</option>
                <option value="Libur">Libur</option>
                <option value="Ujian">Ujian</option>
                <option value="Kegiatan Sekolah">Kegiatan Sekolah</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Catatan</label>
              <textarea
                rows={2}
                value={calNotes}
                onChange={(e) => setCalNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Agenda</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display font-semibold text-base">Daftar Kalender Pendidikan</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: 'Kalender Pendidikan',
                    subtitle: `Guru: ${user.name} · ${user.subject_name}`,
                    headers: ['Tanggal Mulai', 'Tanggal Selesai', 'Kegiatan', 'Kategori', 'Catatan'],
                    rows: calendars.map((c) => [c.event_date, c.end_date || '-', c.title, c.category, c.notes]),
                    signer,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'kalender_pendidikan.xlsx',
                    'Kalender',
                    ['Tanggal', 'Selesai', 'Kegiatan', 'Kategori', 'Catatan'],
                    calendars.map((c) => [c.event_date, c.end_date || '-', c.title, c.category, c.notes]),
                    { title: 'Kalender Pendidikan', subtitle: `Guru: ${user.name} · ${user.subject_name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'kalender_pendidikan.docx',
                    'Kalender Pendidikan',
                    `Guru: ${user.name} · ${user.subject_name}`,
                    ['Tanggal', 'Selesai', 'Kegiatan', 'Kategori', 'Catatan'],
                    calendars.map((c) => [c.event_date, c.end_date || '-', c.title, c.category, c.notes]),
                    undefined,
                    signer
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'kalender_pendidikan.pdf',
                    'Kalender Pendidikan',
                    `Guru: ${user.name} · ${user.subject_name}`,
                    ['Tanggal', 'Selesai', 'Kegiatan', 'Kategori', 'Catatan'],
                    calendars.map((c) => [c.event_date, c.end_date || '-', c.title, c.category, c.notes]),
                    { signer }
                  )
                }
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {calendars.map((ev) => (
                <div key={ev.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{ev.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <span className="font-mono tabular-nums">{ev.event_date}</span>
                      {ev.end_date ? <span className="font-mono tabular-nums"> s/d {ev.end_date}</span> : null}
                      {' · '}
                      <span>{ev.category}</span>
                      {ev.notes ? ` · ${ev.notes}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/planning/calendars/${ev.id}`, { method: 'DELETE' });
                      await loadData();
                    }}
                    className="p-2 text-slate-400 hover:text-rose-600"
                    aria-label="Hapus agenda"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'minggu' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddWeek}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Hitung Minggu Efektif</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Bulan</label>
              <input
                type="text"
                required
                value={wkMonth}
                onChange={(e) => setWkMonth(e.target.value)}
                placeholder="Mis. Januari 2027"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1">Total Mgg</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={wkTotal}
                  onChange={(e) => setWkTotal(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tdk Efektif</label>
                <input
                  type="number"
                  min={0}
                  max={wkTotal}
                  value={wkNonEff}
                  onChange={(e) => setWkNonEff(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">JP / Mgg</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={wkHours}
                  onChange={(e) => setWkHours(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
            <p className="text-xs text-slate-500 font-mono">
              Efektif: {Math.max(0, wkTotal - wkNonEff)} minggu ({Math.max(0, wkTotal - wkNonEff) * wkHours} JP)
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Keterangan</label>
              <input
                type="text"
                value={wkNotes}
                onChange={(e) => setWkNotes(e.target.value)}
                placeholder="Mis. Libur semester / ujian"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Tambahkan Bulan
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-semibold text-base">Rekapitulasi Minggu Efektif</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Total Efektif: {totalEffectiveWeeks} Minggu · {totalEffectiveHours} Jam Pelajaran (JP)
                </p>
              </div>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Rekapitulasi Minggu Efektif — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Bulan', 'Total Mgg', 'Tdk Efektif', 'Efektif', 'JP/Mgg', 'Total JP', 'Keterangan'],
                    rows: weeks.map((w) => [
                      w.month_name,
                      w.total_weeks,
                      w.non_effective_weeks,
                      w.effective_weeks,
                      w.hours_per_week,
                      w.effective_weeks * w.hours_per_week,
                      w.notes,
                    ]),
                    notes: [`Total Minggu Efektif: ${totalEffectiveWeeks} Minggu · Total Alokasi: ${totalEffectiveHours} JP`],
                    signer,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'minggu_efektif.xlsx',
                    'Minggu Efektif',
                    ['Bulan', 'Total Minggu', 'Tidak Efektif', 'Efektif', 'JP/Minggu', 'Total JP', 'Keterangan'],
                    weeks.map((w) => [
                      w.month_name,
                      w.total_weeks,
                      w.non_effective_weeks,
                      w.effective_weeks,
                      w.hours_per_week,
                      w.effective_weeks * w.hours_per_week,
                      w.notes,
                    ]),
                    { title: `Rekapitulasi Minggu Efektif — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'minggu_efektif.docx',
                    `Rekapitulasi Minggu Efektif — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Bulan', 'Total Mgg', 'Tdk Efektif', 'Efektif', 'JP/Mgg', 'Total JP', 'Keterangan'],
                    weeks.map((w) => [
                      w.month_name,
                      w.total_weeks,
                      w.non_effective_weeks,
                      w.effective_weeks,
                      w.hours_per_week,
                      w.effective_weeks * w.hours_per_week,
                      w.notes,
                    ]),
                    [`Total Minggu Efektif: ${totalEffectiveWeeks} Minggu (${totalEffectiveHours} JP)`],
                    signer
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'minggu_efektif.pdf',
                    `Rekapitulasi Minggu Efektif — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Bulan', 'Total Mgg', 'Tdk Efektif', 'Efektif', 'JP/Mgg', 'Total JP', 'Keterangan'],
                    weeks.map((w) => [
                      w.month_name,
                      w.total_weeks,
                      w.non_effective_weeks,
                      w.effective_weeks,
                      w.hours_per_week,
                      w.effective_weeks * w.hours_per_week,
                      w.notes,
                    ]),
                    {
                      notes: [`Total Minggu Efektif: ${totalEffectiveWeeks} Minggu (${totalEffectiveHours} JP)`],
                      signer,
                    }
                  )
                }
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2.5 pr-3">Bulan</th>
                    <th className="py-2.5 px-2 text-right">Total</th>
                    <th className="py-2.5 px-2 text-right">Tdk Efektif</th>
                    <th className="py-2.5 px-2 text-right">Efektif</th>
                    <th className="py-2.5 px-2 text-right">Total JP</th>
                    <th className="py-2.5 pl-3">Keterangan</th>
                    <th className="py-2.5 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {weeks.map((w) => (
                    <tr key={w.id}>
                      <td className="py-2.5 pr-3 font-medium">{w.month_name}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{w.total_weeks}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{w.non_effective_weeks}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-[var(--accent)]">
                        {w.effective_weeks}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {w.effective_weeks * w.hours_per_week}
                      </td>
                      <td className="py-2.5 pl-3 text-xs text-slate-500">{w.notes}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/planning/effective-weeks/${w.id}`, { method: 'DELETE' });
                            await loadData();
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                          aria-label="Hapus baris"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* CP/TP/ATP, Prota/Promes, Modul Ajar, KKTP */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveCurriculum}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-base">
                {editingId ? 'Ubah Perangkat Ajar' : 'Buat Perangkat Ajar Baru'}
              </h3>
              {autoSaveText && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">{autoSaveText}</span>
              )}
            </div>

            {subTab === 'cptpatp' && (
              <div>
                <label className="block text-xs font-medium mb-1">Jenis Perangkat</label>
                <select
                  value={docType === 'CP' || docType === 'TP' || docType === 'ATP' ? docType : 'TP'}
                  onChange={(e) => setDocType(e.target.value as CurriculumDocType)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="CP">Capaian Pembelajaran (CP)</option>
                  <option value="TP">Tujuan Pembelajaran (TP)</option>
                  <option value="ATP">Alur Tujuan Pembelajaran (ATP)</option>
                </select>
              </div>
            )}

            {subTab === 'protapromes' && (
              <div>
                <label className="block text-xs font-medium mb-1">Jenis Program</label>
                <select
                  value={docType === 'PROTA' || docType === 'PROMES' ? docType : 'PROTA'}
                  onChange={(e) => setDocType(e.target.value as CurriculumDocType)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="PROTA">Program Tahunan (Prota)</option>
                  <option value="PROMES">Program Semester (Promes)</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Kelas / Fase</label>
                <input
                  type="text"
                  required
                  value={classLevel}
                  onChange={(e) => setClassLevel(e.target.value)}
                  placeholder="Mis. Kelas X / Fase E"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Kode Dokumen</label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Mis. MA-10.1"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Judul Dokumen</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Judul perangkat pembelajaran"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            {subTab === 'modul' ? (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1">Tujuan Pembelajaran</label>
                  <textarea
                    rows={2}
                    value={tujuan}
                    onChange={(e) => setTujuan(e.target.value)}
                    placeholder="Kompetensi yang ditargetkan..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Langkah Pembelajaran</label>
                  <textarea
                    rows={3}
                    value={langkah}
                    onChange={(e) => setLangkah(e.target.value)}
                    placeholder="Pendahuluan, kegiatan inti, dan penutup..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rencana Asesmen</label>
                  <input
                    type="text"
                    value={asesmen}
                    onChange={(e) => setAsesmen(e.target.value)}
                    placeholder="Asesmen formatif, rubrik, atau kuis"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-medium mb-1">Uraian / Ringkasan Isi</label>
                <textarea
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Tuliskan deskripsi CP, TP, ATP, alokasi JP, atau kriteria ketuntasan..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Status Kelengkapan</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="Selesai">Selesai</option>
                  <option value="Draf">Draf</option>
                  <option value="Perlu Revisi">Perlu Revisi</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tenggat (Opsional)</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Lampiran Berkas (PDF/Word/Gambar)</label>
              <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <span className="truncate flex items-center gap-2">
                  <Upload className="w-4 h-4 shrink-0" />
                  {uploadedFile ? uploadedFile.name : 'Pilih file untuk diunggah'}
                </span>
                <input type="file" className="hidden" onChange={handleFileUpload} />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold hover:opacity-95"
              >
                {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Perangkat'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetCurrForm}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari judul, kode, atau kelas..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
              >
                <option value="Semua">Semua Status</option>
                <option value="Selesai">Selesai</option>
                <option value="Draf">Draf</option>
                <option value="Perlu Revisi">Perlu Revisi</option>
              </select>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
                Belum ada perangkat ajar pada kategori ini. Gunakan formulir di samping untuk menambahkan.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredDocs.map((d) => {
                  let parsed: Record<string, string> = {};
                  try {
                    parsed = JSON.parse(d.content_json || '{}');
                  } catch {
                    parsed = {};
                  }
                  return (
                    <article
                      key={d.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-[var(--accent)]">{d.doc_type}</span>
                            {d.code && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{d.code}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{d.class_level}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                d.status === 'Selesai'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                  : d.status === 'Perlu Revisi'
                                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                                  : 'text-amber-600 dark:text-amber-400 font-medium'
                              }
                            >
                              {d.status}
                            </span>
                          </div>
                          <h4 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 mt-1">
                            {d.title}
                          </h4>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditDoc(d)}
                            className="p-2 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                            aria-label="Ubah dokumen"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/planning/curriculum/${d.id}`, { method: 'DELETE' });
                              await loadData();
                            }}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600"
                            aria-label="Hapus dokumen"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {parsed.summary && (
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{parsed.summary}</p>
                      )}
                      {parsed.tujuan && (
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          <strong className="text-slate-800 dark:text-slate-200">Tujuan:</strong> {parsed.tujuan}
                        </p>
                      )}
                      {parsed.langkah && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          <strong>Langkah:</strong> {parsed.langkah}
                        </p>
                      )}

                      {d.file_id && (
                        <button
                          type="button"
                          onClick={() => void downloadProtectedFile(d.file_id!, d.file_name || 'lampiran')}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline pt-1"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          <span>Unduh Lampiran: {d.file_name}</span>
                          <Download className="w-3 h-3" />
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
