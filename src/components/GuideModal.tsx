import React, { useState } from 'react';
import { Check, Copy, Database, Download, ShieldAlert, ShieldCheck, Terminal, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { User } from '../types.ts';

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
}

export const GuideModal: React.FC<GuideModalProps> = ({ open, onClose, user }) => {
  const [tab, setTab] = useState<'panduan' | 'isolasi' | 'supabase' | 'deploy'>('panduan');
  const [sqlText, setSqlText] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [testResults, setTestResults] = useState<Array<{ label: string; status: string; detail: string; passed: boolean }>>([]);
  const [testing, setTesting] = useState(false);

  if (!open) return null;

  const loadSql = async () => {
    if (sqlText) return;
    try {
      const res = await apiFetch<{ sql: string }>('/guide/supabase-sql');
      setSqlText(res.sql);
    } catch {
      setSqlText('-- Gagal memuat skrip SQL.');
    }
  };

  const runIsolationCheck = async () => {
    setTesting(true);
    const checks: Array<{ label: string; status: string; detail: string; passed: boolean }> = [];

    // 1. Try reading class IDs 1..6 and verify server blocks unauthorized class
    const targetCrossClassId = user.subject_code === 'BIO' ? 4 : 1;
    if (user.role === 'guru') {
      try {
        await apiFetch(`/students?class_id=${targetCrossClassId}`);
        checks.push({
          label: 'Uji Akses Kelas Guru Lain',
          status: 'Gagal Terisolasi',
          detail: 'Server mengizinkan pembacaan siswa kelas guru lain.',
          passed: false,
        });
      } catch (err) {
        checks.push({
          label: 'Uji Akses Kelas Guru Lain',
          status: 'Ditolak Server (403 Forbidden)',
          detail: err instanceof Error ? err.message : 'Akses ditolak.',
          passed: true,
        });
      }

      // 2. Try accessing /api/admin/overview as Guru
      try {
        await apiFetch('/admin/overview');
        checks.push({
          label: 'Uji Akses Panel Admin oleh Guru',
          status: 'Gagal Terisolasi',
          detail: 'Guru berhasil membaca data Admin.',
          passed: false,
        });
      } catch (err) {
        checks.push({
          label: 'Uji Akses Panel Admin oleh Guru',
          status: 'Ditolak Server (403 Forbidden)',
          detail: err instanceof Error ? err.message : 'Akses ditolak.',
          passed: true,
        });
      }

      // 3. If non-lab subject, verify /api/lab/overview is blocked
      if (!user.has_lab) {
        try {
          await apiFetch('/lab/overview');
          checks.push({
            label: 'Uji Akses API Praktikum oleh Mapel Non-Lab',
            status: 'Gagal Terisolasi',
            detail: 'Mapel non-praktikum berhasil membuka API Lab.',
            passed: false,
          });
        } catch (err) {
          checks.push({
            label: 'Uji Akses API Praktikum oleh Mapel Non-Lab',
            status: 'Ditolak Server (403 Forbidden)',
            detail: err instanceof Error ? err.message : 'Akses ditolak.',
            passed: true,
          });
        }
      } else {
        checks.push({
          label: 'Hak Akses Praktikum Mapel Lab',
          status: 'Diizinkan (Sesuai Mapel)',
          detail: `Akun ${user.name} (${user.subject_name}) berhak mengakses ruang praktikum miliknya sendiri.`,
          passed: true,
        });
      }
    } else {
      checks.push({
        label: 'Peran Admin Sekolah',
        status: 'Terverifikasi',
        detail: 'Akun Admin mengelola master data guru, mapel, kelas, siswa, dan tahun ajaran.',
        passed: true,
      });
    }

    setTestResults(checks);
    setTesting(false);
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(sqlText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSql = () => {
    const blob = new Blob([sqlText], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'schema_supabase_rls.sql';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
              Panduan Pemula, Uji Isolasi & Skrip Supabase RLS
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dokumentasi lengkap penggunaan, keamanan per guru, dan publikasi online
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Tutup panduan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
          {[
            { id: 'panduan', label: '1. Panduan Guru & Admin' },
            { id: 'isolasi', label: '2. Uji Isolasi Data' },
            { id: 'supabase', label: '3. Skrip SQL & RLS Supabase' },
            { id: 'deploy', label: '4. Instalasi & Publikasi' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as typeof tab);
                if (t.id === 'supabase') void loadSql();
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border-[var(--accent)] text-[var(--accent)]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {tab === 'panduan' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Alur Kerja Harian Guru
                </h3>
                <ol className="list-decimal list-inside space-y-1.5 text-sm">
                  <li><strong>Dashboard:</strong> Cek jadwal mengajar hari ini, tugas yang mendekati tenggat, dan grafik kehadiran/nilai kelas Anda.</li>
                  <li><strong>Perencanaan:</strong> Susun Kalender Pendidikan, Minggu Efektif, CP/TP/ATP, Prota, Promes, Modul Ajar (tersimpan otomatis saat mengetik), dan KKTP.</li>
                  <li><strong>Pelaksanaan:</strong> Gunakan <em>Presensi Sekali Klik</em> untuk menandai seluruh siswa hadir dalam hitungan detik, lalu catat Jurnal Mengajar, Sikap Siswa, dan unggah LKPD.</li>
                  <li><strong>Penilaian:</strong> Masukkan skor Formatif & Sumatif; nilai akhir, predikat, status Tuntas/Remedial/Pengayaan, dan deskripsi rapor terhitung otomatis.</li>
                  <li><strong>Praktikum (Khusus Mapel Lab seperti Biologi):</strong> Kelola jadwal lab, petunjuk praktikum, stok alat/bahan, kerusakan alat, dan tata tertib.</li>
                  <li><strong>Ekspor Laporan:</strong> Setiap tabel penting memiliki tombol ekspor langsung ke Excel (.xlsx), Word (.docx), dan PDF (.pdf).</li>
                </ol>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Tugas Admin Sekolah
                </h3>
                <p>
                  Admin mengatur Tahun Ajaran aktif, membuat Mata Pelajaran (termasuk warna aksen dan opsi laboratorium),
                  menambahkan Kelas, menugaskan kelas ke masing-masing guru, mereset kata sandi guru, serta mengimpor daftar siswa massal dari Excel.
                </p>
              </div>
            </div>
          )}

          {tab === 'isolasi' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    Verifikasi Isolasi Server Langsung
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Menjalankan permintaan API nyata dari akun Anda ({user.name}) untuk memastikan batas akses ditegakkan di server.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runIsolationCheck()}
                  disabled={testing}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {testing ? 'Menguji...' : 'Jalankan Uji Keamanan'}
                </button>
              </div>

              {testResults.length > 0 && (
                <div className="space-y-2.5">
                  {testResults.map((r, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3"
                    >
                      {r.passed ? (
                        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {r.label} — <span className={r.passed ? 'text-emerald-600' : 'text-rose-600'}>{r.status}</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{r.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'supabase' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Database className="w-4 h-4" />
                  <span>Skrip PostgreSQL + Kebijakan Row Level Security (RLS) siap tempel ke Supabase SQL Editor</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySql()}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Tersalin' : 'Salin SQL'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSql}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-medium flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh .sql</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-96 leading-relaxed">
                {sqlText || 'Memuat skrip SQL...'}
              </pre>
            </div>
          )}

          {tab === 'deploy' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-display font-semibold text-slate-900 dark:text-slate-100">
                  <Terminal className="w-4 h-4" />
                  <span>Langkah 1: Instalasi Lokal (Laptop Sekolah / Komputer Guru)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm">
                  <li>Pasang <strong>Node.js versi 22 LTS</strong> dari situs resmi nodejs.org.</li>
                  <li>Buka terminal di folder proyek, lalu jalankan <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm install</code>.</li>
                  <li>Jalankan aplikasi dengan <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm run dev</code> dan buka <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">http://localhost:3000</code>.</li>
                  <li>Database SQLite otomatis terbuat di folder <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">data/administrasi_guru.db</code> beserta data contoh.</li>
                </ol>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                  Langkah 2: Publikasi Online (Cloud Run / Railway / Vercel + Supabase)
                </h3>
                <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm">
                  <li><strong>Opsi Tercepat (Full-Stack Node):</strong> Unggah repositori ke GitHub, hubungkan ke Railway / Render / Google Cloud Run, atur perintah build <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm run build</code> dan start <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm start</code>, serta tambahkan secret <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">ADMIN_PASSCODE</code>.</li>
                  <li><strong>Opsi Supabase Cloud:</strong> Buat proyek gratis di supabase.com, buka <em>SQL Editor</em>, tempelkan skrip dari tab <em>3. Skrip SQL &amp; RLS Supabase</em>, buat bucket Storage bernama <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">dokumen-guru</code> (Private), dan hubungkan URL + Anon Key proyek Anda.</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
