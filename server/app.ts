import express from 'express';
import type { Express, Request, Response } from 'express';
import {
  createPostgresActionStore,
  executeActionWithStore,
} from './actionService.ts';
import {
  getPublicSupabaseConfig,
  isTestModeEnabled,
  verifyAccessTokenFromHeader,
} from './auth.ts';
import { createAuthRateLimiter } from './authRateLimit.ts';
import { getDb, isDatabaseConfigured } from './db.ts';
import {
  claimOwnUsername,
  createPostgresProfileStore,
  createSupabasePasswordAuthAdapter,
  getOwnProfile,
  loginWithPassword,
  registerWithPassword,
} from './passwordAuthService.ts';

function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  const loginRateLimiter = createAuthRateLimiter({
    maxConsecutiveFailures: 5,
    lockDurationMs: 15 * 60_000,
  });
  const registerRateLimiter = createAuthRateLimiter({
    maxConsecutiveFailures: 10,
    lockDurationMs: 15 * 60_000,
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      app: 'SPOTLIGHT',
      databaseConfigured: isDatabaseConfigured(),
      supabaseAuthConfigured: getPublicSupabaseConfig().configured,
    });
  });

  // Exposes ONLY public Supabase URL, publishable key, and UI flags.
  // Never exposes DATABASE_URL or any secret key.
  app.get('/api/public-config', (_req: Request, res: Response) => {
    res.json(getPublicSupabaseConfig());
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const supabaseAuth = createSupabasePasswordAuthAdapter();
      if (!supabaseAuth) {
        res.status(503).json({
          ok: false,
          reason: 'Server chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.',
        });
        return;
      }
      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ok: false,
          reason:
            'Server chưa cấu hình DATABASE_URL (Supabase Postgres cổng 6543).',
        });
        return;
      }

      const result = await registerWithPassword(
        {
          profileStore: createPostgresProfileStore(getDb()),
          supabaseAuth,
          loginRateLimiter,
          registerRateLimiter,
        },
        req.body,
        getClientIp(req),
        Date.now(),
      );

      if (result.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
      }
      res.status(result.status).json(result.body);
    } catch {
      console.error('[SPOTLIGHT] POST /api/auth/register failed');
      res.status(500).json({
        ok: false,
        reason: 'Có lỗi máy chủ khi đăng ký tài khoản. Vui lòng thử lại sau.',
      });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const supabaseAuth = createSupabasePasswordAuthAdapter();
      if (!supabaseAuth) {
        res.status(503).json({
          ok: false,
          reason: 'Server chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.',
        });
        return;
      }
      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ok: false,
          reason:
            'Server chưa cấu hình DATABASE_URL (Supabase Postgres cổng 6543).',
        });
        return;
      }

      const result = await loginWithPassword(
        {
          profileStore: createPostgresProfileStore(getDb()),
          supabaseAuth,
          loginRateLimiter,
          registerRateLimiter,
        },
        req.body,
        getClientIp(req),
        Date.now(),
      );

      if (result.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
      }
      res.status(result.status).json(result.body);
    } catch {
      console.error('[SPOTLIGHT] POST /api/auth/login failed');
      res.status(500).json({
        ok: false,
        reason: 'Có lỗi máy chủ khi đăng nhập. Vui lòng thử lại sau.',
      });
    }
  });

  app.get('/api/auth/profile', async (req: Request, res: Response) => {
    try {
      const auth = await verifyAccessTokenFromHeader(req.headers.authorization);
      if (!auth.ok) {
        res.status(auth.status).json({
          ok: false,
          reason: auth.reason,
        });
        return;
      }
      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ok: false,
          reason:
            'Server chưa cấu hình DATABASE_URL (Supabase Postgres cổng 6543).',
        });
        return;
      }

      const result = await getOwnProfile(
        createPostgresProfileStore(getDb()),
        auth.userId,
      );
      res.status(result.status).json(result.body);
    } catch {
      console.error('[SPOTLIGHT] GET /api/auth/profile failed');
      res.status(500).json({
        ok: false,
        reason: 'Không thể kiểm tra tên đăng nhập lúc này.',
      });
    }
  });

  app.post('/api/auth/username', async (req: Request, res: Response) => {
    try {
      const auth = await verifyAccessTokenFromHeader(req.headers.authorization);
      if (!auth.ok) {
        res.status(auth.status).json({
          ok: false,
          reason: auth.reason,
        });
        return;
      }
      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ok: false,
          reason:
            'Server chưa cấu hình DATABASE_URL (Supabase Postgres cổng 6543).',
        });
        return;
      }

      const result = await claimOwnUsername(
        createPostgresProfileStore(getDb()),
        auth.userId,
        req.body,
      );
      res.status(result.status).json(result.body);
    } catch {
      console.error('[SPOTLIGHT] POST /api/auth/username failed');
      res.status(500).json({
        ok: false,
        reason: 'Không thể lưu tên đăng nhập lúc này. Vui lòng thử lại.',
      });
    }
  });

  // Single gameplay gateway (including activityId = "SYNC" for state reads).
  app.post('/api/action', async (req: Request, res: Response) => {
    try {
      const auth = await verifyAccessTokenFromHeader(req.headers.authorization);
      if (!auth.ok) {
        res.status(auth.status).json({
          ok: false,
          reason: auth.reason,
        });
        return;
      }

      if (!isDatabaseConfigured()) {
        res.status(503).json({
          ok: false,
          reason:
            'Server chưa cấu hình DATABASE_URL (Supabase Postgres cổng 6543).',
        });
        return;
      }

      const store = createPostgresActionStore(getDb());
      const nowMs = Date.now();
      const result = await executeActionWithStore(
        store,
        auth.userId,
        req.body,
        nowMs,
        { testModeEnabled: isTestModeEnabled() },
      );

      res.status(result.status).json(result.body);
    } catch (error) {
      const pgCode =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code ?? '')
          : '';
      console.error('[SPOTLIGHT] POST /api/action error:', error);
      if (pgCode === '42703' || pgCode === '42501') {
        res.status(503).json({
          ok: false,
          reason:
            'Cơ sở dữ liệu chưa cập nhật bảng mới. Vui lòng chạy file supabase/migrations/0003_daily_loop_progress.sql trong Supabase SQL Editor rồi thử lại.',
        });
        return;
      }
      res.status(500).json({
        ok: false,
        reason: 'Có lỗi máy chủ khi xử lý hành động. Chưa có chỉ số nào bị trừ.',
      });
    }
  });

  return app;
}
