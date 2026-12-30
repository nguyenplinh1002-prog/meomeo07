/**
 * Pure authentication input validation & normalization rules for SPOTLIGHT.
 * No system clock reads, no network calls (docs/RULES.md).
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Exact generic login failure message required to prevent account enumeration.
 */
export const GENERIC_LOGIN_ERROR = 'Tên đăng nhập hoặc mật khẩu không đúng';

export interface AuthSessionTokens {
  access_token: string;
  refresh_token: string;
}

export interface AuthSuccessResponse {
  ok: true;
  session: AuthSessionTokens | null;
  username: string | null;
  needsUsername: boolean;
  needsEmailConfirmation?: boolean;
  message?: string;
}

export interface AuthErrorResponse {
  ok: false;
  reason: string;
}

export type AuthApiResponse = AuthSuccessResponse | AuthErrorResponse;

export interface ProfileLookupResponse {
  ok: true;
  username: string | null;
  needsUsername: boolean;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(
  raw: unknown,
): { ok: true; username: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      reason: 'Vui lòng nhập tên đăng nhập.',
    };
  }
  const normalized = normalizeUsername(raw);
  if (!USERNAME_PATTERN.test(normalized)) {
    return {
      ok: false,
      reason:
        'Tên đăng nhập phải từ 3 đến 20 ký tự, chỉ gồm chữ cái a-z, số 0-9 và dấu gạch dưới (_).',
    };
  }
  return { ok: true, username: normalized };
}

export function validateEmail(
  raw: unknown,
): { ok: true; email: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      reason: 'Vui lòng nhập địa chỉ email.',
    };
  }
  const normalized = normalizeEmail(raw);
  if (normalized.length === 0 || normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    return {
      ok: false,
      reason: 'Địa chỉ email không hợp lệ.',
    };
  }
  return { ok: true, email: normalized };
}

export function validatePassword(
  raw: unknown,
): { ok: true; password: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string' || raw.length < PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      reason: `Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`,
    };
  }
  if (raw.length > PASSWORD_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Mật khẩu tối đa ${PASSWORD_MAX_LENGTH} ký tự.`,
    };
  }
  return { ok: true, password: raw };
}

export function classifyLoginIdentifier(
  raw: unknown,
): { ok: true; kind: 'email' | 'username'; value: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string') {
    return { ok: false, reason: GENERIC_LOGIN_ERROR };
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254) {
    return { ok: false, reason: GENERIC_LOGIN_ERROR };
  }

  if (trimmed.includes('@')) {
    const emailCheck = validateEmail(trimmed);
    if (!emailCheck.ok) {
      return { ok: false, reason: GENERIC_LOGIN_ERROR };
    }
    return { ok: true, kind: 'email', value: emailCheck.email };
  }

  const usernameCheck = validateUsername(trimmed);
  if (!usernameCheck.ok) {
    return { ok: false, reason: GENERIC_LOGIN_ERROR };
  }
  return { ok: true, kind: 'username', value: usernameCheck.username };
}

export function parseBooleanFlag(raw: string | undefined): boolean {
  if (!raw) {
    return false;
  }
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}
