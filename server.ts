import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { initSchema } from './server/db.ts';
import { applySingleAdminMigration, seedIfEmpty, syncRealStudentsIfPlaceholder } from './server/seed.ts';
import { registerRoutes } from './server/routes.ts';
import { attachRealtimeServer } from './server/realtime.ts';

async function startServer() {
  initSchema();
  seedIfEmpty();
  syncRealStudentsIfPlaceholder();
  applySingleAdminMigration();

  const app = express();
  app.set('trust proxy', 1);

  registerRoutes(app);

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachRealtimeServer(httpServer);

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Administrasi Guru server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
