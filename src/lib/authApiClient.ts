import type {
  AuthApiResponse,
  AuthErrorResponse,
  ProfileLookupResponse,
} from '../shared/rules/authRules';

async function parseJsonSafe<T>(
  response: Response,
  fallbackError: string,
): Promise<T | AuthErrorResponse> {
  try {
    const data = (await response.json()) as T | AuthErrorResponse;
    if (data && typeof data === 'object' && 'ok' in data) {
      return data;
    }
  } catch {
    // ignore parse failure
  }
  return { ok: false, reason: fallbackError };
}

export async function postAuthRegister(params: {
  username: string;
  email: string;
  password: string;
}): Promise<AuthApiResponse> {
  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: params.username,
        email: params.email,
        password: params.password,
      }),
    });
    return parseJsonSafe(
      response,
      'Không thể đăng ký lúc này. Vui lòng thử lại.',
    );
  } catch {
    return {
      ok: false,
      reason: 'Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.',
    };
  }
}

export async function postAuthLogin(params: {
  identifier: string;
  password: string;
}): Promise<AuthApiResponse> {
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: params.identifier,
        password: params.password,
      }),
    });
    return parseJsonSafe(
      response,
      'Không thể đăng nhập lúc này. Vui lòng thử lại.',
    );
  } catch {
    return {
      ok: false,
      reason: 'Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.',
    };
  }
}

export async function getAuthProfile(
  accessToken: string,
): Promise<ProfileLookupResponse | AuthErrorResponse> {
  try {
    const response = await fetch('/api/auth/profile', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
    return parseJsonSafe(
      response,
      'Không thể kiểm tra hồ sơ tên đăng nhập lúc này.',
    );
  } catch {
    return {
      ok: false,
      reason: 'Không thể kết nối máy chủ để kiểm tra tên đăng nhập.',
    };
  }
}

export async function postClaimUsername(
  accessToken: string,
  username: string,
): Promise<ProfileLookupResponse | AuthErrorResponse> {
  try {
    const response = await fetch('/api/auth/username', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ username }),
    });
    return parseJsonSafe(
      response,
      'Không thể lưu tên đăng nhập lúc này. Vui lòng thử lại.',
    );
  } catch {
    return {
      ok: false,
      reason: 'Không thể kết nối máy chủ. Vui lòng thử lại.',
    };
  }
}
