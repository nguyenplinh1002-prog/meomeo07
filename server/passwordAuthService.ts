import type { Sql } from 'postgres';
import {
  classifyLoginIdentifier,
  GENERIC_LOGIN_ERROR,
  validateEmail,
  validatePassword,
  validateUsername,
  type AuthApiResponse,
  type AuthSessionTokens,
  type ProfileLookupResponse,
} from '../src/shared/rules/authRules.ts';
import { createStatelessPublicAuthClient } from './auth.ts';
import type { AuthRateLimiter } from './authRateLimit.ts';

export interface ProfileStore {
  isUsernameTaken(username: string): Promise<boolean>;
  findEmailByUsername(
    username: string,
  ): Promise<{ userId: string; username: string; email: string } | null>;
  findUsernameByUserId(userId: string): Promise<string | null>;
  insertProfile(
    userId: string,
    username: string,
  ): Promise<
    | { ok: true }
    | { ok: false; code: 'duplicate_username' | 'already_has_username' | 'error' }
  >;
}

export type SupabaseSignUpResult =
  | { ok: true; userId: string; session: AuthSessionTokens | null }
  | {
      ok: false;
      code: 'already_registered' | 'weak_password' | 'rate_limited' | 'error';
    };

export type SupabaseSignInResult =
  | { ok: true; userId: string; session: AuthSessionTokens }
  | { ok: false };

export interface SupabasePasswordAuthAdapter {
  signUp(email: string, password: string): Promise<SupabaseSignUpResult>;
  signInWithPassword(email: string, password: string): Promise<SupabaseSignInResult>;
}

export interface AuthHttpResult<T = AuthApiResponse> {
  status: number;
  body: T;
  retryAfterSeconds?: number;
}

export interface PasswordAuthDependencies {
  profileStore: ProfileStore;
  supabaseAuth: SupabasePasswordAuthAdapter;
  loginRateLimiter: AuthRateLimiter;
  registerRateLimiter: AuthRateLimiter;
}

function getPgErrorInfo(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const obj = error as Record<string, unknown>;
  return {
    code: typeof obj.code === 'string' ? obj.code : undefined,
    constraint:
      typeof obj.constraint_name === 'string'
        ? obj.constraint_name
        : typeof obj.constraint === 'string'
          ? obj.constraint
          : undefined,
  };
}

/**
 * Postgres implementation of ProfileStore using parameterized queries only.
 * Resolves username -> auth.users.email strictly on the server; never exposes emails to clients.
 */
export function createPostgresProfileStore(sql: Sql): ProfileStore {
  return {
    async isUsernameTaken(username: string): Promise<boolean> {
      const rows = await sql<Array<{ found: number }>>`
        select 1 as found
        from public.profiles
        where username = ${username}
        limit 1
      `;
      return rows.length > 0;
    },

    async findEmailByUsername(username: string) {
      const rows = await sql<
        Array<{ user_id: string; username: string; email: string | null }>
      >`
        select p.user_id, p.username, u.email
        from public.profiles p
        join auth.users u on u.id = p.user_id
        where p.username = ${username}
        limit 1
      `;
      if (rows.length === 0 || !rows[0].email) {
        return null;
      }
      return {
        userId: String(rows[0].user_id),
        username: String(rows[0].username),
        email: String(rows[0].email).trim().toLowerCase(),
      };
    },

    async findUsernameByUserId(userId: string): Promise<string | null> {
      const rows = await sql<Array<{ username: string }>>`
        select username
        from public.profiles
        where user_id = ${userId}::uuid
        limit 1
      `;
      return rows.length > 0 ? String(rows[0].username) : null;
    },

    async insertProfile(userId: string, username: string) {
      try {
        await sql`
          insert into public.profiles (user_id, username)
          values (${userId}::uuid, ${username})
        `;
        return { ok: true };
      } catch (error) {
        const pgErr = getPgErrorInfo(error);
        if (pgErr.code === '23505') {
          if (pgErr.constraint && pgErr.constraint.includes('pkey')) {
            return { ok: false, code: 'already_has_username' };
          }
          return { ok: false, code: 'duplicate_username' };
        }
        return { ok: false, code: 'error' };
      }
    },
  };
}

