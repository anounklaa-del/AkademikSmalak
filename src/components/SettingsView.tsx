import React, { useState } from 'react';
import { BookOpenCheck, Check, KeyRound, Lock, Moon, Settings, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  changeCurrentPassword,
  hasPasswordSignInProvider,
  provisionAdminPasswordLogin,
} from '../lib/firebaseApi.ts';
import type { User } from '../types.ts';

interface SettingsViewProps {
  user: User;
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenGuide: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  darkMode,
  onToggleDark,
  onOpenGuide,
}) => {
  const [name, setName] = useState(user.name);
  const [nip, setNip] = useState(user.nip);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  // Admin Google -> Username/Password provisioning state
  const [adminUser, setAdminUser] = useState('admin');
  const [adminPass, setAdminPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [provLoading, setProvLoading] = useState(false);
  const [provMsg, setProvMsg] = useState<string | null>(null);
  const [provErr, setProvErr] = useState<string | null>(null);

  const hasPasswordLogin = hasPasswordSignInProvider();

  const handleSaveAdminProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      await apiFetch('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, nip }),
      });
      setMsg('Profil Admin Sekolah berhasil diperbarui.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr(null);
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwErr('Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setPwLoading(true);
    try {
      await changeCurrentPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg('Kata sandi akun berhasil diperbarui.');
    } catch (error) {
      setPwErr(error instanceof Error ? error.message : 'Gagal mengubah kata sandi.');
    } finally {
      setPwLoading(false);
    }
  };

  const handleProvisionAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvErr(null);
    setProvMsg(null);
    if (adminPass.length < 8) {
      setProvErr('Kata sandi minimal 8 karakter.');
      return;
    }
    if (adminPass !== adminConfirmPass) {
      setProvErr('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    setProvLoading(true);
    try {
      const res = await provisionAdminPasswordLogin({
        username: adminUser,
        password: adminPass,
      });
      setAdminPass('');
      setAdminConfirmPass('');
      setProvMsg(
        `Akses login Admin dengan username "@${res.username}" berhasil dibuat. Anda sekarang dapat keluar dan masuk kembali menggunakan Username & Password.`
      );
    } catch (error) {
      setProvErr(error instanceof Error ? error.message : 'Gagal membuat akses login Admin.');
    } finally {
      setProvLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Settings className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl font-bold">Pengaturan Akun & Keamanan</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kelola profil akun, kata sandi login, preferensi tema, serta uji keamanan Firestore Rules
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left column: Profile + Password Management */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-blue-600" />
              <h2 className="font-display font-semibold text-base">Profil & Informasi Akun</h2>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {hasPasswordLogin ? 'Autentikasi Username & Kata Sandi Aktif' : 'Autentikasi Google Admin Aktif'}
                </p>
                <p className="mt-0.5">
                  Username: <span className="font-mono font-semibold">@{user.username || user.email.split('@')[0]}</span>
                </p>
              </div>
            </div>

            {user.role === 'admin' ? (
              <form onSubmit={handleSaveAdminProfile} className="space-y-3.5">
                {err && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">
                    {err}
                  </div>
                )}
                {msg && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">
                    {msg}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Nama Tampilan Admin</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">NIP / Kode Operator</label>
                  <input
                    type="text"
                    value={nip}
                    onChange={(e) => setNip(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Profil Admin'}
                </button>
              </form>
            ) : (
              <div className="space-y-2.5 text-sm border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="flex justify-between gap-4 py-1">
                  <span className="text-slate-500">Nama Lengkap</span>
                  <span className="font-semibold text-right">{user.name}</span>
                </div>
                <div className="flex justify-between gap-4 py-1">
                  <span className="text-slate-500">Username Login</span>
                  <span className="font-mono text-xs text-right">@{user.username || user.email.split('@')[0]}</span>
                </div>
                <div className="flex justify-between gap-4 py-1">
                  <span className="text-slate-500">NIP</span>
                  <span className="font-mono text-xs text-right">{user.nip || '-'}</span>
                </div>
                <div className="flex justify-between gap-4 py-1">
                  <span className="text-slate-500">Mata Pelajaran</span>
                  <span className="font-semibold text-right">{user.subject_name || '-'}</span>
                </div>
                <p className="text-xs text-slate-400 pt-2">
                  Perubahan data nama, NIP, mapel, atau kelas ampu dilakukan oleh Admin Sekolah melalui menu Data Guru.
                </p>
              </div>
            )}
          </div>

          {hasPasswordLogin ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-blue-600" />
                <h2 className="font-display font-semibold text-base">Ubah Kata Sandi</h2>
              </div>
              <form onSubmit={handleChangePassword} className="space-y-3">
                {pwErr && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">
                    {pwErr}
                  </div>
                )}
                {pwMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">
                    {pwMsg}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Kata Sandi Saat Ini</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kata Sandi Baru (min. 8 karakter)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Konfirmasi Kata Sandi Baru</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pwLoading}
                  className="min-h-[42px] px-5 rounded-xl bg-slate-900 dark:bg-[#0D6EFD] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {pwLoading ? 'Memperbarui...' : 'Perbarui Kata Sandi'}
                </button>
              </form>
            </div>
          ) : user.role === 'admin' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-600" />
                <h2 className="font-display font-semibold text-base">Buat Akses Username & Password Admin</h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Anda saat ini masuk menggunakan Google Admin. Buat kredensial Username & Kata Sandi di bawah ini
                agar Admin dapat langsung masuk menggunakan form Username & Kata Sandi.
              </p>
              <form onSubmit={handleProvisionAdminPassword} className="space-y-3">
                {provErr && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-xs text-red-700 dark:text-red-300">
                    {provErr}
                  </div>
                )}
                {provMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">
                    {provMsg}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Username Admin</label>
                  <input
                    type="text"
                    required
                    value={adminUser}
                    onChange={(e) => setAdminUser(e.target.value.replace(/\s+/g, ''))}
                    placeholder="admin"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Kata Sandi (min. 8 karakter)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminPass}
                    onChange={(e) => setAdminPass(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ulangi Kata Sandi</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminConfirmPass}
                    onChange={(e) => setAdminConfirmPass(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={provLoading}
                  className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {provLoading ? 'Menyimpan...' : 'Simpan Akses Login Admin'}
                </button>
              </form>
            </div>
          ) : null}
        </div>

        {/* Right column: Preferences & Firebase Security Guide */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
            <h2 className="font-display font-semibold text-base">Tampilan & Preferensi</h2>
            <div className="flex items-center justify-between pt-1">
              <div>
                <p className="text-sm font-medium">Mode Tampilan</p>
                <p className="text-xs text-slate-500">Beralih antara mode terang dan mode gelap</p>
              </div>
              <button
                type="button"
                onClick={onToggleDark}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-2"
              >
                {darkMode ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4" />}
                <span>{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
              </button>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 space-y-1">
              <p><strong>Nama Akun:</strong> {user.name}</p>
              <p><strong>Username:</strong> @{user.username || user.email.split('@')[0]}</p>
              <p><strong>Peran:</strong> {user.role === 'admin' ? 'Admin Sekolah' : `Guru ${user.subject_name}`}</p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display font-semibold text-base">Panduan, Uji Isolasi & Keamanan Firebase</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Buka panduan lengkap untuk menguji pembatasan akses Firestore Rules secara langsung antar guru,
              memahami isolasi data cloud, serta melihat langkah konfigurasi Email/Password di Firebase Console & Vercel.
            </p>
            <button
              type="button"
              onClick={onOpenGuide}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-[#0D6EFD] text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <BookOpenCheck className="w-4 h-4" />
              <span>Buka Panduan & Keamanan</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
