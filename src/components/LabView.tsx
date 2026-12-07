import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Download,
  FlaskConical,
  Package,
  Paperclip,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile, uploadFileToServer } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, printDocument } from '../lib/exportUtils.ts';
import type {
  ClassItem,
  LabDamageLog,
  LabGuide,
  LabInventoryItem,
  LabRule,
  LabSchedule,
  User,
} from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';
import { SectionMenu } from './SectionMenu.tsx';

interface LabViewProps {
  user: User;
  classes: ClassItem[];
}

type LabSubTab = 'jadwal' | 'petunjuk' | 'alat' | 'kerusakan' | 'tatib';

export const LabView: React.FC<LabViewProps> = ({ user, classes }) => {
  const [subTab, setSubTab] = useState<LabSubTab>('jadwal');
  const [schedules, setSchedules] = useState<LabSchedule[]>([]);
  const [guides, setGuides] = useState<LabGuide[]>([]);
  const [inventory, setInventory] = useState<LabInventoryItem[]>([]);
  const [damages, setDamages] = useState<LabDamageLog[]>([]);
  const [rules, setRules] = useState<LabRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Schedule form
  const [schClassId, setSchClassId] = useState<number>(classes[0]?.id || 0);
  const [schDate, setSchDate] = useState(new Date().toISOString().slice(0, 10));
  const [schTime, setSchTime] = useState('07:15 – 08:45');
  const [schTitle, setSchTitle] = useState('');

  // Guide form
  const [gTitle, setGTitle] = useState('');
  const [gClass, setGClass] = useState('Kelas X');
  const [gObj, setGObj] = useState('');
  const [gTools, setGTools] = useState('');
  const [gSteps, setGSteps] = useState('');
  const [gSafety, setGSafety] = useState('');
  const [gFile, setGFile] = useState<{ id: number; name: string } | null>(null);

  // Inventory form
  const [invName, setInvName] = useState('');
  const [invCat, setInvCat] = useState<'Alat' | 'Bahan'>('Alat');
  const [invQty, setInvQty] = useState(1);
  const [invUnit, setInvUnit] = useState('Unit');
  const [invCond, setInvCond] = useState<LabInventoryItem['condition']>('Baik');
  const [invLoc, setInvLoc] = useState('Lemari Lab A');

  // Damage form
  const [dmgItem, setDmgItem] = useState('');
  const [dmgClassId, setDmgClassId] = useState<number>(classes[0]?.id || 0);
  const [dmgSev, setDmgSev] = useState<'Ringan' | 'Sedang' | 'Berat'>('Ringan');
  const [dmgDesc, setDmgDesc] = useState('');

  // Rule form
  const [ruleOrder, setRuleOrder] = useState(4);
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');

  const loadLab = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{
        schedules: LabSchedule[];
        guides: LabGuide[];
        inventory: LabInventoryItem[];
        damages: LabDamageLog[];
        rules: LabRule[];
      }>('/lab/overview');
      setSchedules(res.schedules);
      setGuides(res.guides);
      setInventory(res.inventory);
      setDamages(res.damages);
      setRules(res.rules);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data praktikum.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadLab(false);
  }, [user.id]);

  useRealtimeRefresh(['lab', 'all'], () => {
    void loadLab(true);
  });

  const labSigner = {
    role: `Penanggung Jawab Lab ${user.subject_name || ''}`.trim(),
    name: user.name,
    nip: user.nip,
  };

  const getLabExportPayload = () => {
    if (subTab === 'jadwal') {
      return {
        filename: 'jadwal_laboratorium',
        sheetName: 'Jadwal Lab',
        title: `Jadwal Penggunaan Laboratorium ${user.subject_name}`,
        subtitle: `Guru: ${user.name}`,
        headers: ['Tanggal', 'Jam', 'Kelas', 'Kegiatan Praktikum', 'Status'],
        rows: schedules.map((s) => [s.date, s.time_slot, s.class_name || '-', s.title, s.status]),
      };
    }
    if (subTab === 'petunjuk') {
      return {
        filename: 'petunjuk_praktikum',
        sheetName: 'Petunjuk Praktikum',
        title: `Petunjuk Praktikum ${user.subject_name}`,
        subtitle: `Guru: ${user.name}`,
        headers: ['Kelas', 'Judul Praktikum', 'Tujuan', 'Alat & Bahan', 'Langkah Kerja', 'Keselamatan'],
        rows: guides.map((g) => [g.class_level, g.title, g.objective, g.tools_materials, g.procedure_steps, g.safety_notes]),
      };
    }
    if (subTab === 'kerusakan') {
      return {
        filename: 'catatan_kerusakan_lab',
        sheetName: 'Kerusakan Lab',
        title: `Laporan Kerusakan Alat Lab ${user.subject_name}`,
        subtitle: `Guru: ${user.name}`,
        headers: ['Tanggal', 'Nama Alat', 'Kelas', 'Tingkat', 'Status', 'Uraian'],
        rows: damages.map((d) => [d.report_date, d.item_name, d.class_name || 'Lab', d.severity, d.status, d.description]),
      };
    }
    if (subTab === 'tatib') {
      return {
        filename: 'tata_tertib_lab',
        sheetName: 'Tata Tertib',
        title: `Tata Tertib Laboratorium ${user.subject_name}`,
        subtitle: `Penanggung Jawab: ${user.name}`,
        headers: ['No', 'Judul Aturan', 'Uraian Tata Tertib'],
        rows: rules.map((r) => [r.rule_order, r.title, r.description]),
      };
    }
    return {
      filename: 'inventaris_lab',
      sheetName: 'Alat & Bahan Lab',
      title: `Inventaris Alat & Bahan Lab ${user.subject_name}`,
      subtitle: `Guru: ${user.name}`,
      headers: ['Nama Alat/Bahan', 'Kategori', 'Jumlah', 'Satuan', 'Kondisi', 'Lokasi'],
      rows: inventory.map((i) => [i.item_name, i.category, i.quantity, i.unit, i.condition, i.location]),
    };
  };

  return (
    <div className="space-y-6">
      <SectionMenu
        title="Menu Praktikum Laboratorium"
        subtitle={`Mata Pelajaran ${user.subject_name}`}
        icon={FlaskConical}
        activeId={subTab}
        onChange={setSubTab}
        groups={[
          {
            id: 'pelaksanaan_lab',
            label: 'Pelaksanaan Praktikum',
            items: [
              {
                id: 'jadwal',
                label: 'Jadwal Lab',
                description: 'Agenda pemakaian ruang lab',
                icon: Calendar,
                badge: schedules.length,
                tone: 'sky',
                motif: 'lab',
              },
              {
                id: 'petunjuk',
                label: 'Petunjuk Praktikum',
                description: 'Panduan & modul eksperimen',
                icon: BookOpen,
                badge: guides.length,
                tone: 'emerald',
                motif: 'book',
              },
            ],
          },
          {
            id: 'inventaris_lab',
            label: 'Inventaris & Keselamatan',
            items: [
              {
                id: 'alat',
                label: 'Alat & Bahan',
                description: 'Stok & inventaris lab',
                icon: Package,
                badge: inventory.length,
                tone: 'indigo',
                motif: 'package',
              },
              {
                id: 'kerusakan',
                label: 'Catatan Kerusakan',
                description: 'Laporan alat rusak/hilang',
                icon: AlertTriangle,
                badge: damages.length,
                tone: 'rose',
                motif: 'alert',
              },
              {
                id: 'tatib',
                label: 'Tata Tertib Lab',
                description: 'Aturan keselamatan kerja',
                icon: ShieldCheck,
                badge: rules.length,
                tone: 'amber',
                motif: 'shield',
              },
            ],
          },
        ]}
        rightSlot={
          <ExportButtons
            compact
            onPrint={() => {
              const p = getLabExportPayload();
              printDocument({
                title: p.title,
                subtitle: p.subtitle,
                headers: p.headers,
                rows: p.rows,
                signer: labSigner,
              });
            }}
            onExcel={() => {
              const p = getLabExportPayload();
              exportToExcel(`${p.filename}.xlsx`, p.sheetName, p.headers, p.rows, {
                title: p.title,
                subtitle: p.subtitle,
              });
            }}
            onWord={() => {
              const p = getLabExportPayload();
              void exportToWord(`${p.filename}.docx`, p.title, p.subtitle, p.headers, p.rows, undefined, labSigner);
            }}
            onPdf={() => {
              const p = getLabExportPayload();
              exportToPDF(`${p.filename}.pdf`, p.title, p.subtitle, p.headers, p.rows, { signer: labSigner });
            }}
          />
        }
      />

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : subTab === 'jadwal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/lab/schedules', {
                method: 'POST',
                body: JSON.stringify({
                  class_id: schClassId,
                  date: schDate,
                  time_slot: schTime,
                  title: schTitle,
                  status: 'Terjadwal',
                }),
              });
              setSchTitle('');
              await loadLab();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Jadwalkan Praktikum</h3>
            <select
              value={schClassId}
              onChange={(e) => setSchClassId(Number(e.target.value))}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={schDate}
              onChange={(e) => setSchDate(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
            <input
              type="text"
              required
              value={schTime}
              onChange={(e) => setSchTime(e.target.value)}
              placeholder="Jam praktikum"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
            <input
              type="text"
              required
              value={schTitle}
              onChange={(e) => setSchTitle(e.target.value)}
              placeholder="Judul kegiatan praktikum"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan Jadwal Lab
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="font-display font-semibold text-base mb-3">Jadwal Penggunaan Laboratorium</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {schedules.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">{s.title}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {s.date} · {s.time_slot} · Kelas {s.class_name} · {s.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/lab/schedules/${s.id}`, { method: 'DELETE' });
                      await loadLab();
                    }}
                    className="p-2 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'petunjuk' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/lab/guides', {
                method: 'POST',
                body: JSON.stringify({
                  title: gTitle,
                  class_level: gClass,
                  objective: gObj,
                  tools_materials: gTools,
                  procedure_steps: gSteps,
                  safety_notes: gSafety,
                  file_id: gFile?.id || null,
                }),
              });
              setGTitle('');
              setGObj('');
              setGTools('');
              setGSteps('');
              setGSafety('');
              setGFile(null);
              await loadLab();
            }}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Petunjuk Praktikum</h3>
            <input
              type="text"
              required
              value={gTitle}
              onChange={(e) => setGTitle(e.target.value)}
              placeholder="Judul praktikum"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <input
              type="text"
              required
              value={gClass}
              onChange={(e) => setGClass(e.target.value)}
              placeholder="Kelas / Tingkat"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              rows={2}
              required
              value={gObj}
              onChange={(e) => setGObj(e.target.value)}
              placeholder="Tujuan praktikum"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              rows={2}
              value={gTools}
              onChange={(e) => setGTools(e.target.value)}
              placeholder="Alat dan bahan yang dibutuhkan"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              rows={3}
              required
              value={gSteps}
              onChange={(e) => setGSteps(e.target.value)}
              placeholder="Langkah kerja praktikum"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <input
              type="text"
              value={gSafety}
              onChange={(e) => setGSafety(e.target.value)}
              placeholder="Catatan keselamatan kerja"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span className="truncate">{gFile ? gFile.name : 'Unggah modul petunjuk (PDF/DOCX)'}</span>
              <input
                type="file"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const res = await uploadFileToServer(f);
                  setGFile({ id: res.id, name: res.original_name });
                }}
              />
            </label>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan Petunjuk
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {guides.map((g) => (
              <div
                key={g.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-[var(--accent)] font-semibold">{g.class_level}</p>
                    <h4 className="font-display font-semibold text-base">{g.title}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/lab/guides/${g.id}`, { method: 'DELETE' });
                      await loadLab();
                    }}
                    className="p-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300"><strong>Tujuan:</strong> {g.objective}</p>
                <p className="text-xs text-slate-500"><strong>Alat & Bahan:</strong> {g.tools_materials}</p>
                <pre className="text-xs font-sans whitespace-pre-wrap text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl">
                  {g.procedure_steps}
                </pre>
                {g.safety_notes && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">Keselamatan: {g.safety_notes}</p>
                )}
                {g.file_id && (
                  <button
                    type="button"
                    onClick={() => void downloadProtectedFile(g.file_id!, g.file_name || 'petunjuk_lab')}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>{g.file_name}</span>
                    <Download className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : subTab === 'alat' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/lab/inventory', {
                method: 'POST',
                body: JSON.stringify({
                  item_name: invName,
                  category: invCat,
                  quantity: invQty,
                  unit: invUnit,
                  condition: invCond,
                  location: invLoc,
                }),
              });
              setInvName('');
              await loadLab();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Alat / Bahan</h3>
            <input
              type="text"
              required
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder="Nama alat atau bahan kimia"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={invCat}
                onChange={(e) => setInvCat(e.target.value as 'Alat' | 'Bahan')}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="Alat">Alat</option>
                <option value="Bahan">Bahan</option>
              </select>
              <input
                type="number"
                min={0}
                value={invQty}
                onChange={(e) => setInvQty(Number(e.target.value))}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
              <input
                type="text"
                value={invUnit}
                onChange={(e) => setInvUnit(e.target.value)}
                placeholder="Unit/mL"
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              value={invCond}
              onChange={(e) => setInvCond(e.target.value as LabInventoryItem['condition'])}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="Baik">Baik</option>
              <option value="Rusak Ringan">Rusak Ringan</option>
              <option value="Habis/Perlu Beli">Habis/Perlu Beli</option>
            </select>
            <input
              type="text"
              value={invLoc}
              onChange={(e) => setInvLoc(e.target.value)}
              placeholder="Lokasi penyimpanan"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan Inventaris
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 overflow-x-auto">
            <h3 className="font-display font-semibold text-base mb-3">Inventaris Alat & Bahan</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-2 pr-3">Nama Item</th>
                  <th className="py-2 px-2">Kategori</th>
                  <th className="py-2 px-2 text-right">Jumlah</th>
                  <th className="py-2 px-3">Kondisi</th>
                  <th className="py-2 px-2">Lokasi</th>
                  <th className="py-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {inventory.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2.5 pr-3 font-medium">{i.item_name}</td>
                    <td className="py-2.5 px-2 text-xs text-slate-500">{i.category}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {i.quantity} {i.unit}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-xs font-semibold ${
                        i.condition === 'Baik'
                          ? 'text-emerald-600'
                          : i.condition === 'Rusak Ringan'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {i.condition}
                    </td>
                    <td className="py-2.5 px-2 text-xs text-slate-500">{i.location}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/lab/inventory/${i.id}`, { method: 'DELETE' });
                          await loadLab();
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'kerusakan' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/lab/damages', {
                method: 'POST',
                body: JSON.stringify({
                  item_name: dmgItem,
                  class_id: dmgClassId,
                  report_date: new Date().toISOString().slice(0, 10),
                  severity: dmgSev,
                  description: dmgDesc,
                }),
              });
              setDmgItem('');
              setDmgDesc('');
              await loadLab();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Catat Kerusakan Alat</h3>
            <input
              type="text"
              required
              value={dmgItem}
              onChange={(e) => setDmgItem(e.target.value)}
              placeholder="Nama alat yang rusak"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={dmgClassId}
                onChange={(e) => setDmgClassId(Number(e.target.value))}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={dmgSev}
                onChange={(e) => setDmgSev(e.target.value as 'Ringan' | 'Sedang' | 'Berat')}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="Ringan">Ringan</option>
                <option value="Sedang">Sedang</option>
                <option value="Berat">Berat</option>
              </select>
            </div>
            <textarea
              rows={3}
              required
              value={dmgDesc}
              onChange={(e) => setDmgDesc(e.target.value)}
              placeholder="Uraian kerusakan dan kronologi"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Laporkan Kerusakan
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {damages.map((d) => (
              <div
                key={d.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="text-xs text-slate-500 font-mono">
                    {d.report_date} · {d.class_name || 'Lab'} · Tingkat {d.severity}
                  </p>
                  <h4 className="font-semibold text-sm mt-0.5">{d.item_name}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{d.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={d.status}
                    onChange={async (e) => {
                      await apiFetch(`/lab/damages/${d.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      await loadLab();
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
                  >
                    <option value="Dilaporkan">Dilaporkan</option>
                    <option value="Dalam Perbaikan">Dalam Perbaikan</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/lab/damages/${d.id}`, { method: 'DELETE' });
                      await loadLab();
                    }}
                    className="p-2 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Tata Tertib */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/lab/rules', {
                method: 'POST',
                body: JSON.stringify({
                  rule_order: ruleOrder,
                  title: ruleTitle,
                  description: ruleDesc,
                }),
              });
              setRuleOrder((o) => o + 1);
              setRuleTitle('');
              setRuleDesc('');
              await loadLab();
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Tata Tertib</h3>
            <input
              type="number"
              min={1}
              value={ruleOrder}
              onChange={(e) => setRuleOrder(Number(e.target.value))}
              placeholder="Nomor urut"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
            <input
              type="text"
              required
              value={ruleTitle}
              onChange={(e) => setRuleTitle(e.target.value)}
              placeholder="Judul aturan"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              rows={3}
              required
              value={ruleDesc}
              onChange={(e) => setRuleDesc(e.target.value)}
              placeholder="Uraian tata tertib keselamatan lab"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Tata Tertib</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="font-display font-semibold text-base mb-4">Tata Tertib Keselamatan Laboratorium</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {rules.map((r) => (
                <div key={r.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-sm">
                      <span className="font-mono text-[var(--accent)] mr-2">{String(r.rule_order).padStart(2, '0')}.</span>
                      {r.title}
                    </h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{r.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/lab/rules/${r.id}`, { method: 'DELETE' });
                      await loadLab();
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
      )}
    </div>
  );
};