/**
 * Supabase Auth adapter using ONLY SUPABASE_PUBLISHABLE_KEY (never sb_secret).
 * Never stores or logs passwords.
 */
export function createSupabasePasswordAuthAdapter(): SupabasePasswordAuthAdapter | null {
  const probe = createStatelessPublicAuthClient();
  if (!probe) {
    return null;
  }

  return {
    async signUp(email: string, password: string): Promise<SupabaseSignUpResult> {
      const client = createStatelessPublicAuthClient();
      if (!client) {
        return { ok: false, code: 'error' };
      }
      const { data, error } = await client.auth.signUp({ email, password });

      if (error) {
        const msg = (error.message ?? '').toLowerCase();
        const code = (error.code ?? '').toLowerCase();
        if (
          code === 'user_already_exists' ||
          code === 'email_exists' ||
          msg.includes('already registered') ||
          msg.includes('already exists')
        ) {
          return { ok: false, code: 'already_registered' };
        }
        if (code === 'weak_password' || msg.includes('password')) {
          return { ok: false, code: 'weak_password' };
        }
        if (error.status === 429 || code === 'over_request_rate_limit') {
          return { ok: false, code: 'rate_limited' };
        }
        return { ok: false, code: 'error' };
      }

      const user = data.user;
      if (!user?.id) {
        return { ok: false, code: 'error' };
      }

      // Supabase returns empty identities array when email already exists and confirm-email is enabled.
      if (Array.isArray(user.identities) && user.identities.length === 0) {
        return { ok: false, code: 'already_registered' };
      }

      const session: AuthSessionTokens | null =
        data.session?.access_token && data.session?.refresh_token
          ? {
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            }
          : null;

      return {
        ok: true,
        userId: user.id,
        session,
      };
    },

    async signInWithPassword(
      email: string,
      password: string,
    ): Promise<SupabaseSignInResult> {
      const client = createStatelessPublicAuthClient();
      if (!client) {
        return { ok: false };
      }
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (
        error ||
        !data.user?.id ||
        !data.session?.access_token ||
        !data.session?.refresh_token
      ) {
        return { ok: false };
      }

      return {
        ok: true,
        userId: data.user.id,
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        },
      };
    },
  };
}

/**
 * POST /api/auth/register handler logic.
 * Validates username/email/password, checks username uniqueness, registers via Supabase Auth
 * (publishable key), and inserts into public.profiles. If profile insert fails after signUp,
 * gracefully flags needsUsername=true so the user can choose a username right away or on next login.
 */
