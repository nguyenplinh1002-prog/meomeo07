import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

import { parseBooleanFlag } from '../src/shared/rules/authRules.ts';

export interface PublicSupabaseConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  configured: boolean;
  googleLoginEnabled: boolean;
  testModeEnabled: boolean;
}

export function isTestModeEnabled(): boolean {
  return parseBooleanFlag(process.env.TEST_MODE);
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getPublicSupabaseConfig(): PublicSupabaseConfig {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim();
  const rawKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const supabasePublishableKey = rawKey.startsWith('sb_secret_') ? '' : rawKey;
  const googleLoginEnabled = parseBooleanFlag(
    process.env.ENABLE_GOOGLE_LOGIN ?? process.env.VITE_ENABLE_GOOGLE_LOGIN,
  );
  const testModeEnabled = isTestModeEnabled();

  return {
    supabaseUrl,
    supabasePublishableKey,
    configured: Boolean(isValidHttpUrl(supabaseUrl) && supabasePublishableKey),
    googleLoginEnabled,
    testModeEnabled,
  };
}

let cachedAuthClient: SupabaseClient | null = null;
let cachedKeySignature = '';

/**
 * Creates a fresh stateless Supabase Auth client using ONLY SUPABASE_PUBLISHABLE_KEY
 * (never sb_secret) so concurrent signUp / signInWithPassword calls never share state.
 */
export function createStatelessPublicAuthClient(): SupabaseClient | null {
  const cfg = getPublicSupabaseConfig();
  if (!cfg.configured) {
    return null;
  }
  return createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function getServerAuthClient(): SupabaseClient | null {
  const cfg = getPublicSupabaseConfig();
  if (!cfg.configured) {
    return null;
  }
  const sig = `${cfg.supabaseUrl}|${cfg.supabasePublishableKey}`;
  if (cachedAuthClient && cachedKeySignature === sig) {
    return cachedAuthClient;
  }
  cachedAuthClient = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedKeySignature = sig;
  return cachedAuthClient;
}

export type TokenVerificationResult =
  | { ok: true; userId: string }
  | { ok: false; status: number; reason: string };

/**
 * Extracts Bearer access token from Authorization header and verifies it with Supabase Auth.
 * Always derives player_id strictly from the verified token — never trusts browser-supplied IDs.
 */
export async function verifyAccessTokenFromHeader(
  authorizationHeader: string | undefined,
): Promise<TokenVerificationResult> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      reason: 'Thiếu access token xác thực. Vui lòng đăng nhập lại.',
    };
  }

  const token = authorizationHeader.slice('Bearer '.length).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      reason: 'Access token rỗng. Vui lòng đăng nhập lại.',
    };
  }

  const client = getServerAuthClient();
  if (!client) {
    return {
      ok: false,
      status: 503,
      reason:
        'Server chưa cấu hình đúng SUPABASE_URL (dạng https://<project-ref>.supabase.co) và SUPABASE_PUBLISHABLE_KEY.',
    };
  }

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user?.id) {
    return {
      ok: false,
      status: 401,
      reason: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    };
  }

  return {
    ok: true,
    userId: data.user.id,
  };
}
