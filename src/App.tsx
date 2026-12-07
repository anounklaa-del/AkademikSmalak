import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileText,
  FlaskConical,
  GraduationCap,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  TrendingUp,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, getAuthToken, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import { auth } from './lib/firebase.ts';
import { resolveCurrentUserSession, signOutFirebase } from './lib/firebaseApi.ts';
import { connectRealtime, disconnectRealtime, useRealtimeRefresh } from './lib/realtime.ts';
import type { AcademicYear, ClassItem, DashboardData, PendingTask, User } from './types.ts';
import { LoginView } from './components/LoginView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { PlanningView } from './components/PlanningView.tsx';
import { TeachingView } from './components/TeachingView.tsx';
import { GradingView } from './components/GradingView.tsx';
import { LabView } from './components/LabView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { GuideModal } from './components/GuideModal.tsx';
import { SchoolBuildingIllustration, SchoolEmblem } from './components/AppIllustrations.tsx';

type NavTabId =
  | 'dashboard'
  | 'perencanaan'
  | 'pelaksanaan'
  | 'penilaian'
  | 'kehadiran'
  | 'praktikum'
  | 'dokumen'
  | 'laporan'
  | 'pengaturan'
  | 'admin-guru'
  | 'admin-mapel'
  | 'admin-siswa'
  | 'admin-tahun';

const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const IDLE_WARNING_MS = 14 * 60 * 1000;