export async function registerWithPassword(
  deps: PasswordAuthDependencies,
  rawBody: unknown,
  clientIp: string,
  nowMs: number,
): Promise<AuthHttpResult> {
  const ipKey = `reg_ip:${clientIp || 'unknown'}`;
  const rateCheck = deps.registerRateLimiter.check([ipKey], nowMs);
  if (!rateCheck.allowed) {
    return {
      status: 429,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
      body: {
        ok: false,
        reason:
          rateCheck.reason ??
          'Bạn đã thử đăng ký quá nhiều lần liên tiếp. Vui lòng thử lại sau.',
      },
    };
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      status: 400,
      body: { ok: false, reason: 'Dữ liệu đăng ký không hợp lệ.' },
    };
  }

  const body = rawBody as Record<string, unknown>;
  const usernameCheck = validateUsername(body.username);
  if (!usernameCheck.ok) {
    return { status: 400, body: { ok: false, reason: usernameCheck.reason } };
  }

  const emailCheck = validateEmail(body.email);
  if (!emailCheck.ok) {
    return { status: 400, body: { ok: false, reason: emailCheck.reason } };
  }

  const passwordCheck = validatePassword(body.password);
  if (!passwordCheck.ok) {
    return { status: 400, body: { ok: false, reason: passwordCheck.reason } };
  }

  const taken = await deps.profileStore.isUsernameTaken(usernameCheck.username);
  if (taken) {
    deps.registerRateLimiter.recordFailure([ipKey], nowMs);
    return {
      status: 409,
      body: {
        ok: false,
        reason: 'Tên đăng nhập đã có người sử dụng. Vui lòng chọn tên khác.',
      },
    };
  }

  const signUpRes = await deps.supabaseAuth.signUp(
    emailCheck.email,
    passwordCheck.password,
  );
  if (!signUpRes.ok) {
    deps.registerRateLimiter.recordFailure([ipKey], nowMs);
    if (signUpRes.code === 'already_registered') {
      return {
        status: 409,
        body: {
          ok: false,
          reason: 'Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.',
        },
      };
    }
    if (signUpRes.code === 'weak_password') {
      return {
        status: 400,
        body: {
          ok: false,
          reason: 'Mật khẩu chưa đủ mạnh. Vui lòng chọn mật khẩu tối thiểu 8 ký tự.',
        },
      };
    }
    if (signUpRes.code === 'rate_limited') {
      return {
        status: 429,
        body: {
          ok: false,
          reason: 'Hệ thống đang giới hạn tốc độ đăng ký. Vui lòng thử lại sau ít phút.',
        },
      };
    }
    return {
      status: 500,
      body: {
        ok: false,
        reason: 'Không thể tạo tài khoản lúc này. Vui lòng thử lại sau.',
      },
    };
  }

  // Save username into public.profiles; if this step fails, allow recovery via needsUsername=true
  const profileInsert = await deps.profileStore.insertProfile(
    signUpRes.userId,
    usernameCheck.username,
  );
  const profileSaved = profileInsert.ok;
  deps.registerRateLimiter.reset([ipKey]);

  if (!signUpRes.session) {
    return {
      status: 200,
      body: {
        ok: true,
        session: null,
        username: profileSaved ? usernameCheck.username : null,
        needsUsername: !profileSaved,
        needsEmailConfirmation: true,
        message: profileSaved
          ? 'Đăng ký thành công. Vui lòng kiểm tra email để xác nhận tài khoản rồi đăng nhập.'
          : 'Tài khoản đã được tạo nhưng chưa lưu được tên đăng nhập. Sau khi xác nhận email và đăng nhập, bạn sẽ được hỏi lại tên đăng nhập.',
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      session: signUpRes.session,
      username: profileSaved ? usernameCheck.username : null,
      needsUsername: !profileSaved,
      message: profileSaved
        ? undefined
        : 'Tài khoản đã được tạo nhưng chưa lưu được tên đăng nhập. Vui lòng chọn lại tên đăng nhập để tiếp tục.',
    },
  };
}

/**
 * POST /api/auth/login handler logic.
 * Accepts username OR email + password. Resolves username -> email strictly on server,
 * calls Supabase Auth with publishable key, never exposes any email, enforces rate limit
 * on consecutive failures, and always returns GENERIC_LOGIN_ERROR on bad credentials.
 */
