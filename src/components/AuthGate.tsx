import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  validateEmail,
  validatePassword,
  validateUsername,
} from '../shared/rules/authRules';

interface AuthGateProps {
  configured: boolean;
  googleLoginEnabled: boolean;
  loading: boolean;
  submitting: boolean;
  needsUsername: boolean;
  errorMessage: string | null;
  infoMessage: string | null;
  onLoginPassword: (identifier: string, password: string) => Promise<void>;
  onRegisterPassword: (
    username: string,
    email: string,
    password: string,
  ) => Promise<void>;
  onSubmitMissingUsername: (username: string) => Promise<void>;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onClearMessages: () => void;
}

type AuthTab = 'login' | 'register';

export function AuthGate({
  configured,
  googleLoginEnabled,
  loading,
  submitting,
  needsUsername,
  errorMessage,
  infoMessage,
  onLoginPassword,
  onRegisterPassword,
  onSubmitMissingUsername,
  onSignInGoogle,
  onSignOut,
  onClearMessages,
}: AuthGateProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const visibleError = localError ?? errorMessage;
  const isBusy = loading || submitting;

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setLocalError(null);
    onClearMessages();
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    if (!loginIdentifier.trim() || !loginPassword) {
      setLocalError('Vui lòng nhập đầy đủ tên đăng nhập hoặc email và mật khẩu.');
      return;
    }

    await onLoginPassword(loginIdentifier.trim(), loginPassword);
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    const uCheck = validateUsername(regUsername);
    if (!uCheck.ok) {
      setLocalError(uCheck.reason);
      return;
    }
    const eCheck = validateEmail(regEmail);
    if (!eCheck.ok) {
      setLocalError(eCheck.reason);
      return;
    }
    const pCheck = validatePassword(regPassword);
    if (!pCheck.ok) {
      setLocalError(pCheck.reason);
      return;
    }

    await onRegisterPassword(uCheck.username, eCheck.email, pCheck.password);
  };

  const handleRecoverySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    const uCheck = validateUsername(recoveryUsername);
    if (!uCheck.ok) {
      setLocalError(uCheck.reason);
      return;
    }

    await onSubmitMissingUsername(uCheck.username);
  };

  if (needsUsername) {
    return (
      <div
        data-testid="username-recovery-gate"
        className="min-h-full w-full px-6 py-8 flex flex-col justify-between bg-pearl"
      >
        <div className="pt-4">
          <p className="text-[11px] font-medium tracking-[0.14em] text-ink-muted select-none">
            SPOTLIGHT
          </p>
          <h1 className="mt-2 font-display text-[28px] leading-tight font-medium tracking-tight text-ink">
            Chọn tên đăng nhập
          </h1>
          <div className="mt-4 flex items-center gap-2" aria-hidden="true">
            <span className="h-[2px] w-7 rounded-full bg-blush" />
            <span className="h-px flex-1 bg-beige-border/75" />
          </div>
          <p className="mt-4 text-[14px] leading-relaxed text-ink-soft">
            Tài khoản của bạn chưa có tên đăng nhập. Hãy đặt tên đăng nhập để hoàn tất hồ sơ.
          </p>

          <form onSubmit={handleRecoverySubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="recovery-username"
                className="block text-[13px] font-medium text-ink"
              >
                Tên đăng nhập
              </label>
              <input
                id="recovery-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={recoveryUsername}
                onChange={(e) => setRecoveryUsername(e.target.value)}
                disabled={isBusy}
                placeholder="vi_du_01"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
              <p className="mt-1.5 text-[12px] text-ink-soft">
                Từ 3 đến 20 ký tự gồm chữ cái a-z, số 0-9 và dấu gạch dưới (_).
              </p>
            </div>

            {infoMessage ? (
              <div
                role="status"
                className="rounded-xl border border-beige-border bg-cream px-4 py-3 text-[13px] leading-relaxed text-ink-soft"
              >
                {infoMessage}
              </div>
            ) : null}

            {visibleError ? (
              <div
                role="alert"
                className="rounded-xl border border-blush bg-blush-soft/70 px-4 py-3 text-[13px] leading-relaxed text-blush-deep"
              >
                {visibleError}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-sea-deep text-pearl text-[14px] font-semibold tracking-tight transition-opacity duration-150 hover:opacity-95 active:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea-deep"
            >
              {submitting ? 'Đang lưu...' : 'Lưu tên đăng nhập'}
            </button>
          </form>
        </div>

        <div className="pt-6 pb-2">
          <button
            type="button"
            onClick={onSignOut}
            disabled={isBusy}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-beige-border bg-pearl text-ink-soft text-[13px] font-medium transition-colors duration-150 hover:text-ink hover:bg-cream cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
          >
            Đăng xuất
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="auth-gate"
      className="min-h-full w-full px-6 py-7 flex flex-col justify-between bg-pearl"
    >
      <div className="pt-2">
        <p className="text-[11px] font-medium tracking-[0.14em] text-ink-muted select-none">
          SPOTLIGHT
        </p>
        <h1 className="mt-1.5 font-display text-[28px] leading-tight font-medium tracking-tight text-ink">
          Bước vào ánh đèn
        </h1>
        <div className="mt-3.5 flex items-center gap-2" aria-hidden="true">
          <span className="h-[2px] w-7 rounded-full bg-blush" />
          <span className="h-px flex-1 bg-beige-border/75" />
        </div>

        <div
          role="tablist"
          aria-label="Chế độ tài khoản"
          className="mt-5 grid grid-cols-2 gap-1 p-1 rounded-xl bg-cream border border-beige-border/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'login'}
            onClick={() => switchTab('login')}
            className={`min-h-[44px] rounded-lg text-[13px] font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep ${
              tab === 'login'
                ? 'bg-pearl text-ink shadow-xs'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'register'}
            onClick={() => switchTab('register')}
            className={`min-h-[44px] rounded-lg text-[13px] font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep ${
              tab === 'register'
                ? 'bg-pearl text-ink shadow-xs'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            Đăng ký
          </button>
        </div>

        {tab === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="mt-5 space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-[13px] font-medium text-ink"
              >
                Tên đăng nhập hoặc email
              </label>
              <input
                id="login-identifier"
                name="identifier"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                disabled={isBusy}
                placeholder="ten_dang_nhap hoặc email@vidu.com"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[13px] font-medium text-ink"
              >
                Mật khẩu
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                disabled={isBusy}
                placeholder="Nhập mật khẩu"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy || !configured}
              className="w-full min-h-[48px] mt-1 px-4 py-3 rounded-xl bg-sea-deep text-pearl text-[14px] font-semibold tracking-tight transition-opacity duration-150 hover:opacity-95 active:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea-deep"
            >
              {loading
                ? 'Đang kiểm tra phiên...'
                : submitting
                  ? 'Đang đăng nhập...'
                  : 'Đăng nhập'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="register-username"
                className="block text-[13px] font-medium text-ink"
              >
                Tên đăng nhập
              </label>
              <input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                value={regUsername}
                onChange={(e) => setRegUsername(e.target.value)}
                disabled={isBusy}
                placeholder="vi_du_01"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
              <p className="mt-1 text-[12px] text-ink-soft">
                3–20 ký tự gồm a-z, 0-9 và dấu gạch dưới (_).
              </p>
            </div>

            <div>
              <label
                htmlFor="register-email"
                className="block text-[13px] font-medium text-ink"
              >
                Email
              </label>
              <input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                disabled={isBusy}
                placeholder="ban@vidu.com"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
            </div>

            <div>
              <label
                htmlFor="register-password"
                className="block text-[13px] font-medium text-ink"
              >
                Mật khẩu
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                disabled={isBusy}
                placeholder="Ít nhất 8 ký tự"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3.5 py-2.5 text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-sea-deep"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy || !configured}
              className="w-full min-h-[48px] mt-1 px-4 py-3 rounded-xl bg-sea-deep text-pearl text-[14px] font-semibold tracking-tight transition-opacity duration-150 hover:opacity-95 active:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea-deep"
            >
              {submitting ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
            </button>
          </form>
        )}

        <div className="mt-4 space-y-2.5">
          {!configured && !loading ? (
            <div
              role="status"
              className="rounded-xl border border-beige-border bg-cream px-4 py-3 text-[13px] leading-relaxed text-ink-soft"
            >
              Chưa cấu hình khóa công khai Supabase (<span className="font-medium text-ink">SUPABASE_URL</span> và{' '}
              <span className="font-medium text-ink">SUPABASE_PUBLISHABLE_KEY</span>) trong biến môi trường máy chủ.
            </div>
          ) : null}

          {infoMessage ? (
            <div
              role="status"
              className="rounded-xl border border-beige-border bg-cream px-4 py-3 text-[13px] leading-relaxed text-ink-soft"
            >
              {infoMessage}
            </div>
          ) : null}

          {visibleError ? (
            <div
              role="alert"
              className="rounded-xl border border-blush bg-blush-soft/70 px-4 py-3 text-[13px] leading-relaxed text-blush-deep"
            >
              {visibleError}
            </div>
          ) : null}
        </div>
      </div>

      {googleLoginEnabled ? (
        <div className="pt-5 pb-2 space-y-3">
          <div className="flex items-center gap-3 text-[12px] text-ink-muted">
            <span className="h-px flex-1 bg-beige-border/80" />
            <span>hoặc</span>
            <span className="h-px flex-1 bg-beige-border/80" />
          </div>
          <button
            type="button"
            onClick={onSignInGoogle}
            disabled={isBusy || !configured}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-beige-border bg-cream text-ink text-[13px] font-semibold transition-colors duration-150 hover:bg-beige/60 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sea-deep"
          >
            Đăng nhập bằng Google
          </button>
        </div>
      ) : (
        <div className="pt-4" />
      )}
    </div>
  );
}
