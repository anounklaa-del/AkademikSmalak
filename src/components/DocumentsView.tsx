import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Download,
  FileText,
  FolderOpen,
  GraduationCap,
  Paperclip,
  Search,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile, uploadFileToServer } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, printDocument } from '../lib/exportUtils.ts';
import type { TeacherDocument, User } from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';
import { SectionMenu } from './SectionMenu.tsx';

interface DocumentsViewProps {
  user: User;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({ user }) => {
  const [docs, setDocs] = useState<TeacherDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catFilter, setCatFilter] = useState<'Semua' | TeacherDocument['category']>('Semua');
  const [search, setSearch] = useState('');

  // Form
  const draftKey = `draft_doc_${user.id}`;
  const [category, setCategory] = useState<TeacherDocument['category']>('Refleksi Mengajar');
  const [title, setTitle] = useState('');
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<'Lengkap' | 'Draf'>('Lengkap');
  const [file, setFile] = useState<{ id: number; name: string } | null>(null);
  const [autoSave, setAutoSave] = useState<string | null>(null);

  const loadDocs = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ documents: TeacherDocument[] }>('/documents');
      setDocs(res.documents);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat dokumen.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocs(false);
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      try {
        const d = JSON.parse(saved);
        if (d.title || d.notes) {
          setTitle(d.title || '');
          setNotes(d.notes || '');
        }
      } catch {
        // ignore
      }
    }
  }, [user.id]);

  useRealtimeRefresh(['documents', 'all'], () => {
    void loadDocs(true);
  });

  useEffect(() => {
    if (!title && !notes) return;
    const t = setTimeout(() => {
      localStorage.setItem(draftKey, JSON.stringify({ title, notes }));
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      setAutoSave(`Tersimpan otomatis pukul ${now}`);
    }, 600);
    return () => clearTimeout(t);
  }, [title, notes, draftKey]);

  const filtered = useMemo(() => {
    return docs.filter((d) => {
      if (catFilter !== 'Semua' && d.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return d.title.toLowerCase().includes(q) || d.notes.toLowerCase().includes(q);
      }
      return true;
    });
  }, [docs, catFilter, search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/documents', {
        method: 'POST',
        body: JSON.stringify({
          category,
          title,
          doc_date: docDate,
          due_date: dueDate,
          notes,
          status,
          file_id: file?.id || null,
        }),
      });
      setTitle('');
      setDueDate('');
      setNotes('');
      setFile(null);
      setAutoSave(null);
      localStorage.removeItem(draftKey);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan dokumen.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionMenu
        title="Menu Pengembangan Diri & Portofolio"
        subtitle={user.name}
        icon={TrendingUp}
        activeId={catFilter}
        onChange={setCatFilter}
        groups={[
          {
            id: 'arsip_umum',
            label: 'Arsip & Penugasan',
            items: [
              {
                id: 'Semua',
                label: 'Semua Dokumen',
                description: 'Seluruh arsip portofolio',
                icon: FolderOpen,
                badge: docs.length,
                tone: 'slate',
                motif: 'all',
              },
              {
                id: 'SK Tugas',
                label: 'SK Tugas',
                description: 'Surat keputusan & penugasan',
                icon: FileText,
                badge: docs.filter((d) => d.category === 'SK Tugas').length,
                tone: 'indigo',
                motif: 'folder',
              },
            ],
          },
          {
            id: 'kinerja_profesi',
            label: 'Kinerja & Sertifikasi',
            items: [
              {
                id: 'Refleksi Mengajar',
                label: 'Refleksi Mengajar',
                description: 'Evaluasi & catatan diri',
                icon: BookOpen,
                badge: docs.filter((d) => d.category === 'Refleksi Mengajar').length,
                tone: 'sky',
                motif: 'book',
              },
              {
                id: 'Dokumen Kinerja',
                label: 'Dokumen Kinerja',
                description: 'PKG, SKP & bukti karya',
                icon: Award,
                badge: docs.filter((d) => d.category === 'Dokumen Kinerja').length,
                tone: 'emerald',
                motif: 'award',
              },
              {
                id: 'Sertifikat',
                label: 'Sertifikat',
                description: 'Pelatihan, seminar & diklat',
                icon: GraduationCap,
                badge: docs.filter((d) => d.category === 'Sertifikat').length,
                tone: 'amber',
                motif: 'certificate',
              },
            ],
          },
        ]}
        rightSlot={
          <ExportButtons
            compact
            onPrint={() =>
              printDocument({
                title: `Portofolio & Dokumen Guru — ${user.name}`,
                subtitle: `Mata Pelajaran: ${user.subject_name} · Filter: ${catFilter}`,
                headers: ['Kategori', 'Judul', 'Tanggal', 'Status', 'Catatan'],
                rows: filtered.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]),
                signer: {
                  role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
                  name: user.name,
                  nip: user.nip,
                },
              })
            }
            onExcel={() =>
              exportToExcel(
                'dokumen_guru.xlsx',
                'Dokumen Guru',
                ['Kategori', 'Judul', 'Tanggal', 'Status', 'Catatan'],
                filtered.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]),
                { title: `Portofolio & Dokumen Guru — ${user.name}`, subtitle: `Mapel: ${user.subject_name}` }
              )
            }
            onWord={() =>
              void exportToWord(
                'dokumen_guru.docx',
                `Portofolio & Dokumen Guru — ${user.name}`,
                `Mata Pelajaran: ${user.subject_name}`,
                ['Kategori', 'Judul', 'Tanggal', 'Status', 'Catatan'],
                filtered.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]),
                undefined,
                {
                  role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
                  name: user.name,
                  nip: user.nip,
                }
              )
            }
            onPdf={() =>
              exportToPDF(
                'dokumen_guru.pdf',
                `Portofolio & Dokumen Guru — ${user.name}`,
                `Mata Pelajaran: ${user.subject_name}`,
                ['Kategori', 'Judul', 'Tanggal', 'Status', 'Catatan'],
                filtered.map((d) => [d.category, d.title, d.doc_date, d.status, d.notes]),
                {
                  signer: {
                    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
                    name: user.name,
                    nip: user.nip,
                  },
                }
              )
            }
          />
        }
      />

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-base">Tambah Dokumen / Refleksi</h3>
            {autoSave && <span className="text-[11px] text-emerald-600">{autoSave}</span>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TeacherDocument['category'])}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="SK Tugas">SK Tugas</option>
                <option value="Refleksi Mengajar">Refleksi Mengajar</option>
                <option value="Dokumen Kinerja">Dokumen Kinerja</option>
                <option value="Sertifikat">Sertifikat</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'Lengkap' | 'Draf')}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="Lengkap">Lengkap</option>
                <option value="Draf">Draf</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Judul Dokumen</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Mis. SK Tugas Mengajar / Sertifikat Pelatihan"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Tanggal Dokumen</label>
              <input
                type="date"
                required
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tenggat (Opsional)</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Isi Refleksi / Keterangan</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <Upload className="w-4 h-4 shrink-0" />
            <span className="truncate">{file ? file.name : 'Unggah berkas (PDF, DOCX, JPG, PNG)'}</span>
            <input
              type="file"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const res = await uploadFileToServer(f);
                setFile({ id: res.id, name: res.original_name });
              }}
            />
          </label>

          <button
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
          >
            Simpan Dokumen
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari dokumen SK, refleksi, SKP, atau sertifikat..."
                className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {loading ? (
            <div className="h-40 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ) : filtered.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              Belum ada dokumen pada kategori ini.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((d) => (
                <article
                  key={d.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-500">
                        <span className="font-semibold text-[var(--accent)]">{d.category}</span> ·{' '}
                        <span className="font-mono">{d.doc_date}</span> ·{' '}
                        <span className={d.status === 'Lengkap' ? 'text-emerald-600 font-medium' : 'text-amber-600 font-medium'}>
                          {d.status}
                        </span>
                      </div>
                      <h4 className="font-display font-semibold text-base mt-0.5">{d.title}</h4>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/documents/${d.id}`, { method: 'DELETE' });
                        await loadDocs();
                      }}
                      className="p-2 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {d.notes && <p className="text-sm text-slate-600 dark:text-slate-300">{d.notes}</p>}
                  {d.file_id && (
                    <button
                      type="button"
                      onClick={() => void downloadProtectedFile(d.file_id!, d.file_name || 'dokumen')}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                      <span>{d.file_name}</span>
                      <Download className="w-3 h-3" />
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
