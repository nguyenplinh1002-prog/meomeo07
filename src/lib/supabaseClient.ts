import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseBooleanFlag } from '../shared/rules/authRules';

export interface ClientPublicConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  configured: boolean;
  googleLoginEnabled: boolean;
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
 * Loads ONLY public Supabase URL, SUPABASE_PUBLISHABLE_KEY, and UI feature flags.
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

    if (isValidHttpUrl(envUrl) && envKey) {
      return {
        supabaseUrl: envUrl,
        supabasePublishableKey: envKey,
        configured: true,
        googleLoginEnabled: envGoogleEnabled,
      };
    }

    try {
      const response = await fetch('/api/public-config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const data = (await response.json()) as Partial<ClientPublicConfig>;
        const supabaseUrl =
          typeof data.supabaseUrl === 'string' ? data.supabaseUrl.trim() : '';
        const supabasePublishableKey =
          typeof data.supabasePublishableKey === 'string'
            ? data.supabasePublishableKey.trim()
            : '';
        return {
          supabaseUrl,
          supabasePublishableKey,
          configured: Boolean(
            data.configured &&
              isValidHttpUrl(supabaseUrl) &&
              supabasePublishableKey,
          ),
          googleLoginEnabled: Boolean(data.googleLoginEnabled),
        };
      }
    } catch {
      // Fall through to unconfigured state
    }

    return {
      supabaseUrl: '',
      supabasePublishableKey: '',
      configured: false,
      googleLoginEnabled: envGoogleEnabled,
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
