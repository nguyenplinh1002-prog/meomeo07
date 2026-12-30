import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { initGameConfigs } from '../src/data/gameConfigs.ts';
import { createApp } from './app.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export async function startServer(): Promise<void> {
  // Validate all 16 JSON configs and log status="tam" entries on server boot
  initGameConfigs();

  const app = createApp();
  const port = Number(process.env.PORT) || 3000;
  const host = '0.0.0.0';
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    const distDir = path.join(rootDir, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      root: rootDir,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, host, () => {
    console.log(`SPOTLIGHT server listening on http://${host}:${port}`);
  });
}