function hexToSoftRgba(hex: string, alpha = 0.12): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(13, 110, 253, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('');
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('theme') === 'dark';
  });

  const [authInitializing, setAuthInitializing] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [activeYear, setActiveYear] = useState<AcademicYear | undefined>(undefined);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [activeTab, setActiveTab] = useState<NavTabId>('dashboard');
  const [subTabHint, setSubTabHint] = useState<string | undefined>(undefined);
  const [classIdHint, setClassIdHint] = useState<number | undefined>(undefined);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [sessionMsg, setSessionMsg] = useState<string | null>(null);
  const [showIdleWarning, setShowIdleWarning] = useState(false);
  const [idleCountdown, setIdleCountdown] = useState(60);

  const [showGuide, setShowGuide] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [showMobileProfile, setShowMobileProfile] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [pendingTasks, setPendingTasks] = useState<PendingTask[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const root = document.documentElement;
    const accent = user?.accent_color || '#0D6EFD';
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-soft', hexToSoftRgba(accent, darkMode ? 0.18 : 0.12));
  }, [user?.accent_color, darkMode]);

  const handleLogout = useCallback(async (reason?: string) => {
    try {
      await signOutFirebase();
    } catch {
      // ignore
    }
    disconnectRealtime();
    setAuthToken(null);
    setUser(null);
    setClasses([]);
    setPendingTasks([]);
    setActiveTab('dashboard');
    setShowIdleWarning(false);
    setShowUserMenu(false);
    setShowMobileDrawer(false);
    setShowMobileProfile(false);
    setSessionMsg(reason || null);
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        disconnectRealtime();
        setAuthToken(null);
        setUser(null);
        setClasses([]);
        setPendingTasks([]);
        setAuthInitializing(false);
        return;
      }

      try {
        const session = await resolveCurrentUserSession();
        if (!active) return;
        if (session) {
          setAuthToken(session.token);
          setUser(session.user);
          setActiveYear(session.activeYear);
          setClasses(session.classes);
        } else {
          setAuthToken(null);
          setUser(null);
        }
      } catch {
        if (!active) return;
        setAuthToken(null);
        setUser(null);
      } finally {
        if (active) setAuthInitializing(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      disconnectRealtime();
      return;
    }
    const token = getAuthToken();
    if (!token) return;
    connectRealtime(token, (reason) => {
      void handleLogout(reason);
    });
    return () => {
      disconnectRealtime();
    };
  }, [user?.id, handleLogout]);

  useRealtimeRefresh(['auth', 'dashboard', 'all'], () => {
    if (!user) return;
    apiFetch<{ user: User; activeYear?: AcademicYear; classes: ClassItem[] }>('/auth/me')
      .then((res) => {
        setUser(res.user);
        setActiveYear(res.activeYear);
        setClasses(res.classes);
      })
      .catch(() => {
        // ignore transient refresh failure
      });
    if (user.role === 'guru') {
      apiFetch<DashboardData>('/dashboard')
        .then((res) => setPendingTasks(res.pendingTasks || []))
        .catch(() => {});
    }
  });

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void handleLogout('Sesi Anda telah berakhir. Silakan masuk kembali.');
    });
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  useEffect(() => {
    if (!user) return;
    let lastActivity = Date.now();

    const resetActivity = () => {
      lastActivity = Date.now();
      if (showIdleWarning) setShowIdleWarning(false);
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetActivity, { passive: true }));

    const interval = setInterval(() => {
      const elapsed = Date.now() - lastActivity;
      if (elapsed >= IDLE_TIMEOUT_MS) {
        void handleLogout('Anda keluar otomatis karena tidak ada aktivitas selama 15 menit.');
      } else if (elapsed >= IDLE_WARNING_MS) {
        setShowIdleWarning(true);
        setIdleCountdown(Math.max(1, Math.ceil((IDLE_TIMEOUT_MS - elapsed) / 1000)));
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetActivity));
      clearInterval(interval);
    };
  }, [user, showIdleWarning, handleLogout]);

  useEffect(() => {
    if (!user || user.role !== 'guru') return;
    apiFetch<DashboardData>('/dashboard')
      .then((res) => setPendingTasks(res.pendingTasks || []))
      .catch(() => setPendingTasks([]));
  }, [user?.id, user?.role]);

  const navGroups = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin') {
      return [
        {
          id: 'utama',
          label: 'Utama',
          items: [{ id: 'dashboard' as NavTabId, label: 'Dashboard', icon: Home }],
        },
        {
          id: 'master',
          label: 'Master Data Sekolah',
          items: [
            { id: 'admin-guru' as NavTabId, label: 'Data Guru', icon: Users },
            { id: 'admin-siswa' as NavTabId, label: 'Kelas & Siswa', icon: ClipboardCheck },
            { id: 'admin-mapel' as NavTabId, label: 'Mata Pelajaran', icon: BookOpen },
            { id: 'admin-tahun' as NavTabId, label: 'Tahun Ajaran', icon: CalendarClock },
          ],
        },
        {
          id: 'sistem',
          label: 'Sistem',
          items: [{ id: 'pengaturan' as NavTabId, label: 'Pengaturan', icon: Settings }],
        },
      ];
    }

    const teachingItems: Array<{
      id: NavTabId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [
      { id: 'perencanaan', label: 'Perencanaan', icon: BookOpen },
      { id: 'pelaksanaan', label: 'Administrasi Mengajar', icon: ClipboardCheck },
      { id: 'kehadiran', label: 'Kehadiran & Sikap', icon: Clock },
    ];
    if (user.has_lab) {
      teachingItems.push({ id: 'praktikum', label: 'Praktikum Lab', icon: FlaskConical });
    }

    return [
      {
        id: 'utama',
        label: 'Utama',
        items: [{ id: 'dashboard' as NavTabId, label: 'Dashboard', icon: Home }],
      },
      {
        id: 'mengajar',
        label: 'Kegiatan Mengajar',
        items: teachingItems,
      },
      {
        id: 'evaluasi',
        label: 'Penilaian & Laporan',
        items: [
          { id: 'penilaian' as NavTabId, label: 'Penilaian & Ujian', icon: GraduationCap },
          { id: 'laporan' as NavTabId, label: 'Laporan & Rekap', icon: FileText },
        ],
      },
      {
        id: 'portofolio',
        label: 'Portofolio & Sistem',
        items: [
          { id: 'dokumen' as NavTabId, label: 'Pengembangan Diri', icon: TrendingUp },
          { id: 'pengaturan' as NavTabId, label: 'Pengaturan', icon: Settings },
        ],
      },
    ];
  }, [user]);

  const navItems = useMemo(() => navGroups.flatMap((g) => g.items), [navGroups]);

  const handleNavigate = (tab: string, subTab?: string, classId?: number) => {
    if (tab === 'admin') {
      setActiveTab('admin-guru');
    } else if (tab === 'pelaksanaan' && subTab === 'presensi') {
      setActiveTab('kehadiran');
    } else {
      setActiveTab(tab as NavTabId);
    }
    setSubTabHint(subTab);
    setClassIdHint(classId);
    setShowMobileDrawer(false);
    setShowMobileProfile(false);
    setShowNotif(false);
  };

  if (authInitializing) {
    return (
      <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 flex flex-col items-center justify-center gap-3 p-6 text-slate-600 dark:text-slate-300">
        <SchoolEmblem className="w-14 h-14 animate-pulse" />
        <p className="font-display font-semibold text-sm">Memuat sesi Administrasi Guru...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        sessionMessage={sessionMsg}
        onLoginSuccess={(payload) => {
          setSessionMsg(null);
          setAuthToken(payload.token);
          setUser(payload.user);
          setActiveYear(payload.activeYear);
          setClasses(payload.classes);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F1F5F9] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Deep Navy Left Sidebar matching the reference screenshot */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-gradient-to-b from-[#0A265A] via-[#0B2E6B] to-[#081F4A] text-white z-30 transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        {/* Top Emblem & School Name */}
        <div className="px-4 py-5 flex flex-col items-center text-center gap-2.5">
          <SchoolEmblem className={sidebarCollapsed ? 'w-11 h-11' : 'w-16 h-16'} />
          {!sidebarCollapsed && (
            <p className="font-display font-bold text-sm leading-tight text-white">
              SMA Negeri 1 Alalak
            </p>
          )}
        </div>

        {/* Navigation Links Grouped */}
        <nav className="flex-1 px-3 py-1 space-y-3 overflow-y-auto" aria-label="Menu utama">
          {navGroups.map((group, gIdx) => (
            <div key={group.id} className={gIdx > 0 && sidebarCollapsed ? 'pt-2 border-t border-white/10' : ''}>
              {!sidebarCollapsed && (
                <p className="px-3 pb-1.5 pt-0.5 text-[11px] font-semibold text-sky-200/70">
                  {group.label}
                </p>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={`w-full min-h-[38px] px-3.5 py-2 rounded-lg text-[13px] font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-gradient-to-r from-[#0D6EFD] to-[#2563EB] text-white font-semibold shadow-sm'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom School Building Graphic & Slogan + Logout (Matches attached menu image) */}
        {!sidebarCollapsed ? (
          <div className="mt-auto pt-2 overflow-hidden">
            <div className="relative px-3 pb-2 text-center">
              <div className="rounded-xl overflow-hidden bg-gradient-to-t from-[#081F4A] via-[#0E397E]/70 to-transparent pt-2">
                <SchoolBuildingIllustration className="w-full h-24 opacity-90" />
              </div>
              <p className="text-[11px] italic text-sky-100/90 leading-snug mt-1.5">
                Maju Bersama
                <br />
                Untuk Pendidikan Terbaik
              </p>
            </div>
            <div className="px-3 pb-3 pt-1">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full min-h-[36px] px-3 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Keluar"
              className="w-full min-h-[38px] rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white flex items-center justify-center"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        {/* Royal Blue Top Header Bar */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-gradient-to-r from-[#0B4EA6] to-[#1164CB] dark:from-[#0A3472] dark:to-[#0D4694] text-white px-4 sm:px-6 flex items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden lg:flex w-9 h-9 rounded-lg hover:bg-white/15 items-center justify-center shrink-0"
              aria-label="Perkecil/perluas menu samping"
            >
              <Menu className="w-5 h-5" />
            </button>
            <SchoolEmblem className="w-8 h-8 lg:hidden shrink-0" />
            <div className="min-w-0">
              <p className="font-display font-bold text-sm sm:text-base leading-tight truncate">
                Administrasi Guru
              </p>
              <p className="text-[11px] text-sky-100/90 truncate">
                SMA Negeri 1 Alalak ·{' '}
                {user.role === 'admin' ? activeNavLabel : `${user.subject_name} · ${activeNavLabel}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Ubah tema terang/gelap"
              className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user.role === 'guru' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowNotif((v) => !v);
                    setShowUserMenu(false);
                  }}
                  aria-label="Notifikasi tenggat"
                  className="relative w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center transition-colors"
                >
                  <Bell className="w-5 h-5" />
                  {pendingTasks.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                      {pendingTasks.length}
                    </span>
                  )}
                </button>

                {showNotif && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-4 z-50 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold text-xs">Pengingat Tenggat & Tugas</span>
                      <button
                        type="button"
                        onClick={() => setShowNotif(false)}
                        className="text-xs text-slate-400 hover:text-slate-700"
                      >
                        Tutup
                      </button>
                    </div>
                    {pendingTasks.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">Semua tugas administrasi telah lengkap.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                        {pendingTasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleNavigate(t.module)}
                            className="w-full text-left py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-lg px-1.5"
                          >
                            <p className="text-xs font-medium truncate">{t.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {t.category} · {t.status} {t.due_date ? `· ${t.due_date}` : ''}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setShowUserMenu((v) => !v);
                  setShowNotif(false);
                }}
                className="flex items-center gap-2.5 pl-1.5 pr-2.5 py-1 rounded-xl hover:bg-white/10 transition-colors"
              >
                <div
                  className="w-8 h-8 rounded-full border-2 border-white/70 flex items-center justify-center text-xs font-bold text-white shrink-0"
                  style={{ backgroundColor: user.accent_color }}
                >
                  {getInitials(user.name)}
                </div>
                <div className="text-left leading-tight">
                  <p className="text-xs font-semibold text-white truncate max-w-[150px]">{user.name}</p>
                  <p className="text-[10px] text-sky-100/85">
                    {user.role === 'admin' ? 'Operator / Admin' : `Guru ${user.subject_name}`}
                  </p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-sky-100" />
              </button>

              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1.5 z-50 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false);
                      setShowGuide(true);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Panduan & Keamanan Firebase</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false);
                      handleNavigate('pengaturan');
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Pengaturan & Profil</span>
                  </button>
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="w-full px-3.5 py-2 text-left text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowMobileDrawer(true)}
              className="lg:hidden w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 pb-20 lg:pb-10 space-y-5">
          <div className="lg:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: user.accent_color }}
            >
              {getInitials(user.name)}
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">Selamat Datang,</p>
              <p className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                {user.name}
              </p>
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${user.id}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'dashboard' && (
                <DashboardView user={user} onNavigate={handleNavigate} />
              )}
              {activeTab === 'perencanaan' && user.role === 'guru' && (
                <PlanningView user={user} initialSubTab={subTabHint} />
              )}
              {activeTab === 'pelaksanaan' && user.role === 'guru' && (
                <TeachingView
                  key="pelaksanaan"
                  user={user}
                  classes={classes}
                  initialSubTab={subTabHint || 'jurnal'}
                  initialClassId={classIdHint}
                />
              )}
              {activeTab === 'kehadiran' && user.role === 'guru' && (
                <TeachingView
                  key="kehadiran"
                  user={user}
                  classes={classes}
                  initialSubTab="presensi"
                  initialClassId={classIdHint}
                />
              )}
              {activeTab === 'penilaian' && user.role === 'guru' && (
                <GradingView user={user} classes={classes} />
              )}
              {activeTab === 'praktikum' && user.role === 'guru' && user.has_lab && (
                <LabView user={user} classes={classes} />
              )}
              {activeTab === 'dokumen' && user.role === 'guru' && <DocumentsView user={user} />}
              {activeTab === 'laporan' && user.role === 'guru' && (
                <ReportsView user={user} classes={classes} />
              )}
              {activeTab === 'pengaturan' && (
                <SettingsView
                  user={user}
                  darkMode={darkMode}
                  onToggleDark={() => setDarkMode((d) => !d)}
                  onOpenGuide={() => setShowGuide(true)}
                />
              )}
              {activeTab === 'admin-guru' && user.role === 'admin' && (
                <AdminView key="guru" initialSubTab="guru" />
              )}
              {activeTab === 'admin-mapel' && user.role === 'admin' && (
                <AdminView key="mapel" initialSubTab="mapel" />
              )}
              {activeTab === 'admin-siswa' && user.role === 'admin' && (
                <AdminView key="siswa" initialSubTab="kelassiswa" />
              )}
              {activeTab === 'admin-tahun' && user.role === 'admin' && (
                <AdminView key="tahun" initialSubTab="tahun" />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center"
        aria-label="Navigasi seluler"
      >
        <button
          type="button"
          onClick={() => handleNavigate('dashboard')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'dashboard' ? 'text-blue-600 font-semibold' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Beranda</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMobileDrawer(true)}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab !== 'dashboard' ? 'text-blue-600 font-semibold' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>Menu</span>
        </button>

        <button
          type="button"
          onClick={() => setShowNotif((v) => !v)}
          className="relative h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400"
        >
          <div className="relative">
            <Bell className="w-4 h-4" />
            {pendingTasks.length > 0 && (
              <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-red-600 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                {pendingTasks.length}
              </span>
            )}
          </div>
          <span>Notifikasi</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMobileProfile(true)}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400"
        >
          <UserIcon className="w-4 h-4" />
          <span>Profil</span>
        </button>
      </nav>

      {/* Mobile Full Navigation Drawer */}
      {showMobileDrawer && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end">
          <div className="w-full bg-[#0A265A] text-white rounded-t-3xl p-5 space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <SchoolEmblem className="w-8 h-8" />
                <div>
                  <p className="font-display font-bold text-sm">SMA Negeri 1 Alalak</p>
                  <p className="text-xs text-sky-200">
                    {user.role === 'admin' ? 'Operator / Admin' : `Mapel ${user.subject_name}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileDrawer(false)}
                className="p-2 text-sky-100"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
              {navGroups.map((group) => (
                <div key={group.id} className="space-y-1">
                  <p className="px-3 text-[11px] font-semibold text-sky-200/75">{group.label}</p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigate(item.id)}
                        className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium ${
                          active ? 'bg-[#0D6EFD] text-white font-semibold' : 'text-slate-100 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Profile Sheet */}
      {showMobileProfile && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end">
          <div className="w-full bg-white dark:bg-slate-900 rounded-t-3xl p-5 space-y-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p className="font-semibold text-sm">{user.name}</p>
                <p className="text-xs text-slate-500 font-mono">@{user.username || user.email.split('@')[0]}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileProfile(false)}
                className="p-2 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowMobileProfile(false);
                setShowGuide(true);
              }}
              className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <HelpCircle className="w-4 h-4" />
              <span>Panduan & Keamanan Firebase</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('pengaturan')}
              className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Settings className="w-4 h-4" />
              <span>Pengaturan & Profil</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full min-h-[44px] px-3 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold bg-rose-600 text-white"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      )}

      {/* Idle Auto-Logout Warning Modal */}
      {showIdleWarning && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-6 space-y-4">
            <h3 className="font-display font-bold text-lg">Sesi Akan Berakhir</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tidak ada aktivitas terdeteksi. Anda akan keluar otomatis dalam{' '}
              <span className="font-mono font-bold text-rose-600">{idleCountdown} detik</span>.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowIdleWarning(false)}
                className="flex-1 min-h-[40px] rounded-xl bg-blue-600 text-white text-sm font-semibold"
              >
                Tetap Masuk
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      <GuideModal open={showGuide} onClose={() => setShowGuide(false)} user={user} />
    </div>
  );
}
