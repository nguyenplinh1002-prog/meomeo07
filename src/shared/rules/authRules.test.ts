import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAuthRateLimiter } from '../../../server/authRateLimit.ts';
import {
  claimOwnUsername,
  getOwnProfile,
  loginWithPassword,
  registerWithPassword,
  type PasswordAuthDependencies,
  type ProfileStore,
  type SupabasePasswordAuthAdapter,
} from '../../../server/passwordAuthService.ts';
import {
  classifyLoginIdentifier,
  GENERIC_LOGIN_ERROR,
  parseBooleanFlag,
  validateEmail,
  validatePassword,
  validateUsername,
} from './authRules.ts';

function createMockAuthEnvironment(options?: { failNextProfileInsert?: boolean }) {
  let nextUserSeq = 1;
  let failNextProfileInsert = Boolean(options?.failNextProfileInsert);

  const authUsers = new Map<
    string,
    { userId: string; email: string; password: string }
  >(); // key: normalized email
  const profilesByUserId = new Map<string, string>(); // userId -> username
  const profilesByUsername = new Map<string, string>(); // username -> userId

  const profileStore: ProfileStore = {
    async isUsernameTaken(username: string) {
      return profilesByUsername.has(username);
    },

    async findEmailByUsername(username: string) {
      const userId = profilesByUsername.get(username);
      if (!userId) return null;
      for (const user of authUsers.values()) {
        if (user.userId === userId) {
          return { userId, username, email: user.email };
        }
      }
      return null;
    },

    async findUsernameByUserId(userId: string) {
      return profilesByUserId.get(userId) ?? null;
    },

    async insertProfile(userId: string, username: string) {
      if (failNextProfileInsert) {
        failNextProfileInsert = false;
        return { ok: false, code: 'error' };
      }
      if (profilesByUserId.has(userId)) {
        return { ok: false, code: 'already_has_username' };
      }
      if (profilesByUsername.has(username)) {
        return { ok: false, code: 'duplicate_username' };
      }
      profilesByUserId.set(userId, username);
      profilesByUsername.set(username, userId);
      return { ok: true };
    },
  };

  const supabaseAuth: SupabasePasswordAuthAdapter = {
    async signUp(email: string, password: string) {
      if (authUsers.has(email)) {
        return { ok: false, code: 'already_registered' };
      }
      const userId = `00000000-0000-4000-8000-${String(nextUserSeq++).padStart(12, '0')}`;
      authUsers.set(email, { userId, email, password });
      return {
        ok: true,
        userId,
        session: {
          access_token: `access_${userId}`,
          refresh_token: `refresh_${userId}`,
        },
      };
    },

    async signInWithPassword(email: string, password: string) {
      const user = authUsers.get(email);
      if (!user || user.password !== password) {
        return { ok: false };
      }
      return {
        ok: true,
        userId: user.userId,
        session: {
          access_token: `access_${user.userId}`,
          refresh_token: `refresh_${user.userId}`,
        },
      };
    },
  };

  const deps: PasswordAuthDependencies = {
    profileStore,
    supabaseAuth,
    loginRateLimiter: createAuthRateLimiter({
      maxConsecutiveFailures: 5,
      lockDurationMs: 15 * 60_000,
    }),
    registerRateLimiter: createAuthRateLimiter({
      maxConsecutiveFailures: 10,
      lockDurationMs: 15 * 60_000,
    }),
  };

  return { deps, authUsers, profilesByUserId, profilesByUsername };
}

describe('SPOTLIGHT password auth validation & feature flags', () => {
  it('Kiểm tra tên đăng nhập: 3–20 ký tự a-z, 0-9, _, không phân biệt hoa thường', () => {
    assert.deepEqual(validateUsername('Minh_99'), { ok: true, username: 'minh_99' });
    assert.deepEqual(validateUsername('  abc  '), { ok: true, username: 'abc' });
    assert.deepEqual(validateUsername('a'.repeat(20)), {
      ok: true,
      username: 'a'.repeat(20),
    });

    assert.equal(validateUsername('ab').ok, false); // quá ngắn (< 3)
    assert.equal(validateUsername('a'.repeat(21)).ok, false); // quá dài (> 20)
    assert.equal(validateUsername('minh-99').ok, false); // dấu gạch ngang không cho phép
    assert.equal(validateUsername('minh 99').ok, false); // khoảng trắng
    assert.equal(validateUsername('mính_99').ok, false); // có dấu tiếng Việt
  });

  it('Kiểm tra mật khẩu tối thiểu 8 ký tự, email và phân loại tên đăng nhập / email', () => {
    assert.equal(validatePassword('1234567').ok, false);
    assert.equal(validatePassword('12345678').ok, true);

    assert.equal(validateEmail('ban@vidu.com').ok, true);
    assert.equal(validateEmail('khong-phai-email').ok, false);

    assert.deepEqual(classifyLoginIdentifier('MINH_99'), {
      ok: true,
      kind: 'username',
      value: 'minh_99',
    });
    assert.deepEqual(classifyLoginIdentifier('Minh@ViDu.com'), {
      ok: true,
      kind: 'email',
      value: 'minh@vidu.com',
    });
  });

  it('Cờ bật/tắt nút Google mặc định là tắt (false)', () => {
    assert.equal(parseBooleanFlag(undefined), false);
    assert.equal(parseBooleanFlag(''), false);
    assert.equal(parseBooleanFlag('false'), false);
    assert.equal(parseBooleanFlag('0'), false);
    assert.equal(parseBooleanFlag('true'), true);
    assert.equal(parseBooleanFlag('1'), true);
  });
});

