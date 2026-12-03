import {
  downloadFileFromFirestore,
  fetchFileDataFromFirestore,
  fetchFilePreviewUrlFromFirestore,
  firebaseApiFetch,
  uploadFileToFirestore,
} from './firebaseApi.ts';
import { notifyRealtimeDomains } from './realtime.ts';

let memoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;
const CLIENT_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `client-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export function getClientId(): string {
  return CLIENT_ID;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorizedCallback = fn;
}

export function triggerUnauthorized(): void {
  onUnauthorizedCallback?.();
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const result = await firebaseApiFetch<T>(path, options);
  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    if (path.startsWith('/planning')) notifyRealtimeDomains(['planning', 'dashboard']);
    else if (path.startsWith('/teaching')) notifyRealtimeDomains(['teaching', 'dashboard']);
    else if (path.startsWith('/grading')) notifyRealtimeDomains(['grading', 'dashboard']);
    else if (path.startsWith('/lab')) notifyRealtimeDomains(['lab', 'dashboard']);
    else if (path.startsWith('/documents')) notifyRealtimeDomains(['documents', 'dashboard']);
    else if (path.startsWith('/admin')) notifyRealtimeDomains(['admin', 'auth', 'dashboard']);
  }
  return result;
}

export async function uploadFileToServer(file: File): Promise<{
  id: number;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}> {
  return uploadFileToFirestore(file);
}

export async function downloadProtectedFile(fileId: number, filename?: string): Promise<void> {
  return downloadFileFromFirestore(fileId, filename);
}

export async function fetchProtectedFileUrl(fileId: number): Promise<string> {
  return fetchFilePreviewUrlFromFirestore(fileId);
}

export async function fetchProtectedFileData(fileId: number): Promise<{
  dataBase64: string;
  mimeType: string;
  originalName: string;
}> {
  return fetchFileDataFromFirestore(fileId);
}
