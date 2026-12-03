import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  email: string;
  nip: string;
  role: 'admin' | 'guru';
  subject_id: number | null;
  subject_name: string | null;
  subject_code: string | null;
  accent_color: string;
  has_lab: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

const SESSION_ABSOLUTE_MS = 1000 * 60 * 60 * 12; // 12 hours max
const SESSION_IDLE_MS = 1000 * 60 * 30; // 30 mins server idle timeout

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, last_active_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(token, userId, now + SESSION_ABSOLUTE_MS, now, now);
  return token;
}

export function deleteSession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getAuthUserById(userId: number): AuthUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.email, u.nip, u.role, u.subject_id, u.is_active,
              s.name AS subject_name, s.code AS subject_code,
              COALESCE(s.accent_color, '#4F46E5') AS accent_color,
              COALESCE(s.has_lab, 0) AS has_lab
       FROM users u
       LEFT JOIN subjects s ON s.id = u.subject_id
       WHERE u.id = ?`
    )
    .get(userId) as
    | {
        id: number;
        name: string;
        username: string;
        email: string;
        nip: string;
        role: 'admin' | 'guru';
        subject_id: number | null;
        is_active: number;
        subject_name: string | null;
        subject_code: string | null;
        accent_color: string;
        has_lab: number;
      }
    | undefined;

  if (!row || !row.is_active) return null;
  return {
    id: row.id,
    name: row.name,
    username: row.username || row.email.split('@')[0],
    email: row.email,
    nip: row.nip,
    role: row.role,
    subject_id: row.subject_id,
    subject_name: row.subject_name,
    subject_code: row.subject_code,
    accent_color: row.role === 'admin' ? '#4F46E5' : row.accent_color,
    has_lab: Boolean(row.has_lab),
  };
}

export function validateSessionToken(
  token: string
): { ok: true; user: AuthUser } | { ok: false; error: string } {
  if (!token) {
    return { ok: false, error: 'Sesi tidak ditemukan. Silakan masuk kembali.' };
  }

  const session = db
    .prepare('SELECT token, user_id, expires_at, last_active_at FROM sessions WHERE token = ?')
    .get(token) as
    | { token: string; user_id: number; expires_at: number; last_active_at: number }
    | undefined;

  if (!session) {
    return { ok: false, error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' };
  }

  const now = Date.now();
  if (now > session.expires_at || now - session.last_active_at > SESSION_IDLE_MS) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return { ok: false, error: 'Sesi Anda telah habis karena tidak aktif. Silakan masuk kembali.' };
  }

  const user = getAuthUserById(session.user_id);
  if (!user) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return { ok: false, error: 'Akun tidak aktif atau tidak ditemukan.' };
  }

  db.prepare('UPDATE sessions SET last_active_at = ? WHERE token = ?').run(now, token);
  return { ok: true, user };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.path.startsWith('/files/')) {
    token = req.query.token.trim();
  }

  const result = validateSessionToken(token);
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }

  req.user = result.user;
  req.sessionToken = token;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Menu ini khusus untuk Admin Sekolah.' });
    return;
  }
  next();
}

export function requireGuru(req: Request, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'guru') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus untuk akun Guru.' });
    return;
  }
  next();
}

export function requireLabAccess(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.user.role !== 'guru' || !req.user.has_lab) {
    res.status(403).json({
      error: 'Akses ditolak. Menu Praktikum hanya tersedia untuk mata pelajaran yang membutuhkan laboratorium.',
    });
    return;
  }
  next();
}

export function teacherOwnsClass(teacherId: number, classId: number): boolean {
  const row = db
    .prepare('SELECT 1 AS ok FROM teacher_classes WHERE teacher_id = ? AND class_id = ?')
    .get(teacherId, classId) as { ok: number } | undefined;
  return Boolean(row);
}

export function teacherOwnsStudent(teacherId: number, studentId: number): { ok: boolean; classId?: number } {
  const row = db
    .prepare(
      `SELECT s.class_id
       FROM students s
       INNER JOIN teacher_classes tc ON tc.class_id = s.class_id
       WHERE tc.teacher_id = ? AND s.id = ?`
    )
    .get(teacherId, studentId) as { class_id: number } | undefined;
  return row ? { ok: true, classId: row.class_id } : { ok: false };
}
