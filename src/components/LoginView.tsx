import React, { useState } from 'react';
import { Eye, EyeOff, FileDown, KeyRound, Lock, Moon, ShieldCheck, Sun, User as UserIcon, UserPlus } from 'lucide-react';
import { setAuthToken } from '../lib/api.ts';
import {
  setupFirstAdminAccount,
  signInWithGooglePopup,
  signInWithUsernameAndPassword,
} from '../lib/firebaseApi.ts';
import type { AcademicYear, ClassItem, User } from '../types.ts';
import { SchoolEmblem } from './AppIllustrations.tsx';

interface LoginViewProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onLoginSuccess: (payload: {
    token: string;
    user: User;
    activeYear?: AcademicYear;
    classes: ClassItem[];
  }) => void;
  sessionMessage?: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({
  darkMode,
  onToggleDark,
  onLoginSuccess,
  sessionMessage,
}) => {
  const [mode, setMode] = useState<'login' | 'first-admin'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run admin setup fields
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminName, setAdminName] = useState('Admin SMA Negeri 1 Alalak');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage || null);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await signInWithUsernameAndPassword(username, password);
      setAuthToken(data.token);
      onLoginSuccess(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke portal sekolah.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword.length < 8) {
      setError('Kata sandi Admin minimal 8 karakter.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setLoading(true);
    try {
      const data = await setupFirstAdminAccount({
        username: adminUsername,
        name: adminName,
        password: adminPassword,
      });
      setAuthToken(data.token);
      onLoginSuccess(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktivasi akun Admin.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await signInWithGooglePopup();
      setAuthToken(data.token);
      onLoginSuccess(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Royal Blue Header Bar matching school theme */}
      <header className="w-full bg-[#0B4EA6] dark:bg-[#0A3472] text-white shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SchoolEmblem className="w-10 h-10 shrink-0" />
            <div>
              <span className="font-display font-bold text-base sm:text-lg tracking-tight block leading-tight">
                Administrasi Guru
              </span>
              <span className="text-[11px] text-sky-100/85 block">SMA Negeri 1 Alalak</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/Panduan_Penggunaan_Administrasi_Guru_SMAN1Alalak.pdf"
              download="Panduan_Penggunaan_Administrasi_Guru_SMAN1Alalak.pdf"
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Panduan (PDF)</span>
              <span className="sm:hidden">Panduan</span>
            </a>
            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors flex items-center gap-2 whitespace-nowrap"
              aria-label="Ubah mode tampilan"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-blue-700 dark:text-sky-400">
              Tahun Ajaran 2026/2027 · Semester Ganjil
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-balance leading-tight">
              Sistem Administrasi Guru Terpadu
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              “Bersama Meningkatkan Mutu Pendidikan” — kelola perencanaan pembelajaran, presensi sekali klik,
              jurnal mengajar, penilaian otomatis, dan praktikum dalam satu ruang kerja cloud yang tersinkron real-time.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <h2 className="font-display font-semibold text-sm">Akses Portal Sekolah (Username & Kata Sandi)</h2>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span>Masuk menggunakan <strong>Username</strong> dan <strong>Kata Sandi</strong> yang telah dibuat oleh Admin Sekolah pada menu Data Guru.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                <span>Setelah masuk, guru dapat mengganti kata sandi secara mandiri melalui menu Pengaturan kapan saja.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                <span>Setiap akun dilindungi Firebase Authentication & Firestore Security Rules sehingga data antar guru terisolasi ketat.</span>
              </li>
            </ul>
          </div>
        </section>

        <section className="lg:col-span-6 lg:pl-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 max-w-md mx-auto lg:ml-auto lg:mr-0 shadow-xs space-y-5">
            <div className="text-center space-y-2">
              <div className="flex justify-center">
                <SchoolEmblem className="w-14 h-14" />
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                {mode === 'login' ? 'Masuk ke Akun Anda' : 'Aktivasi Akun Admin Pertama'}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {mode === 'login'
                  ? 'Masukkan username (atau email terdaftar) dan kata sandi Anda.'
                  : 'Buat akun Admin utama untuk menginisialisasi data sekolah dan 622 siswa.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-700 dark:text-red-300 leading-relaxed"
              >
                {error}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Username atau Email
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="contoh: admin atau budi.biologi"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0D6EFD] hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-60 transition-colors flex items-center justify-center gap-2 shadow-xs"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{loading ? 'Memeriksa Akun...' : 'Masuk ke Portal'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSetupFirstAdmin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Username Admin
                  </label>
                  <input
                    type="text"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="admin"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Tampilan Admin
                  </label>
                  <input
                    type="text"
                    required
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Admin SMA Negeri 1 Alalak"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Kata Sandi (min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Ulangi Kata Sandi
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang kata sandi"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{loading ? 'Menyiapkan Portal & 622 Siswa...' : 'Buat Akun Admin & Masuk'}</span>
                </button>
              </form>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setError(null);
                  setMode((m) => (m === 'login' ? 'first-admin' : 'login'));
                }}
                className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
              >
                {mode === 'login'
                  ? 'Baru pertama kali deploy? Aktivasi Akun Admin Pertama'
                  : 'Sudah punya akun? Kembali ke form masuk'}
              </button>

              <div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGoogleLogin()}
                  className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline"
                >
                  Admin sudah aktif via Google? Masuk dengan Google
                </button>
              </div>

              <div className="pt-1">
                <a
                  href="/Panduan_Penggunaan_Administrasi_Guru_SMAN1Alalak.pdf"
                  download="Panduan_Penggunaan_Administrasi_Guru_SMAN1Alalak.pdf"
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors inline-flex items-center justify-center gap-2"
                >
                  <FileDown className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
                  <span>Unduh Panduan Penggunaan Aplikasi (PDF)</span>
                </a>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed text-center">
              Demi keamanan data siswa, sesi akan keluar otomatis bila tidak ada aktivitas selama 15 menit.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
