import { useEffect, useRef } from 'react';
import { getClientId } from './api.ts';

type SyncListener = (domains: string[]) => void;

const listeners = new Set<SyncListener>();
let activeWs: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let shouldReconnect = false;
let currentToken = '';
let currentRevokeHandler: ((reason: string) => void) | null = null;
let reconnectAttempt = 0;
let hadConnection = false;

function notifyListeners(domains: string[]) {
  for (const fn of listeners) {
    try {
      fn(domains);
    } catch {
      // ignore listener errors
    }
  }
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function openSocket() {
  if (!shouldReconnect || !currentToken) return;
  if (typeof window === 'undefined') return;

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(currentToken)}&clientId=${encodeURIComponent(getClientId())}`;

  const ws = new WebSocket(url);
  activeWs = ws;

  ws.onopen = () => {
    const isReconnect = hadConnection;
    hadConnection = true;
    reconnectAttempt = 0;
    if (isReconnect) {
      notifyListeners(['all', 'auth', 'dashboard', 'admin', 'planning', 'teaching', 'grading', 'lab', 'documents']);
    }
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(String(event.data || '{}')) as {
        type?: string;
        domains?: string[];
        reason?: string;
      };
      if (msg.type === 'sync' && Array.isArray(msg.domains)) {
        notifyListeners(msg.domains);
      } else if (msg.type === 'auth:revoked') {
        shouldReconnect = false;
        clearReconnectTimer();
        currentRevokeHandler?.(msg.reason || 'Sesi Anda diakhiri. Silakan masuk kembali.');
      }
    } catch {
      // ignore malformed messages
    }
  };

  ws.onclose = () => {
    if (activeWs === ws) activeWs = null;
    if (!shouldReconnect) return;
    const delay = Math.min(15000, 1000 * Math.pow(2, reconnectAttempt));
    reconnectAttempt++;
    clearReconnectTimer();
    reconnectTimer = setTimeout(openSocket, delay);
  };

  ws.onerror = () => {
    // onclose will handle reconnection
  };
}

export function connectRealtime(token: string, onRevoked: (reason: string) => void): void {
  disconnectRealtime();
  if (!token) return;
  shouldReconnect = true;
  currentToken = token;
  currentRevokeHandler = onRevoked;
  reconnectAttempt = 0;
  hadConnection = false;
  openSocket();
}

export function disconnectRealtime(): void {
  shouldReconnect = false;
  currentToken = '';
  currentRevokeHandler = null;
  hadConnection = false;
  clearReconnectTimer();
  if (activeWs) {
    try {
      activeWs.close();
    } catch {
      // ignore
    }
    activeWs = null;
  }
}

export function useRealtimeRefresh(domains: string[], onRefresh: () => void): void {
  const fnRef = useRef(onRefresh);
  fnRef.current = onRefresh;
  const domainsKey = domains.join('|');

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const targets = new Set(domainsKey.split('|').filter(Boolean));

    const handler: SyncListener = (incoming) => {
      const matched = incoming.some((d) => targets.has(d));
      if (!matched) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fnRef.current();
      }, 120);
    };

    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [domainsKey]);
}