export async function loginWithPassword(
  deps: PasswordAuthDependencies,
  rawBody: unknown,
  clientIp: string,
  nowMs: number,
): Promise<AuthHttpResult> {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      status: 400,
      body: { ok: false, reason: 'Dữ liệu đăng nhập không hợp lệ.' },
    };
  }

  const body = rawBody as Record<string, unknown>;
  const rawIdentifier =
    typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
  const rawPassword = typeof body.password === 'string' ? body.password : '';

  if (!rawIdentifier || !rawPassword) {
    return {
      status: 400,
      body: {
        ok: false,
        reason: 'Vui lòng nhập đầy đủ tên đăng nhập hoặc email và mật khẩu.',
      },
    };
  }

  const rateKeys = [`login_ip:${clientIp || 'unknown'}`, `login_id:${rawIdentifier}`];
  const rateCheck = deps.loginRateLimiter.check(rateKeys, nowMs);
  if (!rateCheck.allowed) {
    return {
      status: 429,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
      body: {
        ok: false,
        reason:
          rateCheck.reason ??
          'Bạn đã thử sai quá nhiều lần liên tiếp. Vui lòng thử lại sau.',
      },
    };
  }

  const classified = classifyLoginIdentifier(rawIdentifier);
  if (!classified.ok) {
    const failed = deps.loginRateLimiter.recordFailure(rateKeys, nowMs);
    if (!failed.allowed) {
      return {
        status: 429,
        retryAfterSeconds: failed.retryAfterSeconds,
        body: { ok: false, reason: failed.reason ?? GENERIC_LOGIN_ERROR },
      };
    }
    return { status: 401, body: { ok: false, reason: GENERIC_LOGIN_ERROR } };
  }

  let resolvedEmail: string | null = null;
  let knownUsername: string | null = null;

  if (classified.kind === 'email') {
    resolvedEmail = classified.value;
  } else {
    const profileMatch = await deps.profileStore.findEmailByUsername(classified.value);
    if (!profileMatch) {
      const failed = deps.loginRateLimiter.recordFailure(rateKeys, nowMs);
      if (!failed.allowed) {
        return {
          status: 429,
          retryAfterSeconds: failed.retryAfterSeconds,
          body: { ok: false, reason: failed.reason ?? GENERIC_LOGIN_ERROR },
        };
      }
      return { status: 401, body: { ok: false, reason: GENERIC_LOGIN_ERROR } };
    }
    resolvedEmail = profileMatch.email;
    knownUsername = profileMatch.username;
  }

  const signInRes = await deps.supabaseAuth.signInWithPassword(
    resolvedEmail,
    rawPassword,
  );
  if (!signInRes.ok) {
    const failed = deps.loginRateLimiter.recordFailure(rateKeys, nowMs);
    if (!failed.allowed) {
      return {
        status: 429,
        retryAfterSeconds: failed.retryAfterSeconds,
        body: { ok: false, reason: failed.reason ?? GENERIC_LOGIN_ERROR },
      };
    }
    return { status: 401, body: { ok: false, reason: GENERIC_LOGIN_ERROR } };
  }

  // Successful login -> reset consecutive failure counters
  deps.loginRateLimiter.reset(rateKeys);

  const username =
    knownUsername ?? (await deps.profileStore.findUsernameByUserId(signInRes.userId));

  return {
    status: 200,
    body: {
      ok: true,
      session: signInRes.session,
      username,
      needsUsername: !username,
    },
  };
}

/**
 * GET /api/auth/profile logic for the authenticated user (never returns any email).
 */
export async function getOwnProfile(
  profileStore: ProfileStore,
  userId: string,
): Promise<AuthHttpResult<ProfileLookupResponse>> {
  const username = await profileStore.findUsernameByUserId(userId);
  return {
    status: 200,
    body: {
      ok: true,
      username,
      needsUsername: !username,
    },
  };
}

/**
 * POST /api/auth/username logic when a previously registered user is missing a profile username.
 */
export async function claimOwnUsername(
  profileStore: ProfileStore,
  userId: string,
  rawBody: unknown,
): Promise<AuthHttpResult<ProfileLookupResponse | { ok: false; reason: string }>> {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      status: 400,
      body: { ok: false, reason: 'Dữ liệu tên đăng nhập không hợp lệ.' },
    };
  }

  const body = rawBody as Record<string, unknown>;
  const usernameCheck = validateUsername(body.username);
  if (!usernameCheck.ok) {
    return { status: 400, body: { ok: false, reason: usernameCheck.reason } };
  }

  const existingOwn = await profileStore.findUsernameByUserId(userId);
  if (existingOwn) {
    return {
      status: 200,
      body: {
        ok: true,
        username: existingOwn,
        needsUsername: false,
      },
    };
  }

  const inserted = await profileStore.insertProfile(userId, usernameCheck.username);
  if (!inserted.ok) {
    if (inserted.code === 'already_has_username') {
      const current = await profileStore.findUsernameByUserId(userId);
      return {
        status: 200,
        body: {
          ok: true,
          username: current,
          needsUsername: !current,
        },
      };
    }
    if (inserted.code === 'duplicate_username') {
      return {
        status: 409,
        body: {
          ok: false,
          reason: 'Tên đăng nhập đã có người sử dụng. Vui lòng chọn tên khác.',
        },
      };
    }
    return {
      status: 500,
      body: {
        ok: false,
        reason: 'Không thể lưu tên đăng nhập lúc này. Vui lòng thử lại.',
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      username: usernameCheck.username,
      needsUsername: false,
    },
  };
}
