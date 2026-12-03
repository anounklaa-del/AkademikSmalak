import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { db, uploadsDir } from './db.ts';
import {
  createSession,
  deleteSession,
  hashPassword,
  requireAdmin,
  requireAuth,
  requireGuru,
  requireLabAccess,
  teacherOwnsClass,
  teacherOwnsStudent,
  verifyPassword,
} from './auth.ts';
import { computeGradeMetrics } from './seed.ts';
import { deriveGradeLevel, parseStudentCsvText } from './csvStudents.ts';
import { SUPABASE_RLS_SQL } from './supabaseSchema.ts';
import {
  emitRealtimeToAdmins,
  emitRealtimeToAllGurus,
  emitRealtimeToUser,
  revokeUserSockets,
} from './realtime.ts';

const ALLOWED_EXTS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.txt',
  '.csv',
]);

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ALLOWED_EXTS.has(ext) ? ext : '.bin'}`);
  },
});

const uploadFile = multer({
  storage: diskStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error('Format file tidak didukung. Gunakan PDF, Office, gambar (JPG/PNG), atau CSV/TXT.'));
      return;
    }
    cb(null, true);
  },
});

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function getActiveAcademicYear() {
  return db.prepare('SELECT * FROM academic_years WHERE is_active = 1 LIMIT 1').get() as
    | { id: number; name: string; semester: string; is_active: number; start_date: string; end_date: string }
    | undefined;
}

function getTeacherClasses(teacherId: number) {
  return db
    .prepare(
      `SELECT c.id, c.name, c.grade_level, c.jurusan, c.academic_year_id,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
       FROM classes c
       INNER JOIN teacher_classes tc ON tc.class_id = c.id
       WHERE tc.teacher_id = ?
       ORDER BY c.name ASC`
    )
    .all(teacherId);
}

function asCleanStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function registerRoutes(app: Express): void {
  const api = express.Router();
  api.use(express.json({ limit: '2mb' }));

  // Real-time WebSocket broadcast on successful state mutations
  api.use((req: Request, res: Response, next) => {
    const method = req.method.toUpperCase();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      next();
      return;
    }

    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 400) return;
      const rawClientId = req.headers['x-client-id'];
      const clientId = typeof rawClientId === 'string' ? rawClientId.trim().slice(0, 80) : undefined;
      const p = req.path;

      if (p.startsWith('/planning') && req.user) {
        emitRealtimeToUser(req.user.id, ['planning', 'dashboard'], clientId);
      } else if (p.startsWith('/teaching') && req.user) {
        emitRealtimeToUser(req.user.id, ['teaching', 'dashboard'], clientId);
      } else if (p.startsWith('/grading') && req.user) {
        emitRealtimeToUser(req.user.id, ['grading', 'dashboard'], clientId);
      } else if (p.startsWith('/lab') && req.user) {
        emitRealtimeToUser(req.user.id, ['lab', 'dashboard'], clientId);
      } else if (p.startsWith('/documents') && req.user) {
        emitRealtimeToUser(req.user.id, ['documents', 'dashboard'], clientId);
      } else if (p.startsWith('/admin')) {
        emitRealtimeToAdmins(['admin', 'dashboard'], clientId);
        emitRealtimeToAllGurus(['auth', 'dashboard', 'planning', 'teaching', 'grading'], clientId);
      }
    });

    next();
  });

  // =========================================================================
  // 1. AUTHENTICATION & PASSWORD RESET
  // =========================================================================
  api.post('/auth/login', (req: Request, res: Response) => {
    const identifier = asCleanStr(req.body?.username ?? req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
      return;
    }

    const userRow = db
      .prepare(
        `SELECT u.id, u.name, u.username, u.email, u.nip, u.password_hash, u.role, u.subject_id, u.is_active,
                s.name AS subject_name, s.code AS subject_code,
                COALESCE(s.accent_color, '#4F46E5') AS accent_color,
                COALESCE(s.has_lab, 0) AS has_lab
         FROM users u
         LEFT JOIN subjects s ON s.id = u.subject_id
         WHERE LOWER(u.username) = ?
            OR LOWER(u.email) = ?
            OR (u.role = 'admin' AND LOWER(u.name) = ?)`
      )
      .get(identifier, identifier, identifier) as
      | {
          id: number;
          name: string;
          username: string;
          email: string;
          nip: string;
          password_hash: string;
          role: 'admin' | 'guru';
          subject_id: number | null;
          is_active: number;
          subject_name: string | null;
          subject_code: string | null;
          accent_color: string;
          has_lab: number;
        }
      | undefined;

    if (!userRow) {
      res.status(401).json({ error: 'Username atau kata sandi salah.' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'Akun Anda dinonaktifkan oleh Admin Sekolah.' });
      return;
    }

    const envAdminPass = process.env.ADMIN_PASSCODE?.trim();
    const valid =
      verifyPassword(password, userRow.password_hash) ||
      (userRow.role === 'admin' && Boolean(envAdminPass) && password === envAdminPass);

    if (!valid) {
      res.status(401).json({ error: 'Username atau kata sandi salah.' });
      return;
    }

    const token = createSession(userRow.id);
    const activeYear = getActiveAcademicYear();
    const classes = userRow.role === 'guru' ? getTeacherClasses(userRow.id) : [];

    res.json({
      token,
      user: {
        id: userRow.id,
        name: userRow.name,
        username: userRow.username || userRow.email.split('@')[0],
        email: userRow.email,
        nip: userRow.nip,
        role: userRow.role,
        subject_id: userRow.subject_id,
        subject_name: userRow.subject_name,
        subject_code: userRow.subject_code,
        accent_color: userRow.role === 'admin' ? '#4F46E5' : userRow.accent_color,
        has_lab: Boolean(userRow.has_lab),
      },
      activeYear,
      classes,
    });
  });

  api.post('/auth/logout', requireAuth, (req: Request, res: Response) => {
    if (req.sessionToken) deleteSession(req.sessionToken);
    res.json({ ok: true });
  });

  api.get('/auth/me', requireAuth, (req: Request, res: Response) => {
    const activeYear = getActiveAcademicYear();
    const classes = req.user!.role === 'guru' ? getTeacherClasses(req.user!.id) : [];
    res.json({ user: req.user, activeYear, classes });
  });

  api.post('/auth/request-reset', (req: Request, res: Response) => {
    const identifier = asCleanStr(req.body?.username ?? req.body?.email, 120).toLowerCase();
    if (!identifier) {
      res.status(400).json({ error: 'Masukkan username akun Anda.' });
      return;
    }
    const user = db
      .prepare(
        `SELECT id, email FROM users
         WHERE LOWER(username) = ? OR LOWER(email) = ? OR (role = 'admin' AND LOWER(name) = ?)`
      )
      .get(identifier, identifier, identifier) as { id: number; email: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Username tidak terdaftar di sistem sekolah.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = Date.now() + 15 * 60 * 1000;
    db.prepare('INSERT INTO password_resets (email, reset_code, expires_at, used) VALUES (?, ?, ?, 0)').run(
      user.email.toLowerCase(),
      code,
      expiresAt
    );

    res.json({
      message: 'Kode verifikasi reset kata sandi telah dibuat (berlaku 15 menit).',
      previewResetCode: code,
    });
  });

  api.post('/auth/reset-password', (req: Request, res: Response) => {
    const identifier = asCleanStr(req.body?.username ?? req.body?.email, 120).toLowerCase();
    const code = asCleanStr(req.body?.code, 16);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!identifier || !code || newPassword.length < 8) {
      res.status(400).json({
        error: 'Username, kode reset, dan kata sandi baru (minimal 8 karakter) wajib diisi.',
      });
      return;
    }

    const user = db
      .prepare(
        `SELECT id, email FROM users
         WHERE LOWER(username) = ? OR LOWER(email) = ? OR (role = 'admin' AND LOWER(name) = ?)`
      )
      .get(identifier, identifier, identifier) as { id: number; email: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, expires_at, used FROM password_resets
         WHERE LOWER(email) = ? AND reset_code = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(user.email.toLowerCase(), code) as { id: number; expires_at: number; used: number } | undefined;

    if (!row || row.used || Date.now() > row.expires_at) {
      res.status(400).json({ error: 'Kode reset tidak valid atau sudah kedaluwarsa.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(row.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    revokeUserSockets(user.id, 'Kata sandi telah direset. Silakan masuk kembali.');

    res.json({ ok: true, message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru.' });
  });

  api.post('/auth/change-password', requireAuth, (req: Request, res: Response) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi lama dan kata sandi baru (minimal 8 karakter) wajib diisi.' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as
      | { password_hash: string }
      | undefined;
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user!.id);
    res.json({ ok: true, message: 'Kata sandi berhasil diubah.' });
  });

  // =========================================================================
  // 2. FILE UPLOAD & CONFINED DOWNLOAD
  // =========================================================================
  api.post('/files/upload', requireAuth, (req: Request, res: Response) => {
    uploadFile.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Gagal mengunggah berkas.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Pilih berkas terlebih dahulu.' });
        return;
      }
      const info = db
        .prepare(
          `INSERT INTO uploaded_files (owner_id, original_name, stored_name, mime_type, size_bytes)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(req.user!.id, req.file.originalname, req.file.filename, req.file.mimetype, req.file.size);

      res.json({
        file: {
          id: Number(info.lastInsertRowid),
          original_name: req.file.originalname,
          mime_type: req.file.mimetype,
          size_bytes: req.file.size,
        },
      });
    });
  });

  api.get('/files/:id', requireAuth, (req: Request, res: Response) => {
    const fileId = Number(req.params.id);
    const row = db.prepare('SELECT * FROM uploaded_files WHERE id = ?').get(fileId) as
      | { id: number; owner_id: number; original_name: string; stored_name: string; mime_type: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Berkas tidak ditemukan.' });
      return;
    }
    if (row.owner_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengakses berkas milik guru lain.' });
      return;
    }

    const resolvedPath = path.resolve(uploadsDir, row.stored_name);
    if (!resolvedPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Berkas fisik tidak ditemukan di server.' });
      return;
    }

    res.download(resolvedPath, row.original_name);
  });

  // =========================================================================
  // 3. TEACHER CLASSES & STUDENTS (STRICT ISOLATION)
  // =========================================================================
  api.get('/my-classes', requireAuth, requireGuru, (req: Request, res: Response) => {
    res.json({ classes: getTeacherClasses(req.user!.id) });
  });

  api.get('/students', requireAuth, (req: Request, res: Response) => {
    const classId = Number(req.query.class_id);
    if (!classId) {
      res.status(400).json({ error: 'Parameter class_id wajib diisi.' });
      return;
    }
    if (req.user!.role === 'guru' && !teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Kelas ini bukan bagian dari kelas yang Anda ampu.' });
      return;
    }
    const students = db
      .prepare('SELECT id, nis, name, gender, class_id FROM students WHERE class_id = ? ORDER BY name ASC')
      .all(classId);
    res.json({ students });
  });

  // =========================================================================
  // 4. DASHBOARD (TEACHER & ADMIN)
  // =========================================================================
  api.get('/dashboard', requireAuth, (req: Request, res: Response) => {
    const activeYear = getActiveAcademicYear();
    if (req.user!.role === 'admin') {
      const counts = {
        teachers: (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'guru'").get() as { c: number }).c,
        subjects: (db.prepare('SELECT COUNT(*) AS c FROM subjects').get() as { c: number }).c,
        classes: (db.prepare('SELECT COUNT(*) AS c FROM classes').get() as { c: number }).c,
        students: (db.prepare('SELECT COUNT(*) AS c FROM students').get() as { c: number }).c,
      };
      res.json({ role: 'admin', activeYear, counts });
      return;
    }

    const tid = req.user!.id;
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const weekday = today.getDay() === 0 ? 1 : today.getDay();

    const todaySchedules = db
      .prepare(
        `SELECT ts.*, c.name AS class_name
         FROM teaching_schedules ts
         INNER JOIN classes c ON c.id = ts.class_id
         WHERE ts.teacher_id = ? AND ts.day_of_week = ?
         ORDER BY ts.start_time ASC`
      )
      .all(tid, weekday);

    const incompleteCurriculum = db
      .prepare(
        `SELECT id, doc_type, title, class_level, status, due_date
         FROM curriculum_docs
         WHERE teacher_id = ? AND status != 'Selesai'
         ORDER BY CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date ASC`
      )
      .all(tid) as Array<{
      id: number;
      doc_type: string;
      title: string;
      class_level: string;
      status: string;
      due_date: string;
    }>;

    const incompleteDocs = db
      .prepare(
        `SELECT id, category, title, status, due_date
         FROM teacher_documents
         WHERE teacher_id = ? AND status != 'Lengkap'
         ORDER BY CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date ASC`
      )
      .all(tid) as Array<{ id: number; category: string; title: string; status: string; due_date: string }>;

    const pendingTasks = [
      ...incompleteCurriculum.map((c) => ({
        id: `curr-${c.id}`,
        module: 'perencanaan',
        category: c.doc_type,
        title: c.title,
        status: c.status,
        due_date: c.due_date,
      })),
      ...incompleteDocs.map((d) => ({
        id: `doc-${d.id}`,
        module: 'dokumen',
        category: d.category,
        title: d.title,
        status: d.status,
        due_date: d.due_date,
      })),
    ];

    // Attendance summary per class
    const attendanceByClass = db
      .prepare(
        `SELECT c.id AS class_id, c.name AS class_name,
                SUM(CASE WHEN a.status = 'H' THEN 1 ELSE 0 END) AS hadir,
                SUM(CASE WHEN a.status = 'I' THEN 1 ELSE 0 END) AS izin,
                SUM(CASE WHEN a.status = 'S' THEN 1 ELSE 0 END) AS sakit,
                SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) AS alpa,
                COUNT(a.id) AS total
         FROM classes c
         INNER JOIN teacher_classes tc ON tc.class_id = c.id AND tc.teacher_id = ?
         LEFT JOIN attendances a ON a.class_id = c.id AND a.teacher_id = ?
         GROUP BY c.id, c.name
         ORDER BY c.name ASC`
      )
      .all(tid, tid) as Array<{
      class_id: number;
      class_name: string;
      hadir: number;
      izin: number;
      sakit: number;
      alpa: number;
      total: number;
    }>;

    // Grades summary per class
    const gradesByClass = db
      .prepare(
        `SELECT c.id AS class_id, c.name AS class_name,
                ROUND(AVG(g.final_score), 1) AS avg_score,
                SUM(CASE WHEN g.status = 'Pengayaan' THEN 1 ELSE 0 END) AS pengayaan,
                SUM(CASE WHEN g.status = 'Tuntas' THEN 1 ELSE 0 END) AS tuntas,
                SUM(CASE WHEN g.status = 'Remedial' THEN 1 ELSE 0 END) AS remedial,
                COUNT(g.id) AS total
         FROM classes c
         INNER JOIN teacher_classes tc ON tc.class_id = c.id AND tc.teacher_id = ?
         LEFT JOIN grades g ON g.class_id = c.id AND g.teacher_id = ?
         GROUP BY c.id, c.name
         ORDER BY c.name ASC`
      )
      .all(tid, tid) as Array<{
      class_id: number;
      class_name: string;
      avg_score: number | null;
      pengayaan: number;
      tuntas: number;
      remedial: number;
      total: number;
    }>;

    // Completeness indicators
    const totalCurr = (
      db.prepare('SELECT COUNT(*) AS c FROM curriculum_docs WHERE teacher_id = ?').get(tid) as { c: number }
    ).c;
    const doneCurr = (
      db
        .prepare("SELECT COUNT(*) AS c FROM curriculum_docs WHERE teacher_id = ? AND status = 'Selesai'")
        .get(tid) as { c: number }
    ).c;
    const journalCount = (
      db.prepare('SELECT COUNT(*) AS c FROM teaching_journals WHERE teacher_id = ?').get(tid) as { c: number }
    ).c;
    const gradeCount = (
      db.prepare('SELECT COUNT(*) AS c FROM grades WHERE teacher_id = ?').get(tid) as { c: number }
    ).c;
    const totalStudents = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM students s
           INNER JOIN teacher_classes tc ON tc.class_id = s.class_id
           WHERE tc.teacher_id = ?`
        )
        .get(tid) as { c: number }
    ).c;
    const totalDocs = (
      db.prepare('SELECT COUNT(*) AS c FROM teacher_documents WHERE teacher_id = ?').get(tid) as { c: number }
    ).c;
    const doneDocs = (
      db
        .prepare("SELECT COUNT(*) AS c FROM teacher_documents WHERE teacher_id = ? AND status = 'Lengkap'")
        .get(tid) as { c: number }
    ).c;

    const planningPct = totalCurr > 0 ? Math.round((doneCurr / totalCurr) * 100) : 0;
    const teachingPct = journalCount > 0 ? Math.min(100, journalCount * 25) : 0;
    const gradingPct = totalStudents > 0 ? Math.min(100, Math.round((gradeCount / totalStudents) * 100)) : 0;
    const docsPct = totalDocs > 0 ? Math.round((doneDocs / totalDocs) * 100) : 0;
    const overallCompleteness = Math.round((planningPct + teachingPct + gradingPct + docsPct) / 4);

    const totalAtt = attendanceByClass.reduce((acc, r) => acc + (r.total || 0), 0);
    const totalHadir = attendanceByClass.reduce((acc, r) => acc + (r.hadir || 0), 0);
    const attendanceRate = totalAtt > 0 ? Math.round((totalHadir / totalAtt) * 1000) / 10 : 100;

    const scoredClasses = gradesByClass.filter((g) => g.avg_score !== null);
    const overallAvgScore =
      scoredClasses.length > 0
        ? Math.round((scoredClasses.reduce((acc, g) => acc + Number(g.avg_score), 0) / scoredClasses.length) * 10) / 10
        : 0;

    res.json({
      role: 'guru',
      todayStr,
      activeYear,
      todaySchedules,
      pendingTasks,
      attendanceByClass,
      gradesByClass,
      metrics: {
        todayScheduleCount: todaySchedules.length,
        attendanceRate,
        overallAvgScore,
        overallCompleteness,
        totalStudents,
        breakdown: { planningPct, teachingPct, gradingPct, docsPct },
      },
    });
  });

  // =========================================================================
  // 5. PERENCANAAN PEMBELAJARAN (STRICT teacher_id ISOLATION)
  // =========================================================================
  api.get('/planning/overview', requireAuth, requireGuru, (req: Request, res: Response) => {
    const tid = req.user!.id;
    const calendars = db
      .prepare('SELECT * FROM academic_calendars WHERE teacher_id = ? ORDER BY event_date ASC')
      .all(tid);
    const effectiveWeeks = db
      .prepare('SELECT * FROM effective_weeks WHERE teacher_id = ? ORDER BY id ASC')
      .all(tid);
    const curriculumDocs = db
      .prepare(
        `SELECT cd.*, uf.original_name AS file_name
         FROM curriculum_docs cd
         LEFT JOIN uploaded_files uf ON uf.id = cd.file_id
         WHERE cd.teacher_id = ?
         ORDER BY cd.updated_at DESC, cd.id DESC`
      )
      .all(tid);

    res.json({ calendars, effectiveWeeks, curriculumDocs });
  });

  api.post('/planning/calendars', requireAuth, requireGuru, (req: Request, res: Response) => {
    const activeYear = getActiveAcademicYear();
    const title = asCleanStr(req.body?.title, 200);
    const eventDate = asCleanStr(req.body?.event_date, 20);
    const endDate = asCleanStr(req.body?.end_date, 20);
    const category = asCleanStr(req.body?.category, 40);
    const notes = asCleanStr(req.body?.notes, 500);
    if (!title || !eventDate || !['Efektif', 'Libur', 'Ujian', 'Kegiatan Sekolah'].includes(category)) {
      res.status(400).json({ error: 'Judul, tanggal mulai, dan kategori kalender wajib diisi dengan benar.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO academic_calendars (teacher_id, academic_year_id, title, event_date, end_date, category, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, activeYear?.id ?? 1, title, eventDate, endDate, category, notes);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/planning/calendars/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM academic_calendars WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Data kalender tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/planning/effective-weeks', requireAuth, requireGuru, (req: Request, res: Response) => {
    const activeYear = getActiveAcademicYear();
    const monthName = asCleanStr(req.body?.month_name, 50);
    const totalWeeks = Math.max(1, Math.min(6, Math.round(asNum(req.body?.total_weeks, 4))));
    const nonEff = Math.max(0, Math.min(totalWeeks, Math.round(asNum(req.body?.non_effective_weeks, 0))));
    const eff = totalWeeks - nonEff;
    const hoursPerWeek = Math.max(1, Math.min(20, Math.round(asNum(req.body?.hours_per_week, 4))));
    const notes = asCleanStr(req.body?.notes, 300);

    if (!monthName) {
      res.status(400).json({ error: 'Nama bulan wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO effective_weeks (teacher_id, academic_year_id, month_name, total_weeks, non_effective_weeks, effective_weeks, hours_per_week, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, activeYear?.id ?? 1, monthName, totalWeeks, nonEff, eff, hoursPerWeek, notes);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/planning/effective-weeks/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM effective_weeks WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Data minggu efektif tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/planning/curriculum', requireAuth, requireGuru, (req: Request, res: Response) => {
    const activeYear = getActiveAcademicYear();
    const docType = asCleanStr(req.body?.doc_type, 30);
    const classLevel = asCleanStr(req.body?.class_level, 50);
    const title = asCleanStr(req.body?.title, 250);
    const code = asCleanStr(req.body?.code, 40);
    const status = asCleanStr(req.body?.status, 30) || 'Draf';
    const dueDate = asCleanStr(req.body?.due_date, 20);
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;
    const contentObj = typeof req.body?.content === 'object' && req.body.content !== null ? req.body.content : {};

    if (!['CP', 'TP', 'ATP', 'PROTA', 'PROMES', 'MODUL_AJAR', 'KKTP'].includes(docType) || !title || !classLevel) {
      res.status(400).json({ error: 'Jenis dokumen, kelas/fase, dan judul perangkat ajar wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO curriculum_docs (teacher_id, academic_year_id, doc_type, class_level, title, code, content_json, status, due_date, file_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        activeYear?.id ?? 1,
        docType,
        classLevel,
        title,
        code,
        JSON.stringify(contentObj),
        status,
        dueDate,
        fileId
      );
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/planning/curriculum/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM curriculum_docs WHERE id = ? AND teacher_id = ?')
      .get(id, req.user!.id);
    if (!existing) {
      res.status(403).json({ error: 'Perangkat ajar tidak ditemukan atau bukan milik Anda.' });
      return;
    }

    const classLevel = asCleanStr(req.body?.class_level, 50);
    const title = asCleanStr(req.body?.title, 250);
    const code = asCleanStr(req.body?.code, 40);
    const status = asCleanStr(req.body?.status, 30) || 'Draf';
    const dueDate = asCleanStr(req.body?.due_date, 20);
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;
    const contentObj = typeof req.body?.content === 'object' && req.body.content !== null ? req.body.content : {};

    if (!title || !classLevel) {
      res.status(400).json({ error: 'Kelas/fase dan judul wajib diisi.' });
      return;
    }

    db.prepare(
      `UPDATE curriculum_docs
       SET class_level = ?, title = ?, code = ?, content_json = ?, status = ?, due_date = ?,
           file_id = COALESCE(?, file_id), updated_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`
    ).run(classLevel, title, code, JSON.stringify(contentObj), status, dueDate, fileId, id, req.user!.id);

    res.json({ ok: true });
  });

  api.delete('/planning/curriculum/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM curriculum_docs WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Perangkat ajar tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // 6. PELAKSANAAN MENGAJAR (JADWAL, PRESENSI, JURNAL, SIKAP, LKPD)
  // =========================================================================
  api.get('/teaching/overview', requireAuth, requireGuru, (req: Request, res: Response) => {
    const tid = req.user!.id;
    const schedules = db
      .prepare(
        `SELECT ts.*, c.name AS class_name
         FROM teaching_schedules ts
         INNER JOIN classes c ON c.id = ts.class_id
         WHERE ts.teacher_id = ?
         ORDER BY ts.day_of_week ASC, ts.start_time ASC`
      )
      .all(tid);

    const journals = db
      .prepare(
        `SELECT tj.*, c.name AS class_name, uf.original_name AS photo_name
         FROM teaching_journals tj
         INNER JOIN classes c ON c.id = tj.class_id
         LEFT JOIN uploaded_files uf ON uf.id = tj.photo_file_id
         WHERE tj.teacher_id = ?
         ORDER BY tj.date DESC, tj.id DESC`
      )
      .all(tid);

    const attitudes = db
      .prepare(
        `SELECT an.*, c.name AS class_name, s.name AS student_name, s.nis
         FROM attitude_notes an
         INNER JOIN classes c ON c.id = an.class_id
         INNER JOIN students s ON s.id = an.student_id
         WHERE an.teacher_id = ?
         ORDER BY an.date DESC, an.id DESC`
      )
      .all(tid);

    const materials = db
      .prepare(
        `SELECT lm.*, c.name AS class_name, uf.original_name AS file_name
         FROM learning_materials lm
         INNER JOIN classes c ON c.id = lm.class_id
         LEFT JOIN uploaded_files uf ON uf.id = lm.file_id
         WHERE lm.teacher_id = ?
         ORDER BY lm.id DESC`
      )
      .all(tid);

    const attendanceRecaps = db
      .prepare(
        `SELECT a.date, a.class_id, c.name AS class_name,
                SUM(CASE WHEN a.status = 'H' THEN 1 ELSE 0 END) AS hadir,
                SUM(CASE WHEN a.status = 'I' THEN 1 ELSE 0 END) AS izin,
                SUM(CASE WHEN a.status = 'S' THEN 1 ELSE 0 END) AS sakit,
                SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) AS alpa
         FROM attendances a
         INNER JOIN classes c ON c.id = a.class_id
         WHERE a.teacher_id = ?
         GROUP BY a.date, a.class_id, c.name
         ORDER BY a.date DESC
         LIMIT 30`
      )
      .all(tid);

    res.json({ schedules, journals, attitudes, materials, attendanceRecaps });
  });

  api.post('/teaching/schedules', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke kelas yang dipilih.' });
      return;
    }
    const dayOfWeek = Math.round(asNum(req.body?.day_of_week, 1));
    const periodLabel = asCleanStr(req.body?.period_label, 50);
    const startTime = asCleanStr(req.body?.start_time, 10);
    const endTime = asCleanStr(req.body?.end_time, 10);
    const room = asCleanStr(req.body?.room, 80) || 'Ruang Kelas';

    if (dayOfWeek < 1 || dayOfWeek > 6 || !periodLabel || !startTime || !endTime) {
      res.status(400).json({ error: 'Hari, jam pelajaran, dan waktu mulai/selesai wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO teaching_schedules (teacher_id, class_id, day_of_week, period_label, start_time, end_time, room)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, classId, dayOfWeek, periodLabel, startTime, endTime, room);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/teaching/schedules/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM teaching_schedules WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Jadwal tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.get('/teaching/attendance', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.query.class_id);
    const date = asCleanStr(req.query.date, 20);
    if (!classId || !date) {
      res.status(400).json({ error: 'Kelas dan tanggal presensi wajib diisi.' });
      return;
    }
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Kelas tersebut bukan kelas Anda.' });
      return;
    }

    const rows = db
      .prepare(
        `SELECT s.id AS student_id, s.nis, s.name, s.gender,
                COALESCE(a.status, 'H') AS status,
                COALESCE(a.note, '') AS note,
                CASE WHEN a.id IS NULL THEN 0 ELSE 1 END AS is_recorded
         FROM students s
         LEFT JOIN attendances a ON a.student_id = s.id AND a.teacher_id = ? AND a.date = ?
         WHERE s.class_id = ?
         ORDER BY s.name ASC`
      )
      .all(req.user!.id, date, classId);

    res.json({ rows });
  });

  api.post('/teaching/attendance/bulk', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    const date = asCleanStr(req.body?.date, 20);
    const records = Array.isArray(req.body?.records) ? req.body.records : [];

    if (!classId || !date || records.length === 0) {
      res.status(400).json({ error: 'Kelas, tanggal, dan daftar presensi siswa wajib diisi.' });
      return;
    }
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Anda tidak mengampu kelas ini.' });
      return;
    }

    const upsert = db.prepare(
      `INSERT INTO attendances (teacher_id, class_id, student_id, date, status, note)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(teacher_id, student_id, date)
       DO UPDATE SET status = excluded.status, note = excluded.note`
    );

    const allowedStatuses = new Set(['H', 'I', 'S', 'A']);
    db.exec('BEGIN');
    try {
      for (const rec of records) {
        const studentId = Number(rec.student_id);
        const status = asCleanStr(rec.status, 2);
        const note = asCleanStr(rec.note, 200);
        if (!allowedStatuses.has(status)) {
          throw new Error('Status presensi harus H, I, S, atau A.');
        }
        const own = teacherOwnsStudent(req.user!.id, studentId);
        if (!own.ok || own.classId !== classId) {
          throw new Error('Siswa tidak terdaftar di kelas Anda.');
        }
        upsert.run(req.user!.id, classId, studentId, date, status, note);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan presensi.' });
      return;
    }

    res.json({ ok: true, count: records.length });
  });

  api.post('/teaching/journals', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Anda tidak mengampu kelas tersebut.' });
      return;
    }
    const date = asCleanStr(req.body?.date, 20);
    const periodLabel = asCleanStr(req.body?.period_label, 50);
    const topic = asCleanStr(req.body?.topic, 250);
    const learningOutcome = asCleanStr(req.body?.learning_outcome, 500);
    const method = asCleanStr(req.body?.method, 120) || 'Diskusi & Tanya Jawab';
    const obstacles = asCleanStr(req.body?.obstacles, 500);
    const followUp = asCleanStr(req.body?.follow_up, 500);
    const status = req.body?.status === 'Tertunda' ? 'Tertunda' : 'Terlaksana';
    const rawPhotoId = req.body?.photo_file_id ? Number(req.body.photo_file_id) : null;
    let photoFileId: number | null = null;

    if (!date || !periodLabel || !topic) {
      res.status(400).json({ error: 'Tanggal, jam ke-, dan materi pokok wajib diisi.' });
      return;
    }

    if (rawPhotoId) {
      const fileRow = db
        .prepare('SELECT id, owner_id, mime_type FROM uploaded_files WHERE id = ?')
        .get(rawPhotoId) as { id: number; owner_id: number; mime_type: string } | undefined;
      if (!fileRow || fileRow.owner_id !== req.user!.id) {
        res.status(403).json({ error: 'Foto tidak ditemukan atau bukan milik Anda.' });
        return;
      }
      if (!fileRow.mime_type.startsWith('image/')) {
        res.status(400).json({ error: 'Lampiran jurnal harus berupa file gambar (JPG, PNG, atau WebP).' });
        return;
      }
      photoFileId = fileRow.id;
    }

    const attCount = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'H' THEN 1 ELSE 0 END) AS present_c,
           SUM(CASE WHEN status != 'H' THEN 1 ELSE 0 END) AS absent_c
         FROM attendances WHERE teacher_id = ? AND class_id = ? AND date = ?`
      )
      .get(req.user!.id, classId, date) as { present_c: number | null; absent_c: number | null };

    const presentCount =
      req.body?.present_count !== undefined ? Math.max(0, asNum(req.body.present_count, 0)) : attCount.present_c ?? 0;
    const absentCount =
      req.body?.absent_count !== undefined ? Math.max(0, asNum(req.body.absent_count, 0)) : attCount.absent_c ?? 0;

    const info = db
      .prepare(
        `INSERT INTO teaching_journals (teacher_id, class_id, date, period_label, topic, learning_outcome, method, obstacles, follow_up, present_count, absent_count, status, photo_file_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user!.id,
        classId,
        date,
        periodLabel,
        topic,
        learningOutcome,
        method,
        obstacles,
        followUp,
        presentCount,
        absentCount,
        status,
        photoFileId
      );
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/teaching/journals/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM teaching_journals WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Jurnal mengajar tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/teaching/attitudes', requireAuth, requireGuru, (req: Request, res: Response) => {
    const studentId = Number(req.body?.student_id);
    const own = teacherOwnsStudent(req.user!.id, studentId);
    if (!own.ok || !own.classId) {
      res.status(403).json({ error: 'Siswa tersebut tidak terdaftar di kelas yang Anda ampu.' });
      return;
    }
    const date = asCleanStr(req.body?.date, 20);
    const dimension = asCleanStr(req.body?.dimension, 100);
    const polarity = req.body?.polarity === 'Perlu Pembinaan' ? 'Perlu Pembinaan' : 'Positif';
    const note = asCleanStr(req.body?.note, 500);
    const followUp = asCleanStr(req.body?.follow_up, 400);

    if (!date || !dimension || !note) {
      res.status(400).json({ error: 'Tanggal, dimensi sikap, dan catatan observasi wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO attitude_notes (teacher_id, class_id, student_id, date, dimension, polarity, note, follow_up)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, own.classId, studentId, date, dimension, polarity, note, followUp);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/teaching/attitudes/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM attitude_notes WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Catatan sikap tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/teaching/materials', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Anda tidak mengampu kelas tersebut.' });
      return;
    }
    const title = asCleanStr(req.body?.title, 200);
    const materialType = asCleanStr(req.body?.material_type, 30);
    const topic = asCleanStr(req.body?.topic, 150);
    const description = asCleanStr(req.body?.description, 500);
    const externalUrl = asCleanStr(req.body?.external_url, 300);
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;

    if (!title || !topic || !['LKPD', 'Bahan Ajar', 'Presentasi', 'Tautan'].includes(materialType)) {
      res.status(400).json({ error: 'Judul, jenis materi, dan topik wajib diisi.' });
      return;
    }

    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      res.status(400).json({ error: 'Tautan eksternal harus diawali https:// atau http://' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO learning_materials (teacher_id, class_id, title, material_type, topic, description, external_url, file_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, classId, title, materialType, topic, description, externalUrl, fileId);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/teaching/materials/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM learning_materials WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Materi tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // 7. PENILAIAN (BANK SOAL, KISI-KISI, RUBRIK, NILAI OTOMATIS, ANALISIS)
  // =========================================================================
  api.get('/grading/overview', requireAuth, requireGuru, (req: Request, res: Response) => {
    const tid = req.user!.id;
    const questions = db
      .prepare('SELECT * FROM question_bank WHERE teacher_id = ? ORDER BY id DESC')
      .all(tid);
    const blueprints = db
      .prepare('SELECT * FROM exam_blueprints WHERE teacher_id = ? ORDER BY id DESC')
      .all(tid);
    const rubrics = db
      .prepare('SELECT * FROM rubrics WHERE teacher_id = ? ORDER BY id DESC')
      .all(tid);

    res.json({ questions, blueprints, rubrics });
  });

  api.post('/grading/questions', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classLevel = asCleanStr(req.body?.class_level, 40);
    const qType = req.body?.question_type === 'Uraian' ? 'Uraian' : 'PG';
    const difficulty = ['Mudah', 'Sedang', 'Sulit'].includes(req.body?.difficulty) ? req.body.difficulty : 'Sedang';
    const tpCode = asCleanStr(req.body?.tp_code, 40);
    const qText = asCleanStr(req.body?.question_text, 1000);
    const options = Array.isArray(req.body?.options) ? req.body.options.map((o: unknown) => asCleanStr(o, 200)) : [];
    const answerKey = asCleanStr(req.body?.answer_key, 500);

    if (!classLevel || !qText) {
      res.status(400).json({ error: 'Tingkat kelas dan teks soal wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO question_bank (teacher_id, class_level, question_type, difficulty, tp_code, question_text, options_json, answer_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, classLevel, qType, difficulty, tpCode, qText, JSON.stringify(options), answerKey);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/grading/questions/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM question_bank WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Soal tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/grading/blueprints', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classLevel = asCleanStr(req.body?.class_level, 40);
    const examName = asCleanStr(req.body?.exam_name, 150);
    const tpCode = asCleanStr(req.body?.tp_code, 40);
    const indicator = asCleanStr(req.body?.indicator, 400);
    const cognitiveLevel = asCleanStr(req.body?.cognitive_level, 60) || 'C2 - Memahami';
    const qType = req.body?.question_type === 'Uraian' ? 'Uraian' : 'PG';
    const qNumbers = asCleanStr(req.body?.question_numbers, 50);

    if (!classLevel || !examName || !indicator) {
      res.status(400).json({ error: 'Nama asesmen, kelas, dan indikator soal wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO exam_blueprints (teacher_id, class_level, exam_name, tp_code, indicator, cognitive_level, question_type, question_numbers)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, classLevel, examName, tpCode, indicator, cognitiveLevel, qType, qNumbers);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/grading/blueprints/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM exam_blueprints WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Kisi-kisi tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/grading/rubrics', requireAuth, requireGuru, (req: Request, res: Response) => {
    const title = asCleanStr(req.body?.title, 200);
    const classLevel = asCleanStr(req.body?.class_level, 40);
    const criteria = Array.isArray(req.body?.criteria) ? req.body.criteria : [];
    const maxScore = Math.max(10, Math.min(100, Math.round(asNum(req.body?.max_score, 100))));

    if (!title || !classLevel || criteria.length === 0) {
      res.status(400).json({ error: 'Judul rubrik, kelas, dan minimal 1 kriteria penilaian wajib diisi.' });
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO rubrics (teacher_id, title, class_level, criteria_json, max_score)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, title, classLevel, JSON.stringify(criteria), maxScore);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/grading/rubrics/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM rubrics WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Rubrik tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.get('/grading/scores', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.query.class_id);
    if (!classId) {
      res.status(400).json({ error: 'Pilih kelas terlebih dahulu.' });
      return;
    }
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Anda tidak memiliki akses nilai untuk kelas ini.' });
      return;
    }

    const activeYear = getActiveAcademicYear();
    const yearId = activeYear?.id ?? 1;
    const settingRow = db
      .prepare(
        `SELECT kktp FROM grading_kkm_settings
         WHERE teacher_id = ? AND class_id = ? AND academic_year_id = ?`
      )
      .get(req.user!.id, classId, yearId) as { kktp: number } | undefined;

    const rows = db
      .prepare(
        `SELECT s.id AS student_id, s.nis, s.name AS student_name, s.gender,
                COALESCE(g.f1, 0) AS f1, COALESCE(g.f2, 0) AS f2, COALESCE(g.f3, 0) AS f3,
                COALESCE(g.slm, 0) AS slm, COALESCE(g.sas, 0) AS sas,
                COALESCE(g.kktp, ks.kktp, 75) AS kktp,
                COALESCE(g.final_score, 0) AS final_score,
                COALESCE(g.predicate, 'D') AS predicate,
                COALESCE(g.status, 'Remedial') AS status,
                COALESCE(g.report_description, '') AS report_description,
                COALESCE(g.remedial_note, '') AS remedial_note
         FROM students s
         LEFT JOIN grades g ON g.student_id = s.id AND g.teacher_id = ? AND g.academic_year_id = ?
         LEFT JOIN grading_kkm_settings ks ON ks.class_id = s.class_id AND ks.teacher_id = ? AND ks.academic_year_id = ?
         WHERE s.class_id = ?
         ORDER BY s.name ASC`
      )
      .all(req.user!.id, yearId, req.user!.id, yearId, classId) as Array<{ kktp: number }>;

    const classKkm = settingRow?.kktp ?? rows[0]?.kktp ?? 75;
    res.json({ rows, class_kkm: classKkm });
  });

  api.post('/grading/scores/save', requireAuth, requireGuru, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!classId || items.length === 0) {
      res.status(400).json({ error: 'Data nilai siswa tidak valid.' });
      return;
    }
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Akses ditolak. Kelas ini bukan milik Anda.' });
      return;
    }

    const activeYear = getActiveAcademicYear();
    const yearId = activeYear?.id ?? 1;
    const subjectName = req.user!.subject_name || 'Mata Pelajaran';

    const upsert = db.prepare(
      `INSERT INTO grades (teacher_id, class_id, student_id, academic_year_id, f1, f2, f3, slm, sas, kktp, final_score, predicate, status, report_description, remedial_note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(teacher_id, student_id, academic_year_id)
       DO UPDATE SET f1 = excluded.f1, f2 = excluded.f2, f3 = excluded.f3, slm = excluded.slm, sas = excluded.sas,
                     kktp = excluded.kktp, final_score = excluded.final_score, predicate = excluded.predicate,
                     status = excluded.status, report_description = excluded.report_description,
                     remedial_note = excluded.remedial_note, updated_at = datetime('now')`
    );

    const clampScore = (v: unknown) => Math.max(0, Math.min(100, Math.round(asNum(v, 0) * 10) / 10));

    db.exec('BEGIN');
    try {
      for (const item of items) {
        const studentId = Number(item.student_id);
        const own = teacherOwnsStudent(req.user!.id, studentId);
        if (!own.ok || own.classId !== classId) {
          throw new Error('Siswa bukan bagian dari kelas yang Anda ampu.');
        }
        const stRow = db.prepare('SELECT name FROM students WHERE id = ?').get(studentId) as { name: string };
        const f1 = clampScore(item.f1);
        const f2 = clampScore(item.f2);
        const f3 = clampScore(item.f3);
        const slm = clampScore(item.slm);
        const sas = clampScore(item.sas);
        const kktp = Math.max(1, Math.min(100, clampScore(item.kktp ?? 75)));

        const calc = computeGradeMetrics(f1, f2, f3, slm, sas, kktp, stRow.name, subjectName);
        const customDesc = asCleanStr(item.report_description, 500);
        const remNote = asCleanStr(item.remedial_note, 300);

        upsert.run(
          req.user!.id,
          classId,
          studentId,
          yearId,
          f1,
          f2,
          f3,
          slm,
          sas,
          kktp,
          calc.finalScore,
          calc.predicate,
          calc.status,
          customDesc || calc.reportDescription,
          remNote
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan nilai.' });
      return;
    }

    res.json({ ok: true });
  });

  api.post('/grading/kkm', requireAuth, requireGuru, (req: Request, res: Response) => {
    const scope = req.body?.scope === 'all' ? 'all' : 'class';
    const classId = Number(req.body?.class_id);
    const rawKkm = Number(req.body?.kkm);
    if (!Number.isFinite(rawKkm) || rawKkm < 1 || rawKkm > 100) {
      res.status(400).json({ error: 'Nilai KKM harus berada pada rentang 1 sampai 100.' });
      return;
    }
    const kkm = Math.round(rawKkm * 10) / 10;

    let targetClassIds: number[] = [];
    if (scope === 'class') {
      if (!classId || !teacherOwnsClass(req.user!.id, classId)) {
        res.status(403).json({ error: 'Akses ditolak. Kelas tidak valid atau bukan milik Anda.' });
        return;
      }
      targetClassIds = [classId];
    } else {
      const owned = db
        .prepare('SELECT class_id FROM teacher_classes WHERE teacher_id = ?')
        .all(req.user!.id) as Array<{ class_id: number }>;
      targetClassIds = owned.map((r) => r.class_id);
    }

    const activeYear = getActiveAcademicYear();
    const yearId = activeYear?.id ?? 1;
    const subjectName = req.user!.subject_name || 'Mata Pelajaran';

    const upsertSetting = db.prepare(
      `INSERT INTO grading_kkm_settings (teacher_id, class_id, academic_year_id, kktp)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(teacher_id, class_id, academic_year_id)
       DO UPDATE SET kktp = excluded.kktp`
    );
    const selectGrades = db.prepare(
      `SELECT g.id, g.f1, g.f2, g.f3, g.slm, g.sas, s.name AS student_name
       FROM grades g
       INNER JOIN students s ON s.id = g.student_id
       WHERE g.teacher_id = ? AND g.class_id = ? AND g.academic_year_id = ?`
    );
    const updateGrade = db.prepare(
      `UPDATE grades
       SET kktp = ?, final_score = ?, predicate = ?, status = ?, report_description = ?, updated_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`
    );

    db.exec('BEGIN');
    try {
      for (const cid of targetClassIds) {
        upsertSetting.run(req.user!.id, cid, yearId, kkm);
        const existingGrades = selectGrades.all(req.user!.id, cid, yearId) as Array<{
          id: number;
          f1: number;
          f2: number;
          f3: number;
          slm: number;
          sas: number;
          student_name: string;
        }>;
        for (const g of existingGrades) {
          const calc = computeGradeMetrics(g.f1, g.f2, g.f3, g.slm, g.sas, kkm, g.student_name, subjectName);
          updateGrade.run(kkm, calc.finalScore, calc.predicate, calc.status, calc.reportDescription, g.id, req.user!.id);
        }
      }
      db.exec('COMMIT');
      res.json({ ok: true, kkm, updatedClasses: targetClassIds.length });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'Gagal menyimpan pengaturan KKM.' });
    }
  });

  api.post('/grading/scores/clear', requireAuth, requireGuru, (req: Request, res: Response) => {
    const scope = req.body?.scope === 'all' ? 'all' : 'class';
    const classId = Number(req.body?.class_id);
    const activeYear = getActiveAcademicYear();
    const yearId = activeYear?.id ?? 1;

    if (scope === 'class') {
      if (!classId || !teacherOwnsClass(req.user!.id, classId)) {
        res.status(403).json({ error: 'Akses ditolak. Kelas tidak valid atau bukan milik Anda.' });
        return;
      }
      const info = db
        .prepare('DELETE FROM grades WHERE teacher_id = ? AND class_id = ? AND academic_year_id = ?')
        .run(req.user!.id, classId, yearId);
      res.json({ ok: true, deleted: info.changes });
      return;
    }

    const info = db
      .prepare('DELETE FROM grades WHERE teacher_id = ? AND academic_year_id = ?')
      .run(req.user!.id, yearId);
    res.json({ ok: true, deleted: info.changes });
  });

  // =========================================================================
  // 8. PRAKTIKUM (ONLY FOR LAB SUBJECTS LIKE BIOLOGI; BLOCKED FOR GEOGRAFI)
  // =========================================================================
  api.get('/lab/overview', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const tid = req.user!.id;
    const schedules = db
      .prepare(
        `SELECT ls.*, c.name AS class_name
         FROM lab_schedules ls
         INNER JOIN classes c ON c.id = ls.class_id
         WHERE ls.teacher_id = ?
         ORDER BY ls.date DESC, ls.id DESC`
      )
      .all(tid);
    const guides = db
      .prepare(
        `SELECT lg.*, uf.original_name AS file_name
         FROM lab_guides lg
         LEFT JOIN uploaded_files uf ON uf.id = lg.file_id
         WHERE lg.teacher_id = ?
         ORDER BY lg.id DESC`
      )
      .all(tid);
    const inventory = db
      .prepare('SELECT * FROM lab_inventory WHERE teacher_id = ? ORDER BY category ASC, item_name ASC')
      .all(tid);
    const damages = db
      .prepare(
        `SELECT ld.*, c.name AS class_name
         FROM lab_damage_logs ld
         LEFT JOIN classes c ON c.id = ld.class_id
         WHERE ld.teacher_id = ?
         ORDER BY ld.report_date DESC, ld.id DESC`
      )
      .all(tid);
    const rules = db
      .prepare('SELECT * FROM lab_rules WHERE teacher_id = ? ORDER BY rule_order ASC, id ASC')
      .all(tid);

    res.json({ schedules, guides, inventory, damages, rules });
  });

  api.post('/lab/schedules', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const classId = Number(req.body?.class_id);
    if (!teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Anda tidak mengampu kelas tersebut.' });
      return;
    }
    const date = asCleanStr(req.body?.date, 20);
    const timeSlot = asCleanStr(req.body?.time_slot, 40);
    const title = asCleanStr(req.body?.title, 200);
    const status = ['Terjadwal', 'Selesai', 'Dibatalkan'].includes(req.body?.status)
      ? req.body.status
      : 'Terjadwal';
    if (!date || !timeSlot || !title) {
      res.status(400).json({ error: 'Tanggal, jam, dan judul praktikum wajib diisi.' });
      return;
    }
    const info = db
      .prepare('INSERT INTO lab_schedules (teacher_id, class_id, date, time_slot, title, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.user!.id, classId, date, timeSlot, title, status);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/lab/schedules/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM lab_schedules WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Data tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/lab/guides', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const title = asCleanStr(req.body?.title, 200);
    const classLevel = asCleanStr(req.body?.class_level, 40);
    const objective = asCleanStr(req.body?.objective, 500);
    const toolsMaterials = asCleanStr(req.body?.tools_materials, 600);
    const procedureSteps = asCleanStr(req.body?.procedure_steps, 1500);
    const safetyNotes = asCleanStr(req.body?.safety_notes, 400);
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;

    if (!title || !classLevel || !objective || !procedureSteps) {
      res.status(400).json({ error: 'Judul, kelas, tujuan, dan langkah kerja praktikum wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO lab_guides (teacher_id, title, class_level, objective, tools_materials, procedure_steps, safety_notes, file_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, title, classLevel, objective, toolsMaterials, procedureSteps, safetyNotes, fileId);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/lab/guides/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM lab_guides WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Petunjuk tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/lab/inventory', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const itemName = asCleanStr(req.body?.item_name, 150);
    const category = req.body?.category === 'Bahan' ? 'Bahan' : 'Alat';
    const quantity = Math.max(0, Math.round(asNum(req.body?.quantity, 0)));
    const unit = asCleanStr(req.body?.unit, 30) || 'Buah';
    const condition = ['Baik', 'Rusak Ringan', 'Habis/Perlu Beli'].includes(req.body?.condition)
      ? req.body.condition
      : 'Baik';
    const location = asCleanStr(req.body?.location, 100) || 'Lemari Lab';

    if (!itemName) {
      res.status(400).json({ error: 'Nama alat/bahan wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO lab_inventory (teacher_id, item_name, category, quantity, unit, condition, location)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, itemName, category, quantity, unit, condition, location);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/lab/inventory/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM lab_inventory WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Data tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/lab/damages', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const itemName = asCleanStr(req.body?.item_name, 150);
    const classId = req.body?.class_id ? Number(req.body.class_id) : null;
    if (classId && !teacherOwnsClass(req.user!.id, classId)) {
      res.status(403).json({ error: 'Kelas tidak valid untuk akun Anda.' });
      return;
    }
    const reportDate = asCleanStr(req.body?.report_date, 20);
    const severity = ['Ringan', 'Sedang', 'Berat'].includes(req.body?.severity) ? req.body.severity : 'Ringan';
    const description = asCleanStr(req.body?.description, 500);
    const status = ['Dilaporkan', 'Dalam Perbaikan', 'Selesai'].includes(req.body?.status)
      ? req.body.status
      : 'Dilaporkan';

    if (!itemName || !reportDate || !description) {
      res.status(400).json({ error: 'Nama alat, tanggal lapor, dan keterangan kerusakan wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO lab_damage_logs (teacher_id, item_name, class_id, report_date, severity, description, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, itemName, classId, reportDate, severity, description, status);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.patch('/lab/damages/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const status = ['Dilaporkan', 'Dalam Perbaikan', 'Selesai'].includes(req.body?.status)
      ? req.body.status
      : 'Dilaporkan';
    const info = db
      .prepare('UPDATE lab_damage_logs SET status = ? WHERE id = ? AND teacher_id = ?')
      .run(status, Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Catatan kerusakan tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.delete('/lab/damages/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM lab_damage_logs WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Catatan kerusakan tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  api.post('/lab/rules', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const ruleOrder = Math.max(1, Math.round(asNum(req.body?.rule_order, 1)));
    const title = asCleanStr(req.body?.title, 150);
    const description = asCleanStr(req.body?.description, 500);
    if (!title || !description) {
      res.status(400).json({ error: 'Judul dan uraian tata tertib wajib diisi.' });
      return;
    }
    const info = db
      .prepare('INSERT INTO lab_rules (teacher_id, rule_order, title, description) VALUES (?, ?, ?, ?)')
      .run(req.user!.id, ruleOrder, title, description);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.delete('/lab/rules/:id', requireAuth, requireLabAccess, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM lab_rules WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Aturan tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // 9. DOKUMEN GURU (SK TUGAS, REFLEKSI, KINERJA, SERTIFIKAT)
  // =========================================================================
  api.get('/documents', requireAuth, requireGuru, (req: Request, res: Response) => {
    const docs = db
      .prepare(
        `SELECT td.*, uf.original_name AS file_name
         FROM teacher_documents td
         LEFT JOIN uploaded_files uf ON uf.id = td.file_id
         WHERE td.teacher_id = ?
         ORDER BY td.doc_date DESC, td.id DESC`
      )
      .all(req.user!.id);
    res.json({ documents: docs });
  });

  api.post('/documents', requireAuth, requireGuru, (req: Request, res: Response) => {
    const category = asCleanStr(req.body?.category, 40);
    const title = asCleanStr(req.body?.title, 200);
    const docDate = asCleanStr(req.body?.doc_date, 20);
    const dueDate = asCleanStr(req.body?.due_date, 20);
    const notes = asCleanStr(req.body?.notes, 1000);
    const status = req.body?.status === 'Draf' ? 'Draf' : 'Lengkap';
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;

    if (!['SK Tugas', 'Refleksi Mengajar', 'Dokumen Kinerja', 'Sertifikat'].includes(category) || !title || !docDate) {
      res.status(400).json({ error: 'Kategori, judul dokumen, dan tanggal wajib diisi.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO teacher_documents (teacher_id, category, title, doc_date, due_date, notes, status, file_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.user!.id, category, title, docDate, dueDate, notes, status, fileId);
    res.json({ id: Number(info.lastInsertRowid) });
  });

  api.put('/documents/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM teacher_documents WHERE id = ? AND teacher_id = ?')
      .get(id, req.user!.id);
    if (!existing) {
      res.status(403).json({ error: 'Dokumen tidak ditemukan atau bukan milik Anda.' });
      return;
    }

    const title = asCleanStr(req.body?.title, 200);
    const docDate = asCleanStr(req.body?.doc_date, 20);
    const dueDate = asCleanStr(req.body?.due_date, 20);
    const notes = asCleanStr(req.body?.notes, 1000);
    const status = req.body?.status === 'Draf' ? 'Draf' : 'Lengkap';
    const fileId = req.body?.file_id ? Number(req.body.file_id) : null;

    if (!title || !docDate) {
      res.status(400).json({ error: 'Judul dan tanggal wajib diisi.' });
      return;
    }

    db.prepare(
      `UPDATE teacher_documents
       SET title = ?, doc_date = ?, due_date = ?, notes = ?, status = ?,
           file_id = COALESCE(?, file_id), updated_at = datetime('now')
       WHERE id = ? AND teacher_id = ?`
    ).run(title, docDate, dueDate, notes, status, fileId, id, req.user!.id);
    res.json({ ok: true });
  });

  api.delete('/documents/:id', requireAuth, requireGuru, (req: Request, res: Response) => {
    const info = db
      .prepare('DELETE FROM teacher_documents WHERE id = ? AND teacher_id = ?')
      .run(Number(req.params.id), req.user!.id);
    if (info.changes === 0) {
      res.status(403).json({ error: 'Dokumen tidak ditemukan atau bukan milik Anda.' });
      return;
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // 10. ADMIN SEKOLAH (AKUN GURU, MAPEL, KELAS, SISWA, TAHUN AJARAN, IMPOR EXCEL)
  // =========================================================================
  api.get('/admin/overview', requireAuth, requireAdmin, (_req: Request, res: Response) => {
    const academicYears = db.prepare('SELECT * FROM academic_years ORDER BY is_active DESC, id DESC').all();
    const subjects = db.prepare('SELECT * FROM subjects ORDER BY name ASC').all();
    const classes = db
      .prepare(
        `SELECT c.*, ay.name AS academic_year_name, ay.semester,
                (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count
         FROM classes c
         INNER JOIN academic_years ay ON ay.id = c.academic_year_id
         ORDER BY c.name ASC`
      )
      .all();

    const teachersRaw = db
      .prepare(
        `SELECT u.id, u.name, u.username, u.email, u.nip, u.role, u.subject_id, u.is_active,
                s.name AS subject_name, s.accent_color, s.has_lab
         FROM users u
         LEFT JOIN subjects s ON s.id = u.subject_id
         WHERE u.role = 'guru'
         ORDER BY u.name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const teachers = teachersRaw.map((t) => {
      const assigned = db
        .prepare('SELECT class_id FROM teacher_classes WHERE teacher_id = ?')
        .all(Number(t.id)) as Array<{ class_id: number }>;
      return { ...t, class_ids: assigned.map((a) => a.class_id) };
    });

    const students = db
      .prepare(
        `SELECT s.*, c.name AS class_name, c.jurusan AS class_jurusan
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         ORDER BY c.name ASC, s.name ASC`
      )
      .all();

    res.json({ academicYears, subjects, classes, teachers, students });
  });

  api.post('/admin/academic-years', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const name = asCleanStr(req.body?.name, 30);
    const semester = req.body?.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const startDate = asCleanStr(req.body?.start_date, 20);
    const endDate = asCleanStr(req.body?.end_date, 20);
    const isActive = req.body?.is_active ? 1 : 0;

    if (!name || !startDate || !endDate) {
      res.status(400).json({ error: 'Nama tahun ajaran, tanggal mulai, dan tanggal selesai wajib diisi.' });
      return;
    }

    db.exec('BEGIN');
    try {
      if (isActive) db.prepare('UPDATE academic_years SET is_active = 0').run();
      const info = db
        .prepare('INSERT INTO academic_years (name, semester, is_active, start_date, end_date) VALUES (?, ?, ?, ?, ?)')
        .run(name, semester, isActive, startDate, endDate);
      db.exec('COMMIT');
      res.json({ id: Number(info.lastInsertRowid) });
    } catch {
      db.exec('ROLLBACK');
      res.status(500).json({ error: 'Gagal menyimpan tahun ajaran.' });
    }
  });

  api.patch('/admin/academic-years/:id/activate', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE academic_years SET is_active = 0').run();
      const info = db.prepare('UPDATE academic_years SET is_active = 1 WHERE id = ?').run(id);
      if (info.changes === 0) throw new Error('Tahun ajaran tidak ditemukan.');
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: err instanceof Error ? err.message : 'Gagal mengaktifkan.' });
    }
  });

  api.post('/admin/subjects', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const code = asCleanStr(req.body?.code, 16).toUpperCase();
    const name = asCleanStr(req.body?.name, 80);
    const accentColor = asCleanStr(req.body?.accent_color, 20) || '#059669';
    const hasLab = req.body?.has_lab ? 1 : 0;

    if (!code || !name) {
      res.status(400).json({ error: 'Kode dan nama mata pelajaran wajib diisi.' });
      return;
    }
    try {
      const info = db
        .prepare('INSERT INTO subjects (code, name, accent_color, has_lab) VALUES (?, ?, ?, ?)')
        .run(code, name, accentColor, hasLab);
      res.json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(400).json({ error: 'Kode atau nama mata pelajaran sudah digunakan.' });
    }
  });

  api.delete('/admin/subjects/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    db.prepare('DELETE FROM subjects WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  api.post('/admin/classes', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const name = asCleanStr(req.body?.name, 40);
    const gradeLevel = asCleanStr(req.body?.grade_level, 20);
    const jurusan = asCleanStr(req.body?.jurusan, 40);
    const activeYear = getActiveAcademicYear();
    const academicYearId = req.body?.academic_year_id ? Number(req.body.academic_year_id) : activeYear?.id ?? 1;

    if (!name || !gradeLevel) {
      res.status(400).json({ error: 'Nama kelas dan tingkat kelas wajib diisi.' });
      return;
    }
    try {
      const info = db
        .prepare('INSERT INTO classes (name, grade_level, jurusan, academic_year_id) VALUES (?, ?, ?, ?)')
        .run(name, gradeLevel, jurusan, academicYearId);
      res.json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(400).json({ error: 'Nama kelas sudah ada pada tahun ajaran ini.' });
    }
  });

  api.delete('/admin/classes/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    db.prepare('DELETE FROM classes WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  function generateUniqueSubjectCode(subjectName: string): string {
    const words = subjectName
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    let base = '';
    if (words.length >= 2) {
      base = words.map((w) => w[0]).join('').slice(0, 6);
      if (base.length < 2) base = words[0].slice(0, 4);
    } else if (words.length === 1) {
      base = words[0].slice(0, 4);
    }
    if (!base) base = 'MPL';

    let candidate = base;
    let suffix = 2;
    while (db.prepare('SELECT id FROM subjects WHERE UPPER(code) = ?').get(candidate)) {
      candidate = `${base.slice(0, 12)}${suffix}`;
      suffix++;
    }
    return candidate;
  }

  function resolveSubjectIdForTeacher(body: Record<string, unknown>): number | null {
    const newSubj = body?.new_subject as Record<string, unknown> | undefined;
    if (newSubj && typeof newSubj === 'object') {
      const subjName = asCleanStr(newSubj.name, 80);
      if (!subjName) {
        throw new Error('Nama mata pelajaran baru wajib diisi.');
      }

      const existingByName = db
        .prepare('SELECT id FROM subjects WHERE LOWER(name) = LOWER(?) LIMIT 1')
        .get(subjName) as { id: number } | undefined;
      if (existingByName) {
        return existingByName.id;
      }

      const rawCode = asCleanStr(newSubj.code, 16)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (rawCode) {
        const existingByCode = db
          .prepare('SELECT id FROM subjects WHERE UPPER(code) = ? LIMIT 1')
          .get(rawCode) as { id: number } | undefined;
        if (existingByCode) {
          throw new Error(`Kode mata pelajaran "${rawCode}" sudah digunakan.`);
        }
      }

      const code = rawCode || generateUniqueSubjectCode(subjName);
      const accentColor = asCleanStr(newSubj.accent_color, 20) || '#0D9488';
      const hasLab = newSubj.has_lab ? 1 : 0;

      const info = db
        .prepare('INSERT INTO subjects (code, name, accent_color, has_lab) VALUES (?, ?, ?, ?)')
        .run(code, subjName, accentColor, hasLab);
      return Number(info.lastInsertRowid);
    }

    return body?.subject_id ? Number(body.subject_id) : null;
  }

  api.post('/admin/teachers', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const name = asCleanStr(req.body?.name, 120);
    const rawIdentifier = asCleanStr(req.body?.username ?? req.body?.email, 120);
    const nip = asCleanStr(req.body?.nip, 40);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const classIds = Array.isArray(req.body?.class_ids) ? req.body.class_ids.map(Number) : [];
    const hasNewSubject = Boolean(req.body?.new_subject && typeof req.body.new_subject === 'object');
    const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

    if (!name || !rawIdentifier || password.length < 8 || (!rawSubjectId && !hasNewSubject)) {
      res.status(400).json({
        error: 'Nama, username, mata pelajaran, dan kata sandi (minimal 8 karakter) wajib diisi.',
      });
      return;
    }

    const username = rawIdentifier.includes('@') ? rawIdentifier.split('@')[0].trim() : rawIdentifier.trim();
    if (!username || /\s/.test(username)) {
      res.status(400).json({ error: 'Username tidak boleh kosong atau mengandung spasi.' });
      return;
    }
    const email = rawIdentifier.includes('@')
      ? rawIdentifier.toLowerCase()
      : `${username.toLowerCase().replace(/[^a-z0-9._-]/g, '') || 'guru'}@sekolah.local`;

    db.exec('BEGIN');
    try {
      const existingUsername = db
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
        .get(username) as { id: number } | undefined;
      if (existingUsername) {
        throw new Error(`Username "${username}" sudah digunakan.`);
      }

      const subjectId = resolveSubjectIdForTeacher((req.body ?? {}) as Record<string, unknown>);
      if (!subjectId) {
        throw new Error('Mata pelajaran wajib dipilih atau diisi.');
      }
      const info = db
        .prepare(
          `INSERT INTO users (name, username, email, nip, password_hash, role, subject_id, is_active)
           VALUES (?, ?, ?, ?, ?, 'guru', ?, 1)`
        )
        .run(name, username, email, nip, hashPassword(password), subjectId);
      const teacherId = Number(info.lastInsertRowid);
      const insertTC = db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)');
      for (const cid of classIds) insertTC.run(teacherId, cid);
      db.exec('COMMIT');
      res.json({ id: teacherId, subject_id: subjectId, username });
    } catch (err) {
      db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(400).json({ error: 'Username guru sudah terdaftar.' });
      } else {
        res.status(400).json({ error: msg || 'Username guru sudah terdaftar atau data tidak valid.' });
      }
    }
  });

  api.put('/admin/teachers/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const teacherId = Number(req.params.id);
    const name = asCleanStr(req.body?.name, 120);
    const nip = asCleanStr(req.body?.nip, 40);
    const isActive = req.body?.is_active === false ? 0 : 1;
    const classIds = Array.isArray(req.body?.class_ids) ? req.body.class_ids.map(Number) : [];
    const hasNewSubject = Boolean(req.body?.new_subject && typeof req.body.new_subject === 'object');
    const rawSubjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

    if (!name || (!rawSubjectId && !hasNewSubject)) {
      res.status(400).json({ error: 'Nama guru dan mata pelajaran wajib diisi.' });
      return;
    }

    db.exec('BEGIN');
    try {
      const subjectId = resolveSubjectIdForTeacher((req.body ?? {}) as Record<string, unknown>);
      if (!subjectId) {
        throw new Error('Mata pelajaran wajib dipilih atau diisi.');
      }
      db.prepare("UPDATE users SET name = ?, nip = ?, subject_id = ?, is_active = ? WHERE id = ? AND role = 'guru'").run(
        name,
        nip,
        subjectId,
        isActive,
        teacherId
      );
      db.prepare('DELETE FROM teacher_classes WHERE teacher_id = ?').run(teacherId);
      const insertTC = db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)');
      for (const cid of classIds) insertTC.run(teacherId, cid);
      db.exec('COMMIT');
      if (!isActive) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(teacherId);
        revokeUserSockets(teacherId, 'Akun Anda dinonaktifkan oleh Admin Sekolah.');
      } else {
        emitRealtimeToUser(teacherId, ['auth', 'dashboard', 'teaching', 'grading']);
      }
      res.json({ ok: true, subject_id: subjectId });
    } catch (err) {
      db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : '';
      res.status(400).json({ error: msg || 'Gagal memperbarui akun guru.' });
    }
  });

  api.post('/admin/teachers/:id/reset-password', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const teacherId = Number(req.params.id);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'guru'").run(
      hashPassword(newPassword),
      teacherId
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(teacherId);
    revokeUserSockets(teacherId, 'Kata sandi Anda telah direset oleh Admin Sekolah. Silakan masuk kembali.');
    res.json({ ok: true });
  });

  api.delete('/admin/teachers/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const teacherId = Number(req.params.id);
    db.prepare("DELETE FROM users WHERE id = ? AND role = 'guru'").run(teacherId);
    revokeUserSockets(teacherId, 'Akun Anda telah dihapus oleh Admin Sekolah.');
    res.json({ ok: true });
  });

  api.post('/admin/students', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const nis = asCleanStr(req.body?.nis, 30);
    const name = asCleanStr(req.body?.name, 120);
    const gender = req.body?.gender === 'P' ? 'P' : 'L';
    const classId = Number(req.body?.class_id);

    if (!nis || !name || !classId) {
      res.status(400).json({ error: 'NIS, nama siswa, dan kelas wajib diisi.' });
      return;
    }
    try {
      const info = db
        .prepare('INSERT INTO students (nis, name, gender, class_id) VALUES (?, ?, ?, ?)')
        .run(nis, name, gender, classId);
      res.json({ id: Number(info.lastInsertRowid) });
    } catch {
      res.status(400).json({ error: 'NIS sudah terdaftar atau kelas tidak valid.' });
    }
  });

  api.delete('/admin/students/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    db.prepare('DELETE FROM students WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  api.post('/admin/students/import', requireAuth, requireAdmin, (req: Request, res: Response) => {
    uploadMemory.single('file')(req, res, (err) => {
      if (err || !req.file) {
        res.status(400).json({ error: err?.message || 'Pilih file Excel (.xlsx/.xls/.csv) terlebih dahulu.' });
        return;
      }

      try {
        const ext = path.extname(req.file.originalname).toLowerCase();
        const activeYear = getActiveAcademicYear();
        const activeYearId = activeYear?.id ?? 1;

        const classes = db.prepare('SELECT id, name FROM classes').all() as Array<{ id: number; name: string }>;
        const classMap = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c.id]));

        let parsedItems: Array<{
          rowNum: number;
          nis: string;
          name: string;
          gender: 'L' | 'P';
          className: string;
          jurusan: string;
        }> = [];

        // Check custom outer-quoted exam CSV format first if .csv
        if (ext === '.csv') {
          const text = req.file.buffer.toString('utf8');
          const csvRecords = parseStudentCsvText(text);
          if (csvRecords.length > 0) {
            parsedItems = csvRecords.map((r, idx) => ({
              rowNum: idx + 2,
              nis: r.nisn,
              name: r.name,
              gender: r.gender,
              className: r.className,
              jurusan: r.jurusan,
            }));
          }
        }

        if (parsedItems.length === 0) {
          const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
          const sheetName = workbook.SheetNames[0];
          if (!sheetName) {
            res.status(400).json({ error: 'File Excel tidak memiliki lembar kerja.' });
            return;
          }
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName]);
          if (rows.length === 0) {
            res.status(400).json({ error: 'Lembar kerja Excel kosong.' });
            return;
          }
          parsedItems = rows.map((raw, idx) => {
            const nis = asCleanStr(String(raw.NIS ?? raw.nis ?? raw.NISN ?? raw.nisn ?? ''), 30);
            const name = asCleanStr(
              String(raw.Nama ?? raw.nama ?? raw['Nama Peserta'] ?? raw.Name ?? ''),
              120
            );
            const genderRaw = asCleanStr(
              String(raw['L/P'] ?? raw['Jenis Kelamin'] ?? raw.Gender ?? raw.gender ?? raw.JK ?? 'L'),
              10
            ).toUpperCase();
            const className = asCleanStr(String(raw.Kelas ?? raw.kelas ?? raw.Class ?? ''), 40);
            const jurusan = asCleanStr(String(raw.Jurusan ?? raw.jurusan ?? ''), 40);
            return {
              rowNum: idx + 2,
              nis,
              name,
              gender: genderRaw.startsWith('P') ? 'P' : 'L',
              className,
              jurusan,
            };
          });
        }

        let importedCount = 0;
        let updatedCount = 0;
        const errors: string[] = [];

        const upsertStudent = db.prepare(
          `INSERT INTO students (nis, name, gender, class_id) VALUES (?, ?, ?, ?)
           ON CONFLICT(nis) DO UPDATE SET name = excluded.name, gender = excluded.gender, class_id = excluded.class_id`
        );
        const insertClass = db.prepare(
          `INSERT INTO classes (name, grade_level, jurusan, academic_year_id) VALUES (?, ?, ?, ?)`
        );

        db.exec('BEGIN');
        for (const item of parsedItems) {
          if (!item.nis || !item.name || !item.className) {
            errors.push(`Baris ${item.rowNum}: Kolom NIS/NISN, Nama, dan Kelas wajib terisi.`);
            continue;
          }
          let classId = classMap.get(item.className.toLowerCase());
          if (!classId) {
            const info = insertClass.run(
              item.className,
              deriveGradeLevel(item.className),
              item.jurusan,
              activeYearId
            );
            classId = Number(info.lastInsertRowid);
            classMap.set(item.className.toLowerCase(), classId);
          }
          const exists = db.prepare('SELECT id FROM students WHERE nis = ?').get(item.nis);
          upsertStudent.run(item.nis, item.name, item.gender, classId);
          if (exists) updatedCount++;
          else importedCount++;
        }
        db.exec('COMMIT');

        res.json({ importedCount, updatedCount, errors });
      } catch {
        db.exec('ROLLBACK');
        res.status(400).json({ error: 'Gagal membaca file Excel/CSV. Pastikan format kolom sesuai template.' });
      }
    });
  });

  // =========================================================================
  // 11. SUPABASE RLS SCHEMA ENDPOINT
  // =========================================================================
  api.get('/guide/supabase-sql', requireAuth, (_req: Request, res: Response) => {
    res.json({ sql: SUPABASE_RLS_SQL });
  });

  app.use('/api', api);
}
