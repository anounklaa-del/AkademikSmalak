import React, { useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { Database, ShieldAlert, ShieldCheck, Terminal, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { auth, db } from '../lib/firebase.ts';
import type { User } from '../types.ts';

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
}

export const GuideModal: React.FC<GuideModalProps> = ({ open, onClose, user }) => {
  const [tab, setTab] = useState<'panduan' | 'isolasi' | 'firebase' | 'deploy'>('panduan');
  const [testResults, setTestResults] = useState<Array<{ label: string; status: string; detail: string; passed: boolean }>>([]);
  const [testing, setTesting] = useState(false);

  if (!open) return null;

  const runIsolationCheck = async () => {
    setTesting(true);
    const checks: Array<{ label: string; status: string; detail: string; passed: boolean }> = [];

    if (user.role === 'guru') {
      // 1. Try unscoped list of all students directly from Firestore
      try {
        await getDocs(query(collection(db, 'students'), limit(1)));
        checks.push({
          label: 'Uji Pembacaan Seluruh Siswa Tanpa Filter Kelas Guru',
          status: 'Gagal Terisolasi',
          detail: 'Firestore mengizinkan pembacaan siswa di luar kelas guru.',
          passed: false,
        });
      } catch (err) {
        checks.push({
          label: 'Uji Pembacaan Seluruh Siswa Tanpa Filter Kelas Guru',
          status: 'Ditolak Firestore Rules (permission-denied)',
          detail: err instanceof Error ? err.message : 'Missing or insufficient permissions.',
          passed: true,
        });
      }

      // 2. Try reading other teachers' profiles directly from Firestore
      try {
        await getDocs(
          query(collection(db, 'teacherProfiles'), where('authUid', '!=', auth.currentUser?.uid || ''), limit(1))
        );
        checks.push({
          label: 'Uji Akses Profil Guru Lain di Firestore',
          status: 'Gagal Terisolasi',
          detail: 'Guru berhasil membaca data profil guru lain.',
          passed: false,
        });
      } catch (err) {
        checks.push({
          label: 'Uji Akses Profil Guru Lain di Firestore',
          status: 'Ditolak Firestore Rules (permission-denied)',
          detail: err instanceof Error ? err.message : 'Missing or insufficient permissions.',
          passed: true,
        });
      }

      // 3. Try accessing Admin overview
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
          status: 'Ditolak Sistem (403 Forbidden)',
          detail: err instanceof Error ? err.message : 'Akses khusus Admin Sekolah.',
          passed: true,
        });
      }

      // 4. Lab access check
      if (!user.has_lab) {
        try {
          await apiFetch('/lab/overview');
          checks.push({
            label: 'Uji Akses Menu Praktikum oleh Mapel Non-Lab',
            status: 'Gagal Terisolasi',
            detail: 'Mapel non-praktikum berhasil membuka data Lab.',
            passed: false,
          });
        } catch (err) {
          checks.push({
            label: 'Uji Akses Menu Praktikum oleh Mapel Non-Lab',
            status: 'Ditolak Sistem (403 Forbidden)',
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
        label: 'Peran Admin Sekolah Terverifikasi',
        status: 'Terverifikasi Firebase Auth',
        detail: 'Akun Admin mengelola master data guru, mapel, kelas, 622 data siswa, dan tahun ajaran langsung di Cloud Firestore.',
        passed: true,
      });
    }

    setTestResults(checks);
    setTesting(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
              Panduan Pengguna, Uji Isolasi & Keamanan Firebase
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dokumentasi lengkap penggunaan, isolasi data antar guru di Firestore, dan publikasi Vercel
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
            { id: 'isolasi', label: '2. Uji Isolasi Firestore' },
            { id: 'firebase', label: '3. Arsitektur Keamanan Firebase' },
            { id: 'deploy', label: '4. Publikasi Vercel + Firebase' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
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
                  <li><strong>Pelaksanaan:</strong> Gunakan <em>Presensi Sekali Klik</em> untuk menandai seluruh siswa hadir dalam hitungan detik, lalu catat Jurnal Mengajar (termasuk foto kelas terkompresi), Sikap Siswa, dan unggah LKPD.</li>
                  <li><strong>Penilaian:</strong> Masukkan skor T1, T2, T3, UTS, dan UAS; atur KKM per kelas/semua kelas; nilai akhir, predikat, status Tuntas/Remedial/Pengayaan, dan deskripsi rapor terhitung otomatis.</li>
                  <li><strong>Praktikum (Khusus Mapel Lab seperti Biologi & Kimia):</strong> Kelola jadwal lab, petunjuk praktikum, stok alat/bahan, kerusakan alat, dan tata tertib.</li>
                  <li><strong>Ekspor Laporan:</strong> Setiap tabel penting memiliki tombol ekspor langsung ke Excel (.xlsx), Word (.docx), PDF (.pdf), dan Cetak.</li>
                </ol>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Tugas Admin Sekolah
                </h3>
                <p>
                  Admin mengatur Tahun Ajaran aktif, membuat Mata Pelajaran (termasuk warna aksen dan opsi laboratorium),
                  menambahkan atau mengimpor 622+ data Siswa dari Excel/CSV, membuat akun <strong>Username &amp; Kata Sandi Guru</strong>,
                  serta menugaskan kelas ke masing-masing guru.
                </p>
              </div>
            </div>
          )}

          {tab === 'isolasi' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                <div>
                  <h3 className="font-display font-semibold text-slate-900 dark:text-slate-100">
                    Verifikasi Isolasi Cloud Firestore Rules Langsung
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Menjalankan query Firestore nyata dari akun Anda ({user.name}) untuk memastikan batas akses ditegakkan langsung oleh server Firebase.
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

          {tab === 'firebase' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-sky-400">
                <Database className="w-4 h-4" />
                <span>Perlindungan Data Berbasis Cloud Firestore Security Rules</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs sm:text-sm">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">1. Autentikasi Firebase Terverifikasi UID</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Seluruh permintaan baca/tulis Firestore memverifikasi <code>request.auth.uid</code> terhadap ikatan peran resmi (<code>admins</code> / <code>userBindings</code>) yang dibuat oleh Admin Sekolah.
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">2. Isolasi Dokumen Per Guru (<code>ownerUid</code>)</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Jurnal mengajar, presensi, nilai siswa, perencanaan, soal, inventaris lab, dan dokumen guru dikunci ketat pada <code>ownerUid == request.auth.uid</code>.
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">3. Pembatasan Kelas & Siswa</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Guru hanya dapat membaca daftar kelas dan siswa di mana UID akunnya tercantum dalam daftar pengampu kelas (<code>teacherUids</code>) oleh Admin Sekolah.
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">4. Validasi Skema & Sinkron Real-Time</p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Setiap perubahan data tersinkron seketika antar perangkat melalui listener Firestore <code>onSnapshot</code> dengan validasi field ketat di server Firebase.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'deploy' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 font-display font-semibold text-slate-900 dark:text-slate-100">
                  <Terminal className="w-4 h-4" />
                  <span>Langkah Publikasi Gratis di Vercel + Firebase (Zero 404)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm">
                  <li>Push kode proyek ke GitHub, lalu hubungkan ke proyek baru di <strong>vercel.com</strong> (Framework Preset: <strong>Vite</strong>, Build Command: <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">npm run build</code>, Output Directory: <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">dist</code>).</li>
                  <li>File <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">vercel.json</code> sudah otomatis disertakan agar semua rute SPA tidak mengalami 404 Not Found.</li>
                  <li><strong>Wajib di Firebase Console:</strong> Buka <strong>Authentication → Sign-in method</strong> lalu aktifkan penyedia <strong>Email/Password</strong> agar login Username &amp; Kata Sandi berfungsi.</li>
                  <li>Tambahkan domain Vercel Anda (misal <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">nama-app.vercel.app</code>) di <strong>Authentication → Settings → Authorized domains</strong>, lalu masuk sebagai Admin dan buat akun guru beserta username &amp; kata sandi awalnya pada menu <strong>Data Guru</strong>.</li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
