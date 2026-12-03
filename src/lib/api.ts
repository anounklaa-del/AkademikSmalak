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

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Client-Id', CLIENT_ID);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && path !== '/auth/login') {
    onUnauthorizedCallback?.();
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Permintaan gagal (${response.status})`);
  }
  return data as T;
}

export async function uploadFileToServer(file: File): Promise<{
  id: number;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch<{
    file: { id: number; original_name: string; mime_type: string; size_bytes: number };
  }>('/files/upload', {
    method: 'POST',
    body: form,
  });
  return res.file;
}

export async function downloadProtectedFile(fileId: number, filename?: string): Promise<void> {
  const headers = new Headers();
  if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
  const res = await fetch(`/api/files/${fileId}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Gagal mengunduh berkas.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `berkas-${fileId}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function fetchProtectedFileUrl(fileId: number): Promise<string> {
  const headers = new Headers();
  if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
  const res = await fetch(`/api/files/${fileId}`, { headers });
  if (!res.ok) {
    throw new Error('Gagal memuat pratinjau berkas.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
