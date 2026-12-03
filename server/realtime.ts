import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { validateSessionToken, type AuthUser } from './auth.ts';

interface ClientConn {
  ws: WebSocket;
  userId: number;
  role: AuthUser['role'];
  clientId: string;
  isAlive: boolean;
}

const clients = new Set<ClientConn>();

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachRealtimeServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, meta: { user: AuthUser; clientId: string }) => {
    const conn: ClientConn = {
      ws,
      userId: meta.user.id,
      role: meta.user.role,
      clientId: meta.clientId,
      isAlive: true,
    };
    clients.add(conn);

    sendJson(ws, {
      type: 'connected',
      userId: conn.userId,
      role: conn.role,
      ts: Date.now(),
    });

    ws.on('pong', () => {
      conn.isAlive = true;
    });

    ws.on('close', () => {
      clients.delete(conn);
    });

    ws.on('error', () => {
      clients.delete(conn);
    });
  });

  const heartbeat = setInterval(() => {
    for (const conn of clients) {
      if (!conn.isAlive) {
        clients.delete(conn);
        conn.ws.terminate();
        continue;
      }
      conn.isAlive = false;
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.ping();
      }
    }
  }, 30000);
  heartbeat.unref();

  httpServer.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '/';
    let pathname = '/';
    let token = '';
    let clientId = '';

    try {
      const parsed = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
      pathname = parsed.pathname;
      token = parsed.searchParams.get('token')?.trim() || '';
      clientId = parsed.searchParams.get('clientId')?.trim().slice(0, 80) || '';
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/ws') {
      return;
    }

    const auth = validateSessionToken(token);
    if (!auth.ok) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, { user: auth.user, clientId });
    });
  });
}

export function emitRealtimeToUser(
  userId: number,
  domains: string[],
  excludeClientId?: string
): void {
  const payload = { type: 'sync', domains, ts: Date.now() };
  for (const conn of clients) {
    if (conn.userId !== userId) continue;
    if (excludeClientId && conn.clientId === excludeClientId) continue;
    sendJson(conn.ws, payload);
  }
}

export function emitRealtimeToAdmins(domains: string[], excludeClientId?: string): void {
  const payload = { type: 'sync', domains, ts: Date.now() };
  for (const conn of clients) {
    if (conn.role !== 'admin') continue;
    if (excludeClientId && conn.clientId === excludeClientId) continue;
    sendJson(conn.ws, payload);
  }
}

export function emitRealtimeToAllGurus(domains: string[], excludeClientId?: string): void {
  const payload = { type: 'sync', domains, ts: Date.now() };
  for (const conn of clients) {
    if (conn.role !== 'guru') continue;
    if (excludeClientId && conn.clientId === excludeClientId) continue;
    sendJson(conn.ws, payload);
  }
}

export function revokeUserSockets(userId: number, reason?: string): void {
  const payload = {
    type: 'auth:revoked',
    reason: reason || 'Sesi Anda diakhiri oleh server. Silakan masuk kembali.',
  };
  for (const conn of clients) {
    if (conn.userId !== userId) continue;
    sendJson(conn.ws, payload);
    clients.delete(conn);
    setTimeout(() => {
      try {
        conn.ws.close(4001, 'Session revoked');
      } catch {
        // ignore
      }
    }, 50);
  }
}
