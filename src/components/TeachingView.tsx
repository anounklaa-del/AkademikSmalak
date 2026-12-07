import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Camera,
  Check,
  CheckCheck,
  ClipboardCheck,
  Download,
  ExternalLink,
  FolderOpen,
  HeartHandshake,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile, fetchProtectedFileUrl, uploadFileToServer } from '../lib/api.ts';
import { useRealtimeRefresh } from '../lib/realtime.ts';
import { exportToExcel, exportToPDF, exportToWord, prepareEmbeddedImages, printDocument } from '../lib/exportUtils.ts';
import type {
  AttendanceRow,
  AttitudeNote,
  ClassItem,
  JournalActivityType,
  LearningMaterial,
  Student,
  StudentAttendanceRecap,
  TeachingJournal,
  TeachingSchedule,
  User,
} from '../types.ts';
import { ExportButtons } from './ExportButtons.tsx';
import { SectionMenu } from './SectionMenu.tsx';

interface TeachingViewProps {
  user: User;
  classes: ClassItem[];
  initialSubTab?: string;
  initialClassId?: number;
}

type TeachingSubTab = 'jadwal' | 'presensi' | 'jurnal' | 'sikap' | 'lkpd';

const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const JOURNAL_ACTIVITY_OPTIONS: Array<{
  value: JournalActivityType;
  label: string;
  defaultLocation: string;
  badgeClass: string;
}> = [
  {
    value: 'Jurnal Mengajar',
    label: 'Jurnal Mengajar',
    defaultLocation: 'Diskusi & Tanya Jawab',
    badgeClass:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  },
  {
    value: 'Rapat Bulanan',
    label: 'Rapat Bulanan',
    defaultLocation: 'Ruang Rapat / Aula Sekolah',
    badgeClass:
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  },
  {
    value: 'Kegiatan Pelatihan',
    label: 'Kegiatan Pelatihan',
    defaultLocation: 'Lokasi / Penyelenggara Pelatihan',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
  {
    value: 'MGMP',
    label: 'MGMP',
    defaultLocation: 'MGMP Tingkat Sekolah / Wilayah',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  {
    value: 'Dinas Luar',
    label: 'Dinas Luar',
    defaultLocation: 'Instansi / Lokasi Tugas Luar',
    badgeClass:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  },
];

function getJournalBadgeClass(type?: JournalActivityType): string {
  return (
    JOURNAL_ACTIVITY_OPTIONS.find((o) => o.value === (type || 'Jurnal Mengajar'))?.badgeClass ||
    JOURNAL_ACTIVITY_OPTIONS[0].badgeClass
  );
}

const JournalPhotoThumb: React.FC<{
  fileId: number;
  fileName: string;
  title: string;
  onZoom: (url: string) => void;
}> = ({ fileId, fileName, title, onZoom }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    fetchProtectedFileUrl(fileId)
      .then((u) => {
        if (active) {
          objectUrl = u;
          setUrl(u);
        } else {
          URL.revokeObjectURL(u);
        }
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId]);

  if (!url) {
    return (
      <div className="mt-2 h-24 w-36 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
    );
  }

  return (
    <div className="mt-2.5 flex items-end gap-3">
      <button
        type="button"
        onClick={() => onZoom(url)}
        className="group relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
      >
        <img
          src={url}
          alt={`Dokumentasi ${title}`}
          className="h-24 w-36 object-cover transition-transform duration-200 group-hover:scale-105"
        />
        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
          <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
        </span>
      </button>
      <div className="text-xs text-slate-500 space-y-1 min-w-0">
        <p className="truncate max-w-[200px] font-medium text-slate-700 dark:text-slate-300">{fileName}</p>
        <button
          type="button"
          onClick={() => void downloadProtectedFile(fileId, fileName)}
          className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline font-medium"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Unduh Foto</span>
        </button>
      </div>
    </div>
  );
};

export const TeachingView: React.FC<TeachingViewProps> = ({
  user,
  classes,
  initialSubTab,
  initialClassId,
}) => {
  const [subTab, setSubTab] = useState<TeachingSubTab>(
    (initialSubTab as TeachingSubTab) || 'presensi'
  );
  const [schedules, setSchedules] = useState<TeachingSchedule[]>([]);
  const [journals, setJournals] = useState<TeachingJournal[]>([]);
  const [attitudes, setAttitudes] = useState<AttitudeNote[]>([]);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);
  const [recaps, setRecaps] = useState<
    Array<{ date: string; class_id: number; class_name: string; hadir: number; izin: number; sakit: number; alpa: number }>
  >([]);
  const [studentRecaps, setStudentRecaps] = useState<StudentAttendanceRecap[]>([]);
  const [studentRecapSearch, setStudentRecapSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Selected class & date for 1-click attendance
  const [selectedClassId, setSelectedClassId] = useState<number>(
    initialClassId || classes[0]?.id || 0
  );
  const [attDate, setAttDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [attRows, setAttRows] = useState<AttendanceRow[]>([]);
  const [savingAtt, setSavingAtt] = useState(false);
  const [deletingAttKey, setDeletingAttKey] = useState<string | null>(null);
  const [confirmDeleteAttKey, setConfirmDeleteAttKey] = useState<string | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<number | null>(null);
  const attEditorRef = React.useRef<HTMLDivElement | null>(null);
  const loadedAttMapRef = React.useRef<Map<number, { status: AttendanceRow['status']; note: string; is_recorded: number }>>(
    new Map()
  );

  // Schedule form
  const [schClassId, setSchClassId] = useState<number>(classes[0]?.id || 0);
  const [schDay, setSchDay] = useState(1);
  const [schPeriod, setSchPeriod] = useState('Jam ke 1–2');
  const [schStart, setSchStart] = useState('07:15');
  const [schEnd, setSchEnd] = useState('08:45');
  const [schRoom, setSchRoom] = useState('Ruang Kelas');

  // Journal form + Auto-save draft
  const journalDraftKey = `draft_journal_${user.id}`;
  const [jActivityType, setJActivityType] = useState<JournalActivityType>('Jurnal Mengajar');
  const [jTypeFilter, setJTypeFilter] = useState<'Semua' | JournalActivityType>('Semua');
  const [jClassId, setJClassId] = useState<number>(initialClassId || classes[0]?.id || 0);
  const [jDate, setJDate] = useState(new Date().toISOString().slice(0, 10));
  const [jPeriod, setJPeriod] = useState('Jam ke 1–2');
  const [jTopic, setJTopic] = useState('');
  const [jOutcome, setJOutcome] = useState('');
  const [jMethod, setJMethod] = useState('Diskusi & Tanya Jawab');
  const [jObstacles, setJObstacles] = useState('');
  const [jFollowUp, setJFollowUp] = useState('');
  const [jSearch, setJSearch] = useState('');
  const [jAutoSave, setJAutoSave] = useState<string | null>(null);
  const [jPhoto, setJPhoto] = useState<{ id: number; name: string; previewUrl: string } | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturedShot, setCapturedShot] = useState<{ dataUrl: string; blob: Blob } | null>(null);
  const cameraVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = React.useRef<MediaStream | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    title: string;
    fileId: number;
    fileName: string;
  } | null>(null);

  // Attitude form
  const [attClassId, setAttClassId] = useState<number>(classes[0]?.id || 0);
  const [classStudents, setClassStudents] = useState<Student[]>([]);
  const [attStudentId, setAttStudentId] = useState<number>(0);
  const [attDimension, setAttDimension] = useState('Bernalar Kritis');
  const [attPolarity, setAttPolarity] = useState<'Positif' | 'Perlu Pembinaan'>('Positif');
  const [attNote, setAttNote] = useState('');
  const [attFollow, setAttFollow] = useState('');

  // Material form
  const [matClassId, setMatClassId] = useState<number>(classes[0]?.id || 0);
  const [matTitle, setMatTitle] = useState('');
  const [matType, setMatType] = useState<LearningMaterial['material_type']>('LKPD');
  const [matTopic, setMatTopic] = useState('');
  const [matDesc, setMatDesc] = useState('');
  const [matUrl, setMatUrl] = useState('');
  const [matFile, setMatFile] = useState<{ id: number; name: string } | null>(null);

  const loadOverview = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{
        schedules: TeachingSchedule[];
        journals: TeachingJournal[];
        attitudes: AttitudeNote[];
        materials: LearningMaterial[];
        attendanceRecaps: typeof recaps;
        studentAttendanceRecaps?: StudentAttendanceRecap[];
      }>('/teaching/overview');
      setSchedules(res.schedules);
      setJournals(res.journals);
      setAttitudes(res.attitudes);
      setMaterials(res.materials);
      setRecaps(res.attendanceRecaps);
      setStudentRecaps(res.studentAttendanceRecaps || []);
      setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data pelaksanaan.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview(false);
    const saved = localStorage.getItem(journalDraftKey);
    if (saved) {
      try {
        const d = JSON.parse(saved);
        if (d.topic) {
          setJTopic(d.topic || '');
          setJOutcome(d.outcome || '');
          setJObstacles(d.obstacles || '');
          setJFollowUp(d.followUp || '');
        }
      } catch {
        // ignore
      }
    }
  }, [user.id]);

  // Auto-save journal draft
  useEffect(() => {
    if (!jTopic && !jOutcome && !jObstacles) return;
    const t = setTimeout(() => {
      localStorage.setItem(
        journalDraftKey,
        JSON.stringify({ topic: jTopic, outcome: jOutcome, obstacles: jObstacles, followUp: jFollowUp })
      );
      const now = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      setJAutoSave(`Tersimpan otomatis pukul ${now}`);
    }, 600);
    return () => clearTimeout(t);
  }, [jTopic, jOutcome, jObstacles, jFollowUp, journalDraftKey]);

  const loadAttendanceRows = async () => {
    if (!selectedClassId || !attDate) return;
    try {
      const res = await apiFetch<{ rows: AttendanceRow[] }>(
        `/teaching/attendance?class_id=${selectedClassId}&date=${attDate}`
      );
      loadedAttMapRef.current = new Map(
        res.rows.map((r) => [r.student_id, { status: r.status, note: r.note, is_recorded: r.is_recorded }])
      );
      setAttRows(res.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat presensi.');
    }
  };

  // Fetch attendance sheet when class or date changes
  useEffect(() => {
    void loadAttendanceRows();
  }, [selectedClassId, attDate]);

  // Fetch students for attitude dropdown
  useEffect(() => {
    if (!attClassId) return;
    apiFetch<{ students: Student[] }>(`/students?class_id=${attClassId}`)
      .then((res) => {
        setClassStudents(res.students);
        if (res.students[0]) setAttStudentId(res.students[0].id);
      })
      .catch(() => setClassStudents([]));
  }, [attClassId]);

  useRealtimeRefresh(['teaching', 'all'], () => {
    void loadOverview(true);
    void loadAttendanceRows();
  });

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    if (!cameraOpen || capturedShot) {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    const startStream = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Browser tidak mendukung akses kamera langsung. Gunakan tombol Kamera Perangkat atau Unggah Berkas.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: cameraFacing },
            width: { ideal: 1280 },
            height: { ideal: 800 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          await cameraVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Izin kamera ditolak oleh browser. Izinkan akses kamera di bilah alamat browser atau gunakan tombol Kamera Perangkat di bawah.'
              : 'Kamera tidak tersedia atau sedang dipakai aplikasi lain.';
          setCameraError(msg);
        }
      }
    };

    void startStream();

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [cameraOpen, cameraFacing, capturedShot]);

  const handleCaptureCameraFrame = () => {
    const video = cameraVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (cameraFacing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          setCapturedShot({ dataUrl, blob });
        }
      },
      'image/jpeg',
      0.9
    );
  };

  const handleUploadSelectedImageFile = async (f: File) => {
    if (!f.type.startsWith('image/')) {
      setError('Pilih berkas gambar (JPG, PNG, atau WebP).');
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      setError('Ukuran foto maksimal 10 MB.');
      return;
    }
    setUploadingPhoto(true);
    setError(null);
    try {
      const uploaded = await uploadFileToServer(f);
      const previewUrl = URL.createObjectURL(f);
      setJPhoto((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { id: uploaded.id, name: uploaded.original_name, previewUrl };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleConfirmCapturedShot = async () => {
    if (!capturedShot) return;
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const file = new File([capturedShot.blob], `dokumentasi_jurnal_${stamp}.jpg`, {
      type: 'image/jpeg',
    });
    setCameraOpen(false);
    setCapturedShot(null);
    await handleUploadSelectedImageFile(file);
  };

  const closeCameraModal = () => {
    stopCameraStream();
    setCapturedShot(null);
    setCameraError(null);
    setCameraOpen(false);
  };

  const markAllPresent = () => {
    setAttRows((prev) => prev.map((r) => ({ ...r, status: 'H' })));
  };

  const setStudentStatus = (studentId: number, status: AttendanceRow['status']) => {
    setAttRows((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, status } : r)));
  };

  const setStudentNote = (studentId: number, note: string) => {
    setAttRows((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, note } : r)));
  };

  const handleSaveAttendance = async () => {
    const recordsToSave = attRows.filter((r) => {
      const orig = loadedAttMapRef.current.get(r.student_id);
      return !orig || orig.is_recorded === 0 || orig.status !== r.status || orig.note !== r.note;
    });

    if (recordsToSave.length === 0) {
      setError(null);
      setFeedback('Data presensi sudah tersimpan (tidak ada perubahan baru).');
      return;
    }

    setSavingAtt(true);
    setError(null);
    setFeedback(null);
    const hadRecorded = attRows.some((r) => r.is_recorded === 1);
    try {
      await apiFetch('/teaching/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          class_id: selectedClassId,
          date: attDate,
          records: recordsToSave.map((r) => ({
            student_id: r.student_id,
            status: r.status,
            note: r.note,
          })),
        }),
      });
      loadedAttMapRef.current = new Map(
        attRows.map((r) => [r.student_id, { status: r.status, note: r.note, is_recorded: 1 }])
      );
      setConfirmDeleteAttKey(null);
      setConfirmDeleteStudentId(null);
      setFeedback(
        hadRecorded
          ? `Perubahan presensi (${recordsToSave.length} siswa) kelas ${selectedClassName} (${attDate}) berhasil disimpan.`
          : `Presensi kelas ${selectedClassName} (${attDate}) berhasil disimpan.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan presensi.');
    } finally {
      setSavingAtt(false);
    }
  };

  const handleDeleteAttendanceSession = async (classId: number, date: string, classNameLabel?: string) => {
    const key = `${classId}|${date}`;
    setDeletingAttKey(key);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/teaching/attendance?class_id=${classId}&date=${encodeURIComponent(date)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteAttKey(null);
      setConfirmDeleteStudentId(null);
      setFeedback(`Presensi kelas ${classNameLabel || selectedClassName} tanggal ${date} berhasil dihapus.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus data presensi.');
    } finally {
      setDeletingAttKey(null);
    }
  };

  const handleDeleteStudentAttendance = async (studentId: number, studentName: string) => {
    const key = `student_${studentId}`;
    setDeletingAttKey(key);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(
        `/teaching/attendance?class_id=${selectedClassId}&date=${encodeURIComponent(attDate)}&student_id=${studentId}`,
        { method: 'DELETE' }
      );
      setConfirmDeleteStudentId(null);
      setFeedback(`Presensi ${studentName} pada tanggal ${attDate} berhasil dihapus.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus presensi siswa.');
    } finally {
      setDeletingAttKey(null);
    }
  };

  const handleEditRecap = (classId: number, date: string, classNameLabel: string) => {
    setSelectedClassId(classId);
    setAttDate(date);
    setConfirmDeleteAttKey(null);
    setConfirmDeleteStudentId(null);
    setError(null);
    setFeedback(`Mode edit presensi kelas ${classNameLabel} tanggal ${date}. Ubah status/keterangan lalu klik Simpan Perubahan.`);
    attEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectJournalActivityType = (nextType: JournalActivityType) => {
    setJActivityType(nextType);
    const defaultLocations = new Set(JOURNAL_ACTIVITY_OPTIONS.map((o) => o.defaultLocation));
    const nextOption = JOURNAL_ACTIVITY_OPTIONS.find((o) => o.value === nextType);
    if (nextType === 'Jurnal Mengajar') {
      if (!jClassId && classes[0]) setJClassId(classes[0].id);
      if (jPeriod === '08:00 – 11:00' || !jPeriod) setJPeriod('Jam ke 1–2');
      if (!jMethod || defaultLocations.has(jMethod)) {
        setJMethod('Diskusi & Tanya Jawab');
      }
    } else {
      setJClassId(0);
      if (jPeriod === 'Jam ke 1–2' || !jPeriod) setJPeriod('08:00 – 11:00');
      if (!jMethod || defaultLocations.has(jMethod)) {
        setJMethod(nextOption?.defaultLocation || nextType);
      }
    }
  };

  const handleAddJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/teaching/journals', {
        method: 'POST',
        body: JSON.stringify({
          activity_type: jActivityType,
          class_id: jActivityType === 'Jurnal Mengajar' ? jClassId : jClassId || 0,
          date: jDate,
          period_label: jPeriod,
          topic: jTopic,
          learning_outcome: jOutcome,
          method: jMethod,
          obstacles: jObstacles,
          follow_up: jFollowUp,
          photo_file_id: jPhoto?.id || null,
        }),
      });
      if (jPhoto?.previewUrl) URL.revokeObjectURL(jPhoto.previewUrl);
      setJPhoto(null);
      setJTopic('');
      setJOutcome('');
      setJObstacles('');
      setJFollowUp('');
      setJAutoSave(null);
      localStorage.removeItem(journalDraftKey);
      setFeedback(`${jActivityType} berhasil dicatat.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan jurnal.');
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/teaching/schedules', {
        method: 'POST',
        body: JSON.stringify({
          class_id: schClassId,
          day_of_week: schDay,
          period_label: schPeriod,
          start_time: schStart,
          end_time: schEnd,
          room: schRoom,
        }),
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah jadwal.');
    }
  };

  const handleAddAttitude = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/teaching/attitudes', {
        method: 'POST',
        body: JSON.stringify({
          student_id: attStudentId,
          date: new Date().toISOString().slice(0, 10),
          dimension: attDimension,
          polarity: attPolarity,
          note: attNote,
          follow_up: attFollow,
        }),
      });
      setAttNote('');
      setAttFollow('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan catatan sikap.');
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/teaching/materials', {
        method: 'POST',
        body: JSON.stringify({
          class_id: matClassId,
          title: matTitle,
          material_type: matType,
          topic: matTopic,
          description: matDesc,
          external_url: matUrl,
          file_id: matFile?.id || null,
        }),
      });
      setMatTitle('');
      setMatTopic('');
      setMatDesc('');
      setMatUrl('');
      setMatFile(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan LKPD/bahan ajar.');
    }
  };

  const counts = {
    H: attRows.filter((r) => r.status === 'H').length,
    I: attRows.filter((r) => r.status === 'I').length,
    S: attRows.filter((r) => r.status === 'S').length,
    A: attRows.filter((r) => r.status === 'A').length,
  };

  const filteredJournals = journals.filter((j) => {
    const jType = j.activity_type || 'Jurnal Mengajar';
    if (jTypeFilter !== 'Semua' && jType !== jTypeFilter) return false;
    const q = jSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      j.topic.toLowerCase().includes(q) ||
      j.class_name.toLowerCase().includes(q) ||
      j.method.toLowerCase().includes(q) ||
      jType.toLowerCase().includes(q)
    );
  });

  const selectedClassName = classes.find((c) => c.id === selectedClassId)?.name || 'Kelas';
  const classStudentRecaps = studentRecaps.filter((s) => s.class_id === selectedClassId);
  const studentRecapById = new Map<number, StudentAttendanceRecap>(
    classStudentRecaps.map((s) => [s.student_id, s])
  );
  const filteredClassStudentRecaps = classStudentRecaps.filter((s) => {
    const q = studentRecapSearch.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.nis.toLowerCase().includes(q);
  });
  const classCumulativeTotals = classStudentRecaps.reduce(
    (acc, s) => ({
      hadir: acc.hadir + s.hadir,
      izin: acc.izin + s.izin,
      sakit: acc.sakit + s.sakit,
      alpa: acc.alpa + s.alpa,
      total: acc.total + s.total,
    }),
    { hadir: 0, izin: 0, sakit: 0, alpa: 0, total: 0 }
  );
  const teachingSigner = {
    role: `Guru ${user.subject_name || 'Mata Pelajaran'}`,
    name: user.name,
    nip: user.nip,
  };

  return (
    <div className="space-y-6">
      <SectionMenu
        title="Menu Administrasi Mengajar"
        subtitle={`Mata Pelajaran ${user.subject_name}`}
        icon={ClipboardCheck}
        activeId={subTab}
        onChange={setSubTab}
        groups={[
          {
            id: 'harian',
            label: 'Aktivitas Harian & Kelas',
            items: [
              {
                id: 'presensi',
                label: 'Presensi Sekali Klik',
                description: 'Absensi harian & rekap cepat',
                icon: CheckCheck,
                tone: 'emerald',
                motif: 'checklist',
              },
              {
                id: 'jurnal',
                label: 'Jurnal & Kegiatan',
                description: 'KBM, rapat, MGMP & foto',
                icon: BookOpen,
                badge: journals.length,
                tone: 'sky',
                motif: 'journal',
              },
              {
                id: 'sikap',
                label: 'Catatan Sikap',
                description: 'Observasi karakter siswa',
                icon: HeartHandshake,
                badge: attitudes.length,
                tone: 'rose',
                motif: 'attitude',
              },
            ],
          },
          {
            id: 'perangkat',
            label: 'Jadwal & Bahan Ajar',
            items: [
              {
                id: 'jadwal',
                label: 'Jadwal Mengajar',
                description: 'Atur jam & ruang kelas',
                icon: CalendarClock,
                badge: schedules.length,
                tone: 'indigo',
                motif: 'schedule',
              },
              {
                id: 'lkpd',
                label: 'LKPD & Bahan Ajar',
                description: 'Unggah & kelola materi',
                icon: FolderOpen,
                badge: materials.length,
                tone: 'amber',
                motif: 'folder',
              },
            ],
          },
        ]}
      />

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : subTab === 'presensi' ? (
        <div className="space-y-6">
          <div
            ref={attEditorRef}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Kelas Diampu</label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => {
                      setSelectedClassId(Number(e.target.value));
                      setConfirmDeleteAttKey(null);
                      setConfirmDeleteStudentId(null);
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Tanggal Pertemuan</label>
                  <input
                    type="date"
                    value={attDate}
                    onChange={(e) => {
                      setAttDate(e.target.value);
                      setConfirmDeleteAttKey(null);
                      setConfirmDeleteStudentId(null);
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                {(() => {
                  const recordedCount = attRows.filter((r) => r.is_recorded === 1).length;
                  if (recordedCount === 0) return null;
                  return (
                    <div className="self-end pb-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Tersimpan ({recordedCount} siswa) · Siap Edit</span>
                      </span>
                    </div>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={markAllPresent}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <CheckCheck className="w-4 h-4 text-[var(--accent)]" />
                  <span>Tandai Semua Hadir (1 Klik)</span>
                </button>
                {attRows.some((r) => r.is_recorded === 1) && (
                  confirmDeleteAttKey === `${selectedClassId}|${attDate}` ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingAttKey === `${selectedClassId}|${attDate}`}
                        onClick={() => void handleDeleteAttendanceSession(selectedClassId, attDate, selectedClassName)}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                      >
                        {deletingAttKey === `${selectedClassId}|${attDate}` ? 'Menghapus...' : 'Ya, Hapus Tanggal Ini'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAttKey(null)}
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAttKey(`${selectedClassId}|${attDate}`)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Presensi</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={savingAtt}
                  onClick={() => void handleSaveAttendance()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-95"
                >
                  {savingAtt
                    ? 'Menyimpan...'
                    : attRows.some((r) => r.is_recorded === 1)
                    ? 'Simpan Perubahan'
                    : 'Simpan Presensi'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
              <div className="flex flex-wrap gap-4">
                <span>Hadir (H): <strong className="text-emerald-600">{counts.H}</strong></span>
                <span>Izin (I): <strong className="text-sky-600">{counts.I}</strong></span>
                <span>Sakit (S): <strong className="text-amber-600">{counts.S}</strong></span>
                <span>Alpa (A): <strong className="text-rose-600">{counts.A}</strong></span>
              </div>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Daftar Presensi Kelas ${selectedClassName} (${attDate})`,
                    subtitle: `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                    headers: ['NIS', 'Nama Siswa', 'L/P', 'Status', 'Keterangan'],
                    rows: attRows.map((r) => [r.nis, r.name, r.gender, r.status, r.note || '-']),
                    notes: [`Rekap: Hadir ${counts.H} · Izin ${counts.I} · Sakit ${counts.S} · Alpa ${counts.A}`],
                    signer: teachingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    `presensi_${selectedClassName}_${attDate}.xlsx`,
                    'Presensi',
                    ['NIS', 'Nama Siswa', 'L/P', 'Status', 'Keterangan'],
                    attRows.map((r) => [r.nis, r.name, r.gender, r.status, r.note]),
                    {
                      title: `Daftar Presensi Kelas ${selectedClassName} (${attDate})`,
                      subtitle: `Guru: ${user.name} · ${user.subject_name}`,
                    }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    `presensi_${selectedClassName}_${attDate}.docx`,
                    `Daftar Presensi Kelas ${selectedClassName} (${attDate})`,
                    `Guru: ${user.name} · ${user.subject_name}`,
                    ['NIS', 'Nama Siswa', 'L/P', 'Status', 'Keterangan'],
                    attRows.map((r) => [r.nis, r.name, r.gender, r.status, r.note || '-']),
                    [`Rekap: Hadir ${counts.H}, Izin ${counts.I}, Sakit ${counts.S}, Alpa ${counts.A}`],
                    teachingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    `presensi_${selectedClassName}_${attDate}.pdf`,
                    `Daftar Presensi Kelas ${selectedClassName} (${attDate})`,
                    `Guru: ${user.name} · ${user.subject_name}`,
                    ['NIS', 'Nama Siswa', 'L/P', 'Status', 'Keterangan'],
                    attRows.map((r) => [r.nis, r.name, r.gender, r.status, r.note]),
                    {
                      notes: [`Rekap: Hadir ${counts.H} · Izin ${counts.I} · Sakit ${counts.S} · Alpa ${counts.A}`],
                      signer: teachingSigner,
                    }
                  )
                }
              />
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {attRows.map((row) => {
                const sr = studentRecapById.get(row.student_id);
                return (
                  <div
                    key={row.student_id}
                    className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-sm text-slate-900 dark:text-slate-100">{row.name}</p>
                        {row.is_recorded === 1 && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            Tercatat
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-500">
                        NIS {row.nis} · {row.gender === 'L' ? 'Laki-laki' : 'Perempuan'}
                      </p>
                      {sr && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span className="font-sans font-medium text-slate-500 dark:text-slate-400">Akumulasi:</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Hadir {sr.hadir}</span>
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">Sakit {sr.sakit}</span>
                          <span className="text-sky-600 dark:text-sky-400 font-semibold">Izin {sr.izin}</span>
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">Alpa {sr.alpa}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(['H', 'I', 'S', 'A'] as const).map((code) => {
                        const active = row.status === code;
                        const label = code === 'H' ? 'Hadir' : code === 'I' ? 'Izin' : code === 'S' ? 'Sakit' : 'Alpa';
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setStudentStatus(row.student_id, code)}
                            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                              active
                                ? code === 'H'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : code === 'I'
                                  ? 'bg-sky-600 text-white border-sky-600'
                                  : code === 'S'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-rose-600 text-white border-rose-600'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                      <input
                        type="text"
                        value={row.note}
                        onChange={(e) => setStudentNote(row.student_id, e.target.value)}
                        maxLength={200}
                        placeholder="Keterangan..."
                        aria-label={`Keterangan presensi ${row.name}`}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-full sm:w-44"
                      />
                      {row.is_recorded === 1 && (
                        confirmDeleteStudentId === row.student_id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingAttKey === `student_${row.student_id}`}
                              onClick={() => void handleDeleteStudentAttendance(row.student_id, row.name)}
                              className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                            >
                              {deletingAttKey === `student_${row.student_id}` ? '...' : 'Hapus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStudentId(null)}
                              className="min-h-[40px] px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStudentId(row.student_id)}
                            title={`Hapus catatan presensi ${row.name} tanggal ${attDate}`}
                            aria-label={`Hapus presensi ${row.name}`}
                            className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-200 dark:hover:border-rose-900/60 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cumulative Per-Student Attendance Recap */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-base">
                  Rekap Kehadiran Per Siswa — {selectedClassName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Akumulasi jumlah Hadir, Sakit, Izin, dan Alpa tiap siswa dari seluruh pertemuan yang tersimpan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentRecapSearch}
                    onChange={(e) => setStudentRecapSearch(e.target.value)}
                    placeholder="Cari nama / NIS..."
                    className="min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-48"
                  />
                </div>
                <ExportButtons
                  compact
                  onPrint={() =>
                    printDocument({
                      title: `Rekap Kehadiran Per Siswa — ${selectedClassName}`,
                      subtitle: `Mata Pelajaran: ${user.subject_name} · Guru: ${user.name}`,
                      headers: ['No', 'NIS', 'Nama Siswa', 'L/P', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir'],
                      rows: filteredClassStudentRecaps.map((s, idx) => [
                        idx + 1,
                        s.nis,
                        s.name,
                        s.gender,
                        s.hadir,
                        s.sakit,
                        s.izin,
                        s.alpa,
                        s.total,
                        s.total > 0 ? `${Math.round((s.hadir / s.total) * 100)}%` : '0%',
                      ]),
                      notes: [
                        `Total Akumulasi Kelas: Hadir ${classCumulativeTotals.hadir} · Sakit ${classCumulativeTotals.sakit} · Izin ${classCumulativeTotals.izin} · Alpa ${classCumulativeTotals.alpa}`,
                      ],
                      signer: teachingSigner,
                    })
                  }
                  onExcel={() =>
                    exportToExcel(
                      `rekap_kehadiran_persiswa_${selectedClassName}.xlsx`,
                      'Rekap Per Siswa',
                      ['No', 'NIS', 'Nama Siswa', 'L/P', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir'],
                      filteredClassStudentRecaps.map((s, idx) => [
                        idx + 1,
                        s.nis,
                        s.name,
                        s.gender,
                        s.hadir,
                        s.sakit,
                        s.izin,
                        s.alpa,
                        s.total,
                        s.total > 0 ? `${Math.round((s.hadir / s.total) * 100)}%` : '0%',
                      ]),
                      {
                        title: `Rekap Kehadiran Per Siswa — ${selectedClassName}`,
                        subtitle: `Guru: ${user.name} · ${user.subject_name}`,
                      }
                    )
                  }
                  onWord={() =>
                    void exportToWord(
                      `rekap_kehadiran_persiswa_${selectedClassName}.docx`,
                      `Rekap Kehadiran Per Siswa — ${selectedClassName}`,
                      `Guru: ${user.name} · ${user.subject_name}`,
                      ['No', 'NIS', 'Nama Siswa', 'L/P', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir'],
                      filteredClassStudentRecaps.map((s, idx) => [
                        idx + 1,
                        s.nis,
                        s.name,
                        s.gender,
                        s.hadir,
                        s.sakit,
                        s.izin,
                        s.alpa,
                        s.total,
                        s.total > 0 ? `${Math.round((s.hadir / s.total) * 100)}%` : '0%',
                      ]),
                      [
                        `Total Akumulasi Kelas: Hadir ${classCumulativeTotals.hadir}, Sakit ${classCumulativeTotals.sakit}, Izin ${classCumulativeTotals.izin}, Alpa ${classCumulativeTotals.alpa}`,
                      ],
                      teachingSigner
                    )
                  }
                  onPdf={() =>
                    exportToPDF(
                      `rekap_kehadiran_persiswa_${selectedClassName}.pdf`,
                      `Rekap Kehadiran Per Siswa — ${selectedClassName}`,
                      `Guru: ${user.name} · ${user.subject_name}`,
                      ['No', 'NIS', 'Nama Siswa', 'L/P', 'Hadir', 'Sakit', 'Izin', 'Alpa', 'Total', '% Hadir'],
                      filteredClassStudentRecaps.map((s, idx) => [
                        idx + 1,
                        s.nis,
                        s.name,
                        s.gender,
                        s.hadir,
                        s.sakit,
                        s.izin,
                        s.alpa,
                        s.total,
                        s.total > 0 ? `${Math.round((s.hadir / s.total) * 100)}%` : '0%',
                      ]),
                      {
                        notes: [
                          `Total Akumulasi Kelas: Hadir ${classCumulativeTotals.hadir} · Sakit ${classCumulativeTotals.sakit} · Izin ${classCumulativeTotals.izin} · Alpa ${classCumulativeTotals.alpa}`,
                        ],
                        signer: teachingSigner,
                      }
                    )
                  }
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2 pr-2 w-10">No</th>
                    <th className="py-2 px-2">NIS</th>
                    <th className="py-2 px-2">Nama Siswa</th>
                    <th className="py-2 px-2 text-center">L/P</th>
                    <th className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400">Hadir</th>
                    <th className="py-2 px-2 text-right text-amber-700 dark:text-amber-400">Sakit</th>
                    <th className="py-2 px-2 text-right text-sky-700 dark:text-sky-400">Izin</th>
                    <th className="py-2 px-2 text-right text-rose-700 dark:text-rose-400">Alpa</th>
                    <th className="py-2 px-2 text-right">Total</th>
                    <th className="py-2 pl-2 text-right">% Hadir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredClassStudentRecaps.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-xs text-slate-500">
                        Belum ada data siswa atau catatan presensi pada kelas ini.
                      </td>
                    </tr>
                  ) : (
                    filteredClassStudentRecaps.map((s, idx) => {
                      const pct = s.total > 0 ? Math.round((s.hadir / s.total) * 100) : 0;
                      return (
                        <tr key={s.student_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 pr-2 font-mono tabular-nums text-xs text-slate-500">{idx + 1}</td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                            {s.nis}
                          </td>
                          <td className="py-2.5 px-2 font-medium text-slate-900 dark:text-slate-100">{s.name}</td>
                          <td className="py-2.5 px-2 text-center text-xs">{s.gender}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-emerald-600">
                            {s.hadir}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-amber-600">
                            {s.sakit}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-sky-600">
                            {s.izin}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-rose-600">
                            {s.alpa}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {s.total}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-xs font-semibold">
                            {s.total > 0 ? `${pct}%` : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredClassStudentRecaps.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 font-semibold text-xs">
                      <td colSpan={4} className="py-2.5 pr-2 text-slate-700 dark:text-slate-300">
                        Total Akumulasi ({selectedClassName})
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-600">
                        {classCumulativeTotals.hadir}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-600">
                        {classCumulativeTotals.sakit}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-600">
                        {classCumulativeTotals.izin}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-600">
                        {classCumulativeTotals.alpa}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {classCumulativeTotals.total}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                        {classCumulativeTotals.total > 0
                          ? `${Math.round((classCumulativeTotals.hadir / classCumulativeTotals.total) * 100)}%`
                          : '-'}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Recent Attendance Recaps */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h3 className="font-display font-semibold text-base">Riwayat Presensi Terakhir</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Riwayat Rekap Presensi — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Tanggal', 'Kelas', 'Hadir', 'Izin', 'Sakit', 'Alpa'],
                    rows: recaps.map((r) => [r.date, r.class_name, r.hadir, r.izin, r.sakit, r.alpa]),
                    signer: teachingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'riwayat_presensi.xlsx',
                    'Riwayat Presensi',
                    ['Tanggal', 'Kelas', 'Hadir', 'Izin', 'Sakit', 'Alpa'],
                    recaps.map((r) => [r.date, r.class_name, r.hadir, r.izin, r.sakit, r.alpa]),
                    { title: `Riwayat Rekap Presensi — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'riwayat_presensi.docx',
                    `Riwayat Rekap Presensi — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Tanggal', 'Kelas', 'Hadir', 'Izin', 'Sakit', 'Alpa'],
                    recaps.map((r) => [r.date, r.class_name, r.hadir, r.izin, r.sakit, r.alpa]),
                    undefined,
                    teachingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'riwayat_presensi.pdf',
                    `Riwayat Rekap Presensi — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Tanggal', 'Kelas', 'Hadir', 'Izin', 'Sakit', 'Alpa'],
                    recaps.map((r) => [r.date, r.class_name, r.hadir, r.izin, r.sakit, r.alpa]),
                    { signer: teachingSigner }
                  )
                }
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2 pr-3">Tanggal</th>
                    <th className="py-2 px-3">Kelas</th>
                    <th className="py-2 px-2 text-right">Hadir</th>
                    <th className="py-2 px-2 text-right">Izin</th>
                    <th className="py-2 px-2 text-right">Sakit</th>
                    <th className="py-2 px-2 text-right">Alpa</th>
                    <th className="py-2 pl-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recaps.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                        Belum ada riwayat presensi tersimpan.
                      </td>
                    </tr>
                  ) : (
                    recaps.map((r) => {
                      const rowKey = `${r.class_id}|${r.date}`;
                      const isConfirming = confirmDeleteAttKey === `recap_${rowKey}`;
                      const isDeleting = deletingAttKey === rowKey;
                      return (
                        <tr key={rowKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 pr-3 font-mono tabular-nums">{r.date}</td>
                          <td className="py-2.5 px-3 font-medium">{r.class_name}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-600">{r.hadir}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-600">{r.izin}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-600">{r.sakit}</td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-rose-600">{r.alpa}</td>
                          <td className="py-2.5 pl-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleEditRecap(r.class_id, r.date, r.class_name)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => void handleDeleteAttendanceSession(r.class_id, r.date, r.class_name)}
                                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                                  >
                                    {isDeleting ? '...' : 'Yakin Hapus'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteAttKey(null)}
                                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAttKey(`recap_${rowKey}`)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : subTab === 'jurnal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddJournal}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-base">Catat Jurnal & Kegiatan</h3>
              {jAutoSave && <span className="text-[11px] text-emerald-600">{jAutoSave}</span>}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Jenis Jurnal / Kegiatan</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {JOURNAL_ACTIVITY_OPTIONS.map((opt) => {
                  const active = jActivityType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectJournalActivityType(opt.value)}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors text-left truncate ${
                        active
                          ? 'bg-[var(--accent)] text-white border-[var(--accent)] shadow-xs'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title={opt.label}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {jActivityType === 'Jurnal Mengajar' ? 'Kelas' : 'Lingkup / Kelas (Opsional)'}
                </label>
                <select
                  value={jClassId}
                  onChange={(e) => setJClassId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {jActivityType !== 'Jurnal Mengajar' && (
                    <option value={0}>Umum / Non-Kelas</option>
                  )}
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tanggal</label>
                <input
                  type="date"
                  required
                  value={jDate}
                  onChange={(e) => setJDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {jActivityType === 'Jurnal Mengajar' ? 'Jam Pelajaran' : 'Waktu / Sesi'}
                </label>
                <input
                  type="text"
                  required
                  value={jPeriod}
                  onChange={(e) => setJPeriod(e.target.value)}
                  placeholder={jActivityType === 'Jurnal Mengajar' ? 'Jam ke 1–2' : '08:00 – 11:00'}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {jActivityType === 'Jurnal Mengajar' ? 'Metode' : 'Penyelenggara / Lokasi'}
                </label>
                <input
                  type="text"
                  value={jMethod}
                  onChange={(e) => setJMethod(e.target.value)}
                  placeholder={
                    jActivityType === 'Jurnal Mengajar'
                      ? 'Diskusi & Tanya Jawab'
                      : 'Lokasi atau penyelenggara'
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {jActivityType === 'Jurnal Mengajar' ? 'Materi Pokok' : 'Nama Kegiatan / Agenda'}
              </label>
              <input
                type="text"
                required
                value={jTopic}
                onChange={(e) => setJTopic(e.target.value)}
                placeholder={
                  jActivityType === 'Jurnal Mengajar'
                    ? 'Topik pembelajaran hari ini'
                    : `Agenda ${jActivityType.toLowerCase()}`
                }
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {jActivityType === 'Jurnal Mengajar'
                  ? 'Ketercapaian Tujuan'
                  : 'Hasil / Ringkasan Kegiatan'}
              </label>
              <textarea
                rows={2}
                value={jOutcome}
                onChange={(e) => setJOutcome(e.target.value)}
                placeholder={
                  jActivityType === 'Jurnal Mengajar'
                    ? 'Ringkasan ketercapaian tujuan belajar'
                    : 'Notulen singkat, materi, atau hasil kegiatan'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {jActivityType === 'Jurnal Mengajar'
                  ? 'Catatan Kendala & Tindak Lanjut'
                  : 'Tindak Lanjut / Catatan'}
              </label>
              <textarea
                rows={2}
                value={jObstacles}
                onChange={(e) => setJObstacles(e.target.value)}
                placeholder={
                  jActivityType === 'Jurnal Mengajar'
                    ? 'Kendala kelas dan rencana perbaikan'
                    : 'Rencana tindak lanjut atau catatan penting'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">
                Foto Dokumentasi Kegiatan (Opsional)
              </label>
              {jPhoto ? (
                <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2.5 flex items-center gap-3">
                  <img
                    src={jPhoto.previewUrl}
                    alt="Pratinjau foto jurnal"
                    className="w-24 h-16 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-800"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {jPhoto.name}
                    </p>
                    <p className="text-[11px] text-emerald-600 font-medium mt-0.5">
                      Foto siap dilampirkan
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(jPhoto.previewUrl);
                      setJPhoto(null);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    aria-label="Hapus foto lampiran"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => {
                      setCapturedShot(null);
                      setCameraError(null);
                      setCameraOpen(true);
                    }}
                    className="min-h-[46px] px-3.5 py-2.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 hover:bg-sky-100/80 dark:hover:bg-sky-950/70 flex items-center justify-center gap-2 text-xs font-semibold text-sky-700 dark:text-sky-300 transition-colors disabled:opacity-60"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>{uploadingPhoto ? 'Mengunggah...' : 'Ambil Foto Langsung'}</span>
                  </button>
                  <label className="min-h-[46px] px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[var(--accent)] flex items-center justify-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span className="truncate">
                      {uploadingPhoto ? 'Mengunggah...' : 'Unggah Berkas'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingPhoto}
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) await handleUploadSelectedImageFile(f);
                      }}
                    />
                  </label>
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={uploadingPhoto}
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold disabled:opacity-60"
            >
              Simpan {jActivityType}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={jSearch}
                    onChange={(e) => setJSearch(e.target.value)}
                    placeholder="Cari materi, agenda, lokasi, atau kelas..."
                    className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                </div>
                <ExportButtons
                  compact
                  onPrint={async () => {
                    const rowImages = await prepareEmbeddedImages(
                      filteredJournals.map((j) => ({ fileId: j.photo_file_id, caption: j.photo_name || undefined }))
                    );
                    printDocument({
                      title: `Jurnal & Catatan Kegiatan — ${user.subject_name}`,
                      subtitle: `Guru: ${user.name}${jTypeFilter !== 'Semua' ? ` · Filter: ${jTypeFilter}` : ''}`,
                      headers: ['Tanggal', 'Jenis', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Hadir/Absen', 'Status', 'Catatan / Hasil', 'Foto Dokumentasi'],
                      rows: filteredJournals.map((j) => {
                        const jType = j.activity_type || 'Jurnal Mengajar';
                        const attStr = jType === 'Jurnal Mengajar' ? `${j.present_count} H / ${j.absent_count} TH` : '-';
                        return [
                          j.date,
                          jType,
                          j.class_name,
                          j.period_label,
                          j.topic,
                          attStr,
                          j.status,
                          j.obstacles || j.learning_outcome || '-',
                          j.photo_name || 'Tidak ada foto',
                        ];
                      }),
                      orientation: 'landscape',
                      signer: teachingSigner,
                      rowImages,
                    });
                  }}
                  onExcel={() =>
                    exportToExcel(
                      'jurnal_kegiatan_guru.xlsx',
                      'Jurnal Kegiatan',
                      ['Tanggal', 'Jenis', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Metode / Lokasi', 'Hadir', 'Absen', 'Status', 'Hasil / Ketercapaian', 'Catatan / Kendala', 'Foto Dokumentasi'],
                      filteredJournals.map((j) => [
                        j.date,
                        j.activity_type || 'Jurnal Mengajar',
                        j.class_name,
                        j.period_label,
                        j.topic,
                        j.method,
                        j.present_count,
                        j.absent_count,
                        j.status,
                        j.learning_outcome,
                        j.obstacles,
                        j.photo_name || 'Tidak ada foto',
                      ]),
                      { title: `Jurnal & Catatan Kegiatan — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                    )
                  }
                  onWord={async () => {
                    const rowImages = await prepareEmbeddedImages(
                      filteredJournals.map((j) => ({ fileId: j.photo_file_id, caption: j.photo_name || undefined }))
                    );
                    await exportToWord(
                      'jurnal_kegiatan_guru.docx',
                      `Jurnal & Catatan Kegiatan — ${user.subject_name}`,
                      `Guru: ${user.name}${jTypeFilter !== 'Semua' ? ` · Filter: ${jTypeFilter}` : ''}`,
                      ['Tanggal', 'Jenis', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Hadir/Tdk', 'Catatan', 'Foto Dokumentasi'],
                      filteredJournals.map((j) => {
                        const jType = j.activity_type || 'Jurnal Mengajar';
                        const attStr = jType === 'Jurnal Mengajar' ? `${j.present_count}/${j.absent_count}` : '-';
                        return [
                          j.date,
                          jType,
                          j.class_name,
                          j.period_label,
                          j.topic,
                          attStr,
                          j.obstacles || j.learning_outcome || '-',
                          j.photo_name || 'Tidak ada foto',
                        ];
                      }),
                      undefined,
                      teachingSigner,
                      { rowImages }
                    );
                  }}
                  onPdf={async () => {
                    const rowImages = await prepareEmbeddedImages(
                      filteredJournals.map((j) => ({ fileId: j.photo_file_id, caption: j.photo_name || undefined }))
                    );
                    await exportToPDF(
                      'jurnal_kegiatan_guru.pdf',
                      `Jurnal & Catatan Kegiatan — ${user.subject_name}`,
                      `Guru: ${user.name}${jTypeFilter !== 'Semua' ? ` · Filter: ${jTypeFilter}` : ''}`,
                      ['Tanggal', 'Jenis', 'Kelas / Lingkup', 'Waktu/Jam', 'Materi / Agenda', 'Hadir', 'Status', 'Foto Dokumentasi'],
                      filteredJournals.map((j) => {
                        const jType = j.activity_type || 'Jurnal Mengajar';
                        const attStr = jType === 'Jurnal Mengajar' ? `${j.present_count} H / ${j.absent_count} TH` : '-';
                        return [
                          j.date,
                          jType,
                          j.class_name,
                          j.period_label,
                          j.topic,
                          attStr,
                          j.status,
                          j.photo_name || 'Tidak ada foto',
                        ];
                      }),
                      { orientation: 'landscape', signer: teachingSigner, rowImages }
                    );
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {(['Semua', ...JOURNAL_ACTIVITY_OPTIONS.map((o) => o.value)] as const).map((typeKey) => {
                  const active = jTypeFilter === typeKey;
                  const count =
                    typeKey === 'Semua'
                      ? journals.length
                      : journals.filter((j) => (j.activity_type || 'Jurnal Mengajar') === typeKey).length;
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      onClick={() => setJTypeFilter(typeKey)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {typeKey} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              {filteredJournals.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
                  Belum ada catatan {jTypeFilter === 'Semua' ? 'jurnal atau kegiatan' : jTypeFilter}.
                </div>
              ) : (
                filteredJournals.map((j) => {
                  const jType = j.activity_type || 'Jurnal Mengajar';
                  return (
                    <article
                      key={j.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getJournalBadgeClass(
                                jType
                              )}`}
                            >
                              {jType}
                            </span>
                            <span className="text-xs text-slate-500 font-mono tabular-nums">
                              {j.date} · {j.class_name} · {j.period_label}
                              {jType === 'Jurnal Mengajar' &&
                                ` · Hadir ${j.present_count} / Absen ${j.absent_count}`}
                            </span>
                          </div>
                          <h4 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 mt-1.5">
                            {j.topic}
                          </h4>
                          {j.method && (
                            <p className="text-xs text-slate-500 mt-0.5">
                              {jType === 'Jurnal Mengajar' ? 'Metode:' : 'Lokasi / Penyelenggara:'}{' '}
                              {j.method}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/teaching/journals/${j.id}`, { method: 'DELETE' });
                            await loadOverview();
                          }}
                          className="p-2 text-slate-400 hover:text-rose-600 shrink-0"
                          aria-label="Hapus jurnal"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {j.learning_outcome && (
                        <p className="text-sm text-slate-600 dark:text-slate-300">{j.learning_outcome}</p>
                      )}
                      {j.obstacles && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          {jType === 'Jurnal Mengajar' ? 'Kendala:' : 'Tindak Lanjut / Catatan:'}{' '}
                          {j.obstacles}
                        </p>
                      )}
                      {j.photo_file_id && (
                        <JournalPhotoThumb
                          fileId={j.photo_file_id}
                          fileName={j.photo_name || `foto-jurnal-${j.id}.jpg`}
                          title={j.topic}
                          onZoom={(url) =>
                            setLightboxPhoto({
                              url,
                              title: `${jType} · ${j.class_name} · ${j.topic}`,
                              fileId: j.photo_file_id!,
                              fileName: j.photo_name || `foto-jurnal-${j.id}.jpg`,
                            })
                          }
                        />
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : subTab === 'jadwal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddSchedule}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah Jadwal Mengajar</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Kelas</label>
              <select
                value={schClassId}
                onChange={(e) => setSchClassId(Number(e.target.value))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Hari</label>
              <select
                value={schDay}
                onChange={(e) => setSchDay(Number(e.target.value))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {DAYS.slice(1).map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Mulai</label>
                <input
                  type="time"
                  value={schStart}
                  onChange={(e) => setSchStart(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Selesai</label>
                <input
                  type="time"
                  value={schEnd}
                  onChange={(e) => setSchEnd(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Jam Ke-</label>
                <input
                  type="text"
                  value={schPeriod}
                  onChange={(e) => setSchPeriod(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ruangan</label>
                <input
                  type="text"
                  value={schRoom}
                  onChange={(e) => setSchRoom(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Jadwal</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display font-semibold text-base">Jadwal Mengajar Mingguan</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Jadwal Mengajar Mingguan — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Hari', 'Kelas', 'Jam Ke-', 'Waktu', 'Ruangan'],
                    rows: schedules.map((s) => [
                      DAYS[s.day_of_week] || '-',
                      s.class_name,
                      s.period_label,
                      `${s.start_time} – ${s.end_time}`,
                      s.room,
                    ]),
                    signer: teachingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'jadwal_mengajar.xlsx',
                    'Jadwal Mengajar',
                    ['Hari', 'Kelas', 'Jam Ke-', 'Waktu', 'Ruangan'],
                    schedules.map((s) => [
                      DAYS[s.day_of_week] || '-',
                      s.class_name,
                      s.period_label,
                      `${s.start_time} – ${s.end_time}`,
                      s.room,
                    ]),
                    { title: `Jadwal Mengajar Mingguan — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'jadwal_mengajar.docx',
                    `Jadwal Mengajar Mingguan — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Hari', 'Kelas', 'Jam Ke-', 'Waktu', 'Ruangan'],
                    schedules.map((s) => [
                      DAYS[s.day_of_week] || '-',
                      s.class_name,
                      s.period_label,
                      `${s.start_time} – ${s.end_time}`,
                      s.room,
                    ]),
                    undefined,
                    teachingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'jadwal_mengajar.pdf',
                    `Jadwal Mengajar Mingguan — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Hari', 'Kelas', 'Jam Ke-', 'Waktu', 'Ruangan'],
                    schedules.map((s) => [
                      DAYS[s.day_of_week] || '-',
                      s.class_name,
                      s.period_label,
                      `${s.start_time} – ${s.end_time}`,
                      s.room,
                    ]),
                    { signer: teachingSigner }
                  )
                }
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {schedules.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm">
                      {DAYS[s.day_of_week]} · Kelas {s.class_name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {s.start_time} – {s.end_time} · {s.period_label} · {s.room}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/teaching/schedules/${s.id}`, { method: 'DELETE' });
                      await loadOverview();
                    }}
                    className="p-2 text-slate-400 hover:text-rose-600"
                    aria-label="Hapus jadwal"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'sikap' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddAttitude}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Catat Sikap Siswa</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Kelas</label>
                <select
                  value={attClassId}
                  onChange={(e) => setAttClassId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Siswa</label>
                <select
                  value={attStudentId}
                  onChange={(e) => setAttStudentId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {classStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Dimensi Karakter</label>
                <select
                  value={attDimension}
                  onChange={(e) => setAttDimension(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="Bernalar Kritis">Bernalar Kritis</option>
                  <option value="Gotong Royong">Gotong Royong</option>
                  <option value="Mandiri & Tanggung Jawab">Mandiri & Tanggung Jawab</option>
                  <option value="Kreatif">Kreatif</option>
                  <option value="Berakhlak Mulia">Berakhlak Mulia</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Kategori Catatan</label>
                <select
                  value={attPolarity}
                  onChange={(e) => setAttPolarity(e.target.value as 'Positif' | 'Perlu Pembinaan')}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="Positif">Positif</option>
                  <option value="Perlu Pembinaan">Perlu Pembinaan</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Kejadian / Observasi</label>
              <textarea
                rows={3}
                required
                value={attNote}
                onChange={(e) => setAttNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tindak Lanjut</label>
              <input
                type="text"
                value={attFollow}
                onChange={(e) => setAttFollow(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan Catatan Sikap
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display font-semibold text-base">Daftar Catatan Sikap Siswa</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Catatan Sikap Siswa — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Tanggal', 'Kelas', 'NIS', 'Nama Siswa', 'Dimensi', 'Kategori', 'Catatan', 'Tindak Lanjut'],
                    rows: attitudes.map((a) => [
                      a.date,
                      a.class_name,
                      a.nis,
                      a.student_name,
                      a.dimension,
                      a.polarity,
                      a.note,
                      a.follow_up || '-',
                    ]),
                    signer: teachingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'catatan_sikap_siswa.xlsx',
                    'Catatan Sikap',
                    ['Tanggal', 'Kelas', 'NIS', 'Nama Siswa', 'Dimensi', 'Kategori', 'Catatan', 'Tindak Lanjut'],
                    attitudes.map((a) => [
                      a.date,
                      a.class_name,
                      a.nis,
                      a.student_name,
                      a.dimension,
                      a.polarity,
                      a.note,
                      a.follow_up || '-',
                    ]),
                    { title: `Catatan Sikap Siswa — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'catatan_sikap_siswa.docx',
                    `Catatan Sikap Siswa — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Tanggal', 'Kelas', 'Nama Siswa', 'Dimensi', 'Kategori', 'Catatan & Tindak Lanjut'],
                    attitudes.map((a) => [
                      a.date,
                      a.class_name,
                      `${a.student_name} (${a.nis})`,
                      a.dimension,
                      a.polarity,
                      a.follow_up ? `${a.note} — Tindak lanjut: ${a.follow_up}` : a.note,
                    ]),
                    undefined,
                    teachingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'catatan_sikap_siswa.pdf',
                    `Catatan Sikap Siswa — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Tanggal', 'Kelas', 'Nama Siswa', 'Dimensi', 'Kategori', 'Catatan'],
                    attitudes.map((a) => [a.date, a.class_name, a.student_name, a.dimension, a.polarity, a.note]),
                    { signer: teachingSigner }
                  )
                }
              />
            </div>
            {attitudes.map((a) => (
              <div
                key={a.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="text-xs text-slate-500">
                    <span className="font-mono">{a.date}</span> · <span>{a.class_name}</span> ·{' '}
                    <span>{a.dimension}</span> ·{' '}
                    <span
                      className={
                        a.polarity === 'Positif'
                          ? 'text-emerald-600 font-semibold'
                          : 'text-amber-600 font-semibold'
                      }
                    >
                      {a.polarity}
                    </span>
                  </div>
                  <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {a.student_name} (NIS {a.nis})
                  </h4>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{a.note}</p>
                  {a.follow_up && <p className="text-xs text-slate-500">Tindak lanjut: {a.follow_up}</p>}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/teaching/attitudes/${a.id}`, { method: 'DELETE' });
                    await loadOverview();
                  }}
                  className="p-2 text-slate-400 hover:text-rose-600"
                  aria-label="Hapus catatan sikap"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* LKPD & Bahan Ajar */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddMaterial}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 h-fit"
          >
            <h3 className="font-display font-semibold text-base">Tambah LKPD / Bahan Ajar</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Kelas</label>
                <select
                  value={matClassId}
                  onChange={(e) => setMatClassId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Jenis</label>
                <select
                  value={matType}
                  onChange={(e) => setMatType(e.target.value as LearningMaterial['material_type'])}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="LKPD">LKPD</option>
                  <option value="Bahan Ajar">Bahan Ajar</option>
                  <option value="Presentasi">Presentasi</option>
                  <option value="Tautan">Tautan</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Judul</label>
              <input
                type="text"
                required
                value={matTitle}
                onChange={(e) => setMatTitle(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Topik / Bab</label>
              <input
                type="text"
                required
                value={matTopic}
                onChange={(e) => setMatTopic(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Deskripsi</label>
              <textarea
                rows={2}
                value={matDesc}
                onChange={(e) => setMatDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Unggah Berkas (Opsional)</label>
              <label className="min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">{matFile ? matFile.name : 'Pilih berkas LKPD / modul'}</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const uploaded = await uploadFileToServer(f);
                      setMatFile({ id: uploaded.id, name: uploaded.original_name });
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Gagal unggah berkas.');
                    }
                  }}
                />
              </label>
            </div>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[var(--accent)] text-white text-sm font-semibold"
            >
              Simpan Bahan Ajar
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display font-semibold text-base">Daftar LKPD & Bahan Ajar</h3>
              <ExportButtons
                compact
                onPrint={() =>
                  printDocument({
                    title: `Daftar LKPD & Bahan Ajar — ${user.subject_name}`,
                    subtitle: `Guru: ${user.name}`,
                    headers: ['Jenis', 'Kelas', 'Topik / Bab', 'Judul', 'Deskripsi'],
                    rows: materials.map((m) => [m.material_type, m.class_name, m.topic, m.title, m.description || '-']),
                    signer: teachingSigner,
                  })
                }
                onExcel={() =>
                  exportToExcel(
                    'lkpd_bahan_ajar.xlsx',
                    'LKPD Bahan Ajar',
                    ['Jenis', 'Kelas', 'Topik / Bab', 'Judul', 'Deskripsi', 'Tautan'],
                    materials.map((m) => [
                      m.material_type,
                      m.class_name,
                      m.topic,
                      m.title,
                      m.description || '-',
                      m.external_url || '-',
                    ]),
                    { title: `Daftar LKPD & Bahan Ajar — ${user.subject_name}`, subtitle: `Guru: ${user.name}` }
                  )
                }
                onWord={() =>
                  void exportToWord(
                    'lkpd_bahan_ajar.docx',
                    `Daftar LKPD & Bahan Ajar — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Jenis', 'Kelas', 'Topik / Bab', 'Judul', 'Deskripsi'],
                    materials.map((m) => [m.material_type, m.class_name, m.topic, m.title, m.description || '-']),
                    undefined,
                    teachingSigner
                  )
                }
                onPdf={() =>
                  exportToPDF(
                    'lkpd_bahan_ajar.pdf',
                    `Daftar LKPD & Bahan Ajar — ${user.subject_name}`,
                    `Guru: ${user.name}`,
                    ['Jenis', 'Kelas', 'Topik / Bab', 'Judul', 'Deskripsi'],
                    materials.map((m) => [m.material_type, m.class_name, m.topic, m.title, m.description || '-']),
                    { signer: teachingSigner }
                  )
                }
              />
            </div>
            {materials.map((m) => (
              <div
                key={m.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-start justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500">
                    <span className="font-semibold text-[var(--accent)]">{m.material_type}</span> · {m.class_name} ·{' '}
                    {m.topic}
                  </div>
                  <h4 className="font-display font-semibold text-base">{m.title}</h4>
                  {m.description && <p className="text-sm text-slate-600 dark:text-slate-300">{m.description}</p>}
                  <div className="flex flex-wrap gap-3 pt-1">
                    {m.file_id && (
                      <button
                        type="button"
                        onClick={() => void downloadProtectedFile(m.file_id!, m.file_name || 'bahan_ajar')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{m.file_name}</span>
                        <Download className="w-3 h-3" />
                      </button>
                    )}
                    {m.external_url && (
                      <a
                        href={m.external_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Buka Tautan</span>
                      </a>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/teaching/materials/${m.id}`, { method: 'DELETE' });
                    await loadOverview();
                  }}
                  className="p-2 text-slate-400 hover:text-rose-600"
                  aria-label="Hapus materi"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {cameraOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeCameraModal}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <p className="font-display font-semibold text-sm truncate">Kamera Dokumentasi Jurnal</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!capturedShot && !cameraError && (
                  <button
                    type="button"
                    onClick={() =>
                      setCameraFacing((prev) => (prev === 'environment' ? 'user' : 'environment'))
                    }
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                    title="Ganti kamera depan atau belakang"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{cameraFacing === 'environment' ? 'Belakang' : 'Depan'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeCameraModal}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  aria-label="Tutup kamera"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-slate-950 relative aspect-[16/10] w-full flex items-center justify-center overflow-hidden">
              {capturedShot ? (
                <img
                  src={capturedShot.dataUrl}
                  alt="Hasil foto kamera"
                  className="w-full h-full object-cover"
                />
              ) : cameraError ? (
                <div className="p-6 text-center space-y-3 max-w-md">
                  <p className="text-xs text-rose-300 leading-relaxed">{cameraError}</p>
                </div>
              ) : (
                <>
                  <video
                    ref={cameraVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      cameraFacing === 'user' ? '-scale-x-100' : ''
                    }`}
                  />
                  {!cameraReady && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs text-slate-300">
                      Menghubungkan kamera...
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="px-4 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 dark:bg-slate-950/60">
              {capturedShot ? (
                <>
                  <button
                    type="button"
                    onClick={() => setCapturedShot(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Foto Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmCapturedShot()}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95"
                  >
                    <Check className="w-4 h-4" />
                    <span>Gunakan Foto Ini</span>
                  </button>
                </>
              ) : (
                <>
                  <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Kamera Perangkat</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) {
                          closeCameraModal();
                          await handleUploadSelectedImageFile(f);
                        }
                      }}
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeCameraModal}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-white dark:hover:bg-slate-800"
                    >
                      Batal
                    </button>
                    {!cameraError && (
                      <button
                        type="button"
                        disabled={!cameraReady}
                        onClick={handleCaptureCameraFrame}
                        className="min-h-[40px] px-5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Ambil Foto</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <p className="font-display font-semibold text-sm truncate">{lightboxPhoto.title}</p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void downloadProtectedFile(lightboxPhoto.fileId, lightboxPhoto.fileName)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  aria-label="Tutup pratinjau foto"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.title}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
