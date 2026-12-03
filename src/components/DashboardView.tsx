import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FlaskConical,
  GraduationCap,
  Megaphone,
  PauseCircle,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, printDocument } from '../lib/exportUtils.ts';
import type { DashboardData, User } from '../types.ts';
import {
  BooksAndPencilsIllustration,
  HeroTeachersIllustration,
  SchoolBuildingIllustration,
} from './AppIllustrations.tsx';
import { ExportButtons } from './ExportButtons.tsx';

interface DashboardViewProps {
  user: User;
  onNavigate: (tab: string, subTab?: string, classId?: number) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ user, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attFilter, setAttFilter] = useState<'all' | number>('all');

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiFetch<DashboardData>('/dashboard');
        setData(res);
        setError(null);
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat dashboard.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchDashboard(false);
  }, [user.id, fetchDashboard]);

  useRealtimeRefresh(['dashboard', 'all'], () => {
    void fetchDashboard(true);
  });

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-40 rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
        {error || 'Data dashboard tidak tersedia.'}
      </div>
    );
  }

  const schoolTagline =
    user.role === 'admin'
      ? `Portal Admin Sekolah · Tahun Ajaran ${data.activeYear?.name || '2026/2027'}`
      : `Mata Pelajaran ${user.subject_name} · Semester ${data.activeYear?.semester || 'Ganjil'} ${data.activeYear?.name || ''}`;

  // Admin Dashboard matching the exact visual hierarchy of the attached mockup
  if (data.role === 'admin') {
    const c = data.counts!;
    const activePct = c.teachers > 0 ? 100 : 0;

    return (
      <div className="space-y-5">
        {/* Welcome Hero Banner */}
        <section className="relative overflow-hidden rounded-2xl border border-sky-200/80 dark:border-slate-800 bg-gradient-to-r from-sky-100 via-blue-50 to-sky-200 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 px-5 sm:px-8 py-5 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="hidden xl:block shrink-0 -mb-5">
            <HeroTeachersIllustration className="w-52 h-36" />
          </div>
          <div className="flex-1 text-center md:text-left space-y-1.5 z-10">
            <h1 className="font-display text-xl sm:text-2xl lg:text-[26px] font-bold text-slate-900 dark:text-white leading-snug text-balance">
              Selamat Datang di Sistem Administrasi Guru
            </h1>
            <p className="font-display font-semibold text-sm sm:text-base text-blue-800 dark:text-sky-300">
              {schoolTagline}
            </p>
            <p className="text-xs sm:text-sm italic text-slate-600 dark:text-slate-300">
              “Bersama Meningkatkan Mutu Pendidikan”
            </p>
          </div>
          <div className="hidden md:block shrink-0 -mr-4 -mb-5">
            <SchoolBuildingIllustration className="w-56 h-36" />
          </div>
        </section>

        {/* 4 Vivid Colored KPI Stat Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-blue-100">Total Guru</p>
                <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">{c.teachers}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-blue-50 hover:text-white flex items-center justify-between"
            >
              <span>Lihat Detail</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <CalendarCheck className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-emerald-50">Mata Pelajaran</p>
                <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">{c.subjects}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin-mapel')}
              className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-emerald-50 hover:text-white flex items-center justify-between"
            >
              <span>Lihat Detail</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <PauseCircle className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-amber-50">Total Kelas</p>
                <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">{c.classes}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin-siswa')}
              className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-amber-50 hover:text-white flex items-center justify-between"
            >
              <span>Lihat Detail</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <GraduationCap className="w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-medium text-violet-100">Total Siswa</p>
                <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">{c.students}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('admin-siswa')}
              className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-violet-50 hover:text-white flex items-center justify-between"
            >
              <span>Lihat Detail</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Bottom 3-Column Row */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h2 className="font-display font-semibold text-base mb-4">Status Akun Sekolah</h2>
            <div className="flex items-center justify-center gap-6 py-2">
              <div className="relative w-32 h-32">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle cx="60" cy="60" r="46" stroke="#E2E8F0" className="dark:stroke-slate-800" strokeWidth="14" fill="none" />
                  <circle
                    cx="60"
                    cy="60"
                    r="46"
                    stroke="#0D6EFD"
                    strokeWidth="14"
                    strokeDasharray={`${(activePct / 100) * 289} 289`}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center font-display font-bold text-xl tabular-nums">
                  {activePct}%
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-300">Guru Aktif</span>
                  <span className="font-mono font-bold tabular-nums">{c.teachers}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-300">Kelas Aktif</span>
                  <span className="font-mono font-bold tabular-nums">{c.classes}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-300">Siswa Terdata</span>
                  <span className="font-mono font-bold tabular-nums">{c.students}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display font-semibold text-base flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-blue-600" />
                <span>Akses Cepat Admin</span>
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Kelola →
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 flex items-center justify-between"
              >
                <span>Tambah / Reset Akun Guru</span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin-siswa')}
                className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 flex items-center justify-between"
              >
                <span>Impor Daftar Siswa Excel</span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('admin-tahun')}
                className="w-full py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-2 flex items-center justify-between"
              >
                <span>Atur Mapel & Tahun Ajaran</span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-2xl border border-sky-200/80 dark:border-slate-800 bg-gradient-to-br from-sky-100 via-blue-50 to-sky-200 dark:from-slate-900 dark:to-slate-800 p-5 flex items-center justify-between gap-3">
            <BooksAndPencilsIllustration className="w-28 h-28 shrink-0" />
            <div className="text-right space-y-1">
              <p className="font-display font-bold text-xl text-blue-950 dark:text-white leading-tight">
                Guru Hebat
              </p>
              <p className="font-display font-bold text-lg text-blue-800 dark:text-sky-300 leading-tight">
                Pendidikan Berkualitas
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // Teacher Dashboard matching the exact visual hierarchy of the attached mockup
  const m = data.metrics!;
  const attClasses = data.attendanceByClass || [];
  const gradeClasses = data.gradesByClass || [];
  const pendingTasks = data.pendingTasks || [];
  const todaySchedules = data.todaySchedules || [];

  const filteredAtt =
    attFilter === 'all' ? attClasses : attClasses.filter((a) => a.class_id === attFilter);
  const sumHadir = filteredAtt.reduce((s, r) => s + Number(r.hadir || 0), 0);
  const sumIzin = filteredAtt.reduce((s, r) => s + Number(r.izin || 0), 0);
  const sumSakit = filteredAtt.reduce((s, r) => s + Number(r.sakit || 0), 0);
  const sumAlpa = filteredAtt.reduce((s, r) => s + Number(r.alpa || 0), 0);
  const sumTotal = sumHadir + sumIzin + sumSakit + sumAlpa;
  const donutPct = sumTotal > 0 ? Math.round((sumHadir / sumTotal) * 1000) / 10 : m.attendanceRate;

  const circumference = 2 * Math.PI * 46; // ~289
  const hadirArc = sumTotal > 0 ? (sumHadir / sumTotal) * circumference : circumference;
  const izinArc = sumTotal > 0 ? (sumIzin / sumTotal) * circumference : 0;
  const sakitArc = sumTotal > 0 ? (sumSakit / sumTotal) * circumference : 0;

  return (
    <div className="space-y-5">
      {/* 1. Welcome Hero Banner (Matches top banner of mockup) */}
      <section className="relative overflow-hidden rounded-2xl border border-sky-200/80 dark:border-slate-800 bg-gradient-to-r from-sky-100 via-blue-50 to-sky-200 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 px-5 sm:px-8 py-5 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="hidden xl:block shrink-0 -mb-5">
          <HeroTeachersIllustration className="w-52 h-36" />
        </div>
        <div className="flex-1 text-center md:text-left space-y-1.5 z-10">
          <h1 className="font-display text-xl sm:text-2xl lg:text-[26px] font-bold text-slate-900 dark:text-white leading-snug text-balance">
            Selamat Datang di Sistem Administrasi Guru
          </h1>
          <p className="font-display font-semibold text-sm sm:text-base text-blue-800 dark:text-sky-300">
            {user.name} · {schoolTagline}
          </p>
          <p className="text-xs sm:text-sm italic text-slate-600 dark:text-slate-300">
            “Bersama Meningkatkan Mutu Pendidikan”
          </p>
        </div>
        <div className="hidden md:block shrink-0 -mr-4 -mb-5">
          <SchoolBuildingIllustration className="w-56 h-36" />
        </div>
      </section>

      {/* 2. 4 Vivid Colored KPI Stat Cards (Blue, Emerald, Amber, Purple — 2x2 on mobile, 4-col on desktop) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Card 1: Blue */}
        <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-blue-100 truncate">Total Siswa</p>
              <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">
                {m.totalStudents}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pelaksanaan', 'presensi')}
            className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-blue-50 hover:text-white flex items-center justify-between"
          >
            <span>Lihat Detail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 2: Emerald */}
        <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <CalendarCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-emerald-50 truncate">Jadwal Hari Ini</p>
              <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">
                {m.todayScheduleCount}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pelaksanaan', 'jadwal')}
            className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-emerald-50 hover:text-white flex items-center justify-between"
          >
            <span>Lihat Detail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 3: Amber */}
        <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-amber-50 truncate">Tugas Belum Selesai</p>
              <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">
                {pendingTasks.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('perencanaan', 'modul')}
            className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-amber-50 hover:text-white flex items-center justify-between"
          >
            <span>Lihat Detail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Card 4: Purple */}
        <div className="rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-violet-100 truncate">Rata-rata Nilai</p>
              <p className="font-display text-2xl sm:text-3xl font-bold tabular-nums">
                {m.overallAvgScore}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('penilaian')}
            className="mt-4 pt-2.5 border-t border-white/20 text-xs font-semibold text-violet-50 hover:text-white flex items-center justify-between"
          >
            <span>Lihat Detail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* 3. Middle 3-Column Row: Donut Attendance Chart + Aktivitas/Jadwal + Guru Hebat Promo Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Donut Chart Card (Statistik Kehadiran Siswa) */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Statistik Kehadiran Siswa
            </h2>
            <select
              value={attFilter}
              onChange={(e) => setAttFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              aria-label="Filter kelas statistik kehadiran"
              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium"
            >
              <option value="all">Semua Kelas</option>
              {attClasses.map((c) => (
                <option key={c.class_id} value={c.class_id}>
                  {c.class_name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-around gap-4 py-2">
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" role="img" aria-label="Diagram donat kehadiran">
                <circle cx="60" cy="60" r="46" stroke="#E2E8F0" className="dark:stroke-slate-800" strokeWidth="14" fill="none" />
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  stroke="#0D6EFD"
                  strokeWidth="14"
                  strokeDasharray={`${hadirArc} ${circumference}`}
                  fill="none"
                />
                {izinArc > 0 && (
                  <circle
                    cx="60"
                    cy="60"
                    r="46"
                    stroke="#84CC16"
                    strokeWidth="14"
                    strokeDasharray={`${izinArc} ${circumference}`}
                    strokeDashoffset={-hadirArc}
                    fill="none"
                  />
                )}
                {sakitArc > 0 && (
                  <circle
                    cx="60"
                    cy="60"
                    r="46"
                    stroke="#F97316"
                    strokeWidth="14"
                    strokeDasharray={`${sakitArc} ${circumference}`}
                    strokeDashoffset={-(hadirArc + izinArc)}
                    fill="none"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex items-center justify-center font-display font-bold text-xl text-slate-900 dark:text-slate-100 tabular-nums">
                {donutPct}%
              </div>
            </div>

            <div className="space-y-2.5 text-xs flex-1 max-w-[140px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                  Hadir
                </span>
                <span className="font-mono font-bold tabular-nums">{sumHadir}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-lime-500 shrink-0" />
                  Izin
                </span>
                <span className="font-mono font-bold tabular-nums">{sumIzin}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shrink-0" />
                  Sakit
                </span>
                <span className="font-mono font-bold tabular-nums">{sumSakit}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 shrink-0" />
                  Alpa
                </span>
                <span className="font-mono font-bold tabular-nums">{sumAlpa}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Middle Card: Aktivitas, Jadwal Hari Ini & Tugas Belum Selesai */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-semibold text-base flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-blue-600" />
              <span>Jadwal & Tugas Terbaru</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('pelaksanaan', 'presensi')}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Lihat Semua →
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {todaySchedules.slice(0, 2).map((sch) => (
              <div key={`sch-${sch.id}`} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono text-slate-500">
                      Hari ini, {sch.start_time} – {sch.end_time}
                    </p>
                    <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      Mengajar <strong>{sch.class_name}</strong> ({sch.room})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('pelaksanaan', 'presensi', sch.class_id)}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  Presensi
                </button>
              </div>
            ))}

            {pendingTasks.slice(0, 2).map((task) => (
              <div key={task.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500">
                      {task.category} · {task.status} {task.due_date ? `· ${task.due_date}` : ''}
                    </p>
                    <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {task.title}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(task.module)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  Buka
                </button>
              </div>
            ))}

            {todaySchedules.length === 0 && pendingTasks.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-500">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1" />
                Semua jadwal dan tugas hari ini sudah lengkap.
              </div>
            )}
          </div>
        </div>

        {/* Right Card: "Guru Hebat Pendidikan Berkualitas" Graphic + Completeness */}
        <div className="lg:col-span-4 rounded-2xl border border-sky-200/80 dark:border-slate-800 bg-gradient-to-br from-sky-100 via-blue-50 to-sky-200 dark:from-slate-900 dark:to-slate-800 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <BooksAndPencilsIllustration className="w-28 h-28 shrink-0" />
            <div className="text-right space-y-1">
              <p className="font-display font-bold text-xl text-blue-950 dark:text-white leading-tight">
                Guru Hebat
              </p>
              <p className="font-display font-bold text-lg text-blue-800 dark:text-sky-300 leading-tight">
                Pendidikan Berkualitas
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                Kelengkapan Berkas: <strong className="font-mono">{m.overallCompleteness}%</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-sky-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => onNavigate('pelaksanaan', 'jurnal')}
              className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Isi Jurnal</span>
            </button>
            {user.has_lab && (
              <button
                type="button"
                onClick={() => onNavigate('praktikum')}
                className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <FlaskConical className="w-3.5 h-3.5 text-emerald-600" />
                <span>Jadwal Lab</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4. Grade Bar Chart & Class Mastery Summary */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display font-semibold text-base">Grafik Nilai & Ketuntasan Per Kelas</h2>
            <p className="text-xs text-slate-500">Perbandingan rata-rata nilai kelas terhadap KKM</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <ExportButtons
              compact
              onPrint={() =>
                printDocument({
                  title: `Ringkasan Nilai & Ketuntasan Per Kelas — ${user.subject_name}`,
                  subtitle: `Guru: ${user.name}`,
                  headers: ['Kelas', 'Rata-rata', 'Pengayaan', 'Tuntas', 'Remedial'],
                  rows: gradeClasses.map((g) => [g.class_name, Number(g.avg_score || 0), g.pengayaan, g.tuntas, g.remedial]),
                  signer: { role: `Guru ${user.subject_name || 'Mata Pelajaran'}`, name: user.name, nip: user.nip },
                })
              }
              onExcel={() =>
                exportToExcel(
                  'ringkasan_ketuntasan_kelas.xlsx',
                  'Ketuntasan Kelas',
                  ['Kelas', 'Rata-rata', 'Pengayaan', 'Tuntas', 'Remedial'],
                  gradeClasses.map((g) => [g.class_name, Number(g.avg_score || 0), g.pengayaan, g.tuntas, g.remedial]),
                  { title: `Ringkasan Nilai & Ketuntasan Per Kelas — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                )
              }
              onWord={() =>
                void exportToWord(
                  'ringkasan_ketuntasan_kelas.docx',
                  `Ringkasan Nilai & Ketuntasan Per Kelas — ${user.subject_name}`,
                  `Guru: ${user.name}`,
                  ['Kelas', 'Rata-rata', 'Pengayaan', 'Tuntas', 'Remedial'],
                  gradeClasses.map((g) => [g.class_name, Number(g.avg_score || 0), g.pengayaan, g.tuntas, g.remedial]),
                  undefined,
                  { role: `Guru ${user.subject_name || 'Mata Pelajaran'}`, name: user.name, nip: user.nip }
                )
              }
              onPdf={() =>
                exportToPDF(
                  'ringkasan_ketuntasan_kelas.pdf',
                  `Ringkasan Nilai & Ketuntasan Per Kelas — ${user.subject_name}`,
                  `Guru: ${user.name}`,
                  ['Kelas', 'Rata-rata', 'Pengayaan', 'Tuntas', 'Remedial'],
                  gradeClasses.map((g) => [g.class_name, Number(g.avg_score || 0), g.pengayaan, g.tuntas, g.remedial]),
                  { signer: { role: `Guru ${user.subject_name || 'Mata Pelajaran'}`, name: user.name, nip: user.nip } }
                )
              }
            />
            <button
              type="button"
              onClick={() => onNavigate('penilaian')}
              className="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap"
            >
              Kelola Nilai →
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {gradeClasses.map((g) => {
            const avg = Number(g.avg_score || 0);
            return (
              <div
                key={g.class_id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{g.class_name}</span>
                  <span className="font-mono font-bold text-base tabular-nums text-blue-600 dark:text-sky-400">
                    {avg}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, avg)}%`,
                      backgroundColor: avg >= 75 ? '#0D6EFD' : '#F59E0B',
                    }}
                  />
                </div>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Pengayaan: {g.pengayaan} · Tuntas: {g.tuntas} · Remedial: {g.remedial}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
