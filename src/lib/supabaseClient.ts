import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseBooleanFlag } from '../shared/rules/authRules';

export interface ClientPublicConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  configured: boolean;
  googleLoginEnabled: boolean;
  testModeEnabled: boolean;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigPromise: Promise<ClientPublicConfig> | null = null;

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Loads ONLY public Supabase URL, SUPABASE_PUBLISHABLE_KEY, and server-controlled UI flags.
 */
export async function loadPublicSupabaseConfig(): Promise<ClientPublicConfig> {
  if (cachedConfigPromise) {
    return cachedConfigPromise;
  }

  cachedConfigPromise = (async () => {
    const envUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
    const envKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
    const envGoogleEnabled = parseBooleanFlag(
      import.meta.env.VITE_ENABLE_GOOGLE_LOGIN,
    );

    try {
      const response = await fetch('/api/public-config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = (await response.json()) as Partial<ClientPublicConfig>;
        const serverUrl =
          typeof data.supabaseUrl === 'string' ? data.supabaseUrl.trim() : '';
        const serverKey =
          typeof data.supabasePublishableKey === 'string'
            ? data.supabasePublishableKey.trim()
            : '';
        const supabaseUrl = isValidHttpUrl(serverUrl) ? serverUrl : envUrl;
        const supabasePublishableKey = serverKey || envKey;
        return {
          supabaseUrl,
          supabasePublishableKey,
          configured: Boolean(
            isValidHttpUrl(supabaseUrl) && supabasePublishableKey,
          ),
          googleLoginEnabled: Boolean(data.googleLoginEnabled ?? envGoogleEnabled),
          testModeEnabled: Boolean(data.testModeEnabled),
        };
      }
    } catch {
      // Fall through to client env fallback (with testModeEnabled strictly false)
    }

    if (isValidHttpUrl(envUrl) && envKey) {
      return {
        supabaseUrl: envUrl,
        supabasePublishableKey: envKey,
        configured: true,
        googleLoginEnabled: envGoogleEnabled,
        testModeEnabled: false,
      };
    }

    return {
      supabaseUrl: '',
      supabasePublishableKey: '',
      configured: false,
      googleLoginEnabled: envGoogleEnabled,
      testModeEnabled: false,
    };
  })();

  return cachedConfigPromise;
}

export async function getBrowserSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClient) {
    return cachedClient;
  }

  const cfg = await loadPublicSupabaseConfig();
  if (!cfg.configured || !isValidHttpUrl(cfg.supabaseUrl)) {
    return null;
  }

  cachedClient = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return cachedClient;
}
