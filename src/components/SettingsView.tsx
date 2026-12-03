import React, { useState } from 'react';
import { BookOpenCheck, KeyRound, Moon, Settings, ShieldCheck, Sun } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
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
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-sky-400 flex items-center justify-center shrink-0">
          <Settings className="w-6 h-6" />
        </div>
        <div>
          <h1 className="font-display text-xl font-bold">Pengaturan Akun & Keamanan</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kelola tampilan, kata sandi, uji isolasi server, serta dokumentasi Supabase RLS
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Change Password */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            setMsg(null);
            try {
              const res = await apiFetch<{ message: string }>('/auth/change-password', {
                method: 'POST',
                body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
              });
              setMsg(res.message);
              setCurPass('');
              setNewPass('');
            } catch (error) {
              setErr(error instanceof Error ? error.message : 'Gagal mengubah kata sandi.');
            }
          }}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-600" />
            <h2 className="font-display font-semibold text-base">Ubah Kata Sandi</h2>
          </div>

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
            <label className="block text-xs font-medium mb-1">Kata Sandi Saat Ini</label>
            <input
              type="password"
              required
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Kata Sandi Baru (Min. 8 Karakter)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <button
            type="submit"
            className="min-h-[42px] px-5 rounded-xl bg-[#0D6EFD] text-white text-sm font-semibold"
          >
            Simpan Kata Sandi Baru
          </button>
        </form>

        {/* Preferences & Supabase RLS Guide */}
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
              <p><strong>Username:</strong> {user.username || user.email.split('@')[0]}</p>
              <p><strong>Peran:</strong> {user.role === 'admin' ? 'Admin Sekolah' : `Guru ${user.subject_name}`}</p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display font-semibold text-base">Panduan Pemula, Uji Isolasi & Supabase RLS</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Buka panduan lengkap untuk menguji pembatasan akses antar guru secara langsung, menyalin skrip SQL
              Row Level Security (RLS) untuk Supabase, serta melihat langkah instalasi dan publikasi online.
            </p>
            <button
              type="button"
              onClick={onOpenGuide}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-[#0D6EFD] text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <BookOpenCheck className="w-4 h-4" />
              <span>Buka Panduan & Skrip RLS</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
