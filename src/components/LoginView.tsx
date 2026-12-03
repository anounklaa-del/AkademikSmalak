import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Moon, ShieldCheck, Sun, User as UserIcon } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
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
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage || null);

  const [showReset, setShowReset] = useState(false);
  const [resetUsername, setResetUsername] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const performLogin = async (loginUsername: string, loginPass: string) => {
    setError(null);
    if (!loginUsername.trim() || !loginPass) {
      setError('Mohon masukkan username dan kata sandi Anda.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{
        token: string;
        user: User;
        activeYear?: AcademicYear;
        classes: ClassItem[];
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPass }),
      });
      setAuthToken(data.token);
      onLoginSuccess(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLogin(username, password);
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetErr(null);
    setResetMsg(null);
    setResetBusy(true);
    try {
      const res = await apiFetch<{ message: string; previewResetCode?: string }>('/auth/request-reset', {
        method: 'POST',
        body: JSON.stringify({ username: resetUsername.trim() }),
      });
      setResetMsg(res.message);
      if (res.previewResetCode) setPreviewCode(res.previewResetCode);
      setResetStep('confirm');
    } catch (err) {
      setResetErr(err instanceof Error ? err.message : 'Gagal membuat kode reset.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetErr(null);
    setResetMsg(null);
    setResetBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          username: resetUsername.trim(),
          code: resetCode.trim(),
          newPassword,
        }),
      });
      setResetMsg(res.message);
      setTimeout(() => {
        setShowReset(false);
        setUsername(resetUsername.trim());
        setPassword('');
        setResetStep('request');
        setPreviewCode(null);
        setResetCode('');
        setNewPassword('');
      }, 1200);
    } catch (err) {
      setResetErr(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setResetBusy(false);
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
              jurnal mengajar, penilaian otomatis, dan praktikum dalam satu ruang kerja.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <h2 className="font-display font-semibold text-sm">Akses Portal Sekolah</h2>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                <span>Masuk menggunakan username dan kata sandi resmi yang terdaftar di sistem sekolah.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                <span>Admin Sekolah dapat menambah akun guru, mata pelajaran, serta pembagian kelas melalui menu Data Guru.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                <span>Setiap akun guru terisolasi di server sehingga hanya dapat mengakses kelas dan data miliknya sendiri.</span>
              </li>
            </ul>
          </div>
        </section>

        <section className="lg:col-span-6 lg:pl-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 max-w-md mx-auto lg:ml-auto lg:mr-0 shadow-xs">
            <div className="mb-6">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                Masuk ke Akun Anda
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Masukkan username dan kata sandi akun Anda.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Masukkan username"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Kata Sandi
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetUsername(username);
                      setResetErr(null);
                      setResetMsg(null);
                      setShowReset(true);
                    }}
                    className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                  >
                    Lupa kata sandi?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0D6EFD] hover:bg-blue-700 text-white font-semibold text-sm disabled:opacity-60 transition-colors"
              >
                {loading ? 'Memeriksa Akun...' : 'Masuk ke Ruang Kerja'}
              </button>
            </form>

            <p className="mt-5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Demi keamanan data siswa, sesi akan keluar otomatis bila tidak ada aktivitas selama 15 menit.
            </p>
          </div>
        </section>
      </main>

      {showReset && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-600" />
                <h3 className="font-display font-bold text-lg">Reset Kata Sandi</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowReset(false)}
                className="text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
              >
                Tutup
              </button>
            </div>

            {resetErr && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {resetErr}
              </div>
            )}
            {resetMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
                {resetMsg}
                {previewCode && (
                  <div className="mt-1 font-mono font-semibold">Kode Reset Anda: {previewCode}</div>
                )}
              </div>
            )}

            {resetStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Username Terdaftar</label>
                  <input
                    type="text"
                    required
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    placeholder="Masukkan username"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="w-full min-h-[42px] rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold"
                >
                  {resetBusy ? 'Memproses...' : 'Kirim Kode Reset'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-1">Kode Reset (6 Digit)</label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Masukkan 6 digit kode"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">Kata Sandi Baru (Min. 8 Karakter)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="w-full min-h-[42px] rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold"
                >
                  {resetBusy ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