describe('SPOTLIGHT password auth service (/api/auth/register, /api/auth/login, recovery)', () => {
  it('Đăng ký, đăng nhập bằng cả tên đăng nhập lẫn email, từ chối trùng tên (không phân biệt hoa thường), và không lộ email', async () => {
    const { deps, authUsers } = createMockAuthEnvironment();
    const t0 = Date.parse('2026-06-20T03:00:00.000Z');

    // Đăng ký tài khoản 1
    const reg1 = await registerWithPassword(
      deps,
      {
        username: 'Sao_Sang_01',
        email: 'sao1@example.com',
        password: 'password123',
      },
      '10.0.0.1',
      t0,
    );
    assert.equal(reg1.status, 200);
    assert.equal(reg1.body.ok, true);
    if (!reg1.body.ok) return;
    assert.equal(reg1.body.username, 'sao_sang_01');
    assert.equal(reg1.body.needsUsername, false);
    assert.equal(JSON.stringify(reg1.body).includes('sao1@example.com'), false);

    // Trùng tên đăng nhập (khác hoa thường) phải bị từ chối 409 và không tạo thêm user
    const regDup = await registerWithPassword(
      deps,
      {
        username: 'sao_sang_01',
        email: 'other@example.com',
        password: 'password123',
      },
      '10.0.0.2',
      t0 + 1000,
    );
    assert.equal(regDup.status, 409);
    assert.equal(regDup.body.ok, false);
    assert.equal(authUsers.size, 1);

    // Đăng nhập bằng tên đăng nhập (không phân biệt hoa thường)
    const loginByUsername = await loginWithPassword(
      deps,
      { identifier: 'SAO_SANG_01', password: 'password123' },
      '10.0.0.1',
      t0 + 2000,
    );
    assert.equal(loginByUsername.status, 200);
    assert.equal(loginByUsername.body.ok, true);
    if (!loginByUsername.body.ok) return;
    assert.equal(loginByUsername.body.username, 'sao_sang_01');
    assert.equal(loginByUsername.body.needsUsername, false);
    assert.equal(
      JSON.stringify(loginByUsername.body).includes('sao1@example.com'),
      false,
    );

    // Đăng nhập bằng email
    const loginByEmail = await loginWithPassword(
      deps,
      { identifier: 'SAO1@example.com', password: 'password123' },
      '10.0.0.1',
      t0 + 3000,
    );
    assert.equal(loginByEmail.status, 200);
    assert.equal(loginByEmail.body.ok, true);
    if (!loginByEmail.body.ok) return;
    assert.equal(loginByEmail.body.username, 'sao_sang_01');
    assert.equal(
      loginByEmail.body.session?.access_token,
      loginByUsername.body.session?.access_token,
    );

    // Tài khoản 2 có phiên & dữ liệu riêng biệt
    const reg2 = await registerWithPassword(
      deps,
      {
        username: 'nghe_si_02',
        email: 'sao2@example.com',
        password: 'password456',
      },
      '10.0.0.3',
      t0 + 4000,
    );
    assert.equal(reg2.status, 200);
    assert.equal(reg2.body.ok, true);
    if (!reg2.body.ok) return;
    assert.notEqual(
      reg2.body.session?.access_token,
      reg1.body.session?.access_token,
    );
  });

  it('Sai tên hay sai mật khẩu đều báo chung và khóa sau 5 lần thử sai liên tiếp', async () => {
    const { deps } = createMockAuthEnvironment();
    const t0 = Date.parse('2026-06-20T03:00:00.000Z');

    await registerWithPassword(
      deps,
      {
        username: 'ca_si_01',
        email: 'casi1@example.com',
        password: 'secretpassword',
      },
      '10.0.0.1',
      t0,
    );

    // Sai tên đăng nhập
    const wrongUser = await loginWithPassword(
      deps,
      { identifier: 'khong_ton_tai', password: 'secretpassword' },
      '10.0.0.9',
      t0 + 1000,
    );
    assert.equal(wrongUser.status, 401);
    assert.equal(wrongUser.body.ok, false);
    if (!wrongUser.body.ok) {
      assert.equal(wrongUser.body.reason, GENERIC_LOGIN_ERROR);
    }

    // Sai mật khẩu 4 lần liên tiếp -> 401 chung, lần 5 -> 429 khóa
    for (let i = 1; i <= 4; i += 1) {
      const badPass = await loginWithPassword(
        deps,
        { identifier: 'ca_si_01', password: `wrong_${i}` },
        '10.0.0.8',
        t0 + i * 2000,
      );
      assert.equal(badPass.status, 401);
      assert.equal(badPass.body.ok, false);
      if (!badPass.body.ok) {
        assert.equal(badPass.body.reason, GENERIC_LOGIN_ERROR);
      }
    }

    // Lần sai thứ 5 kích hoạt giới hạn (429)
    const fifthFail = await loginWithPassword(
      deps,
      { identifier: 'ca_si_01', password: 'wrong_5' },
      '10.0.0.8',
      t0 + 10_000,
    );
    assert.equal(fifthFail.status, 429);
    assert.equal(fifthFail.body.ok, false);

    // Dù nhập đúng mật khẩu ngay lúc đang bị khóa vẫn bị chặn 429
    const blockedEvenIfRight = await loginWithPassword(
      deps,
      { identifier: 'ca_si_01', password: 'secretpassword' },
      '10.0.0.8',
      t0 + 12_000,
    );
    assert.equal(blockedEvenIfRight.status, 429);

    // Hết 15 phút khóa -> đăng nhập đúng trở lại thành công
    const afterUnlock = await loginWithPassword(
      deps,
      { identifier: 'ca_si_01', password: 'secretpassword' },
      '10.0.0.8',
      t0 + 16 * 60_000,
    );
    assert.equal(afterUnlock.status, 200);
    assert.equal(afterUnlock.body.ok, true);
  });

  it('Đăng ký xong nhưng lỗi lưu tên đăng nhập => lần đăng nhập sau hỏi lại tên và cho phép bổ sung', async () => {
    const { deps } = createMockAuthEnvironment({ failNextProfileInsert: true });
    const t0 = Date.parse('2026-06-20T03:00:00.000Z');

    // Đăng ký: Supabase Auth thành công nhưng insert profiles thất bại
    const regPartial = await registerWithPassword(
      deps,
      {
        username: 'tam_thieu',
        email: 'partial@example.com',
        password: 'password123',
      },
      '10.0.0.5',
      t0,
    );
    assert.equal(regPartial.status, 200);
    assert.equal(regPartial.body.ok, true);
    if (!regPartial.body.ok) return;
    assert.equal(regPartial.body.needsUsername, true);
    assert.equal(regPartial.body.username, null);

    // Lần đăng nhập sau bằng email -> trả về needsUsername = true để hỏi lại tên
    const loginNext = await loginWithPassword(
      deps,
      { identifier: 'partial@example.com', password: 'password123' },
      '10.0.0.5',
      t0 + 5000,
    );
    assert.equal(loginNext.status, 200);
    assert.equal(loginNext.body.ok, true);
    if (!loginNext.body.ok) return;
    assert.equal(loginNext.body.needsUsername, true);
    assert.equal(loginNext.body.username, null);

    const userId = '00000000-0000-4000-8000-000000000001';
    const beforeClaim = await getOwnProfile(deps.profileStore, userId);
    assert.equal(beforeClaim.body.needsUsername, true);

    // Người chơi chọn lại tên đăng nhập hợp lệ
    const claimed = await claimOwnUsername(deps.profileStore, userId, {
      username: 'Ten_Moi_09',
    });
    assert.equal(claimed.status, 200);
    assert.equal(claimed.body.ok, true);
    if (claimed.body.ok) {
      assert.equal(claimed.body.username, 'ten_moi_09');
      assert.equal(claimed.body.needsUsername, false);
    }

    // Từ giờ đăng nhập được bằng tên đăng nhập mới
    const loginByNewName = await loginWithPassword(
      deps,
      { identifier: 'ten_moi_09', password: 'password123' },
      '10.0.0.5',
      t0 + 10_000,
    );
    assert.equal(loginByNewName.status, 200);
    assert.equal(loginByNewName.body.ok, true);
    if (loginByNewName.body.ok) {
      assert.equal(loginByNewName.body.username, 'ten_moi_09');
      assert.equal(loginByNewName.body.needsUsername, false);
    }
  });
});
