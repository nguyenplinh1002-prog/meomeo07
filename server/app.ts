import express from 'express';
import type { Express, Request, Response } from 'express';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      app: 'SPOTLIGHT',
    });
  });

  return app;
}
