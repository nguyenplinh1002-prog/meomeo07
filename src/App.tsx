import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppShell } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
import { getBalanceFactorsConfig } from './data/gameConfigs';
import { APP_TABS } from './data/tabs';
import { NetworkActionError, postGameAction } from './lib/apiClient';
import {
  getAuthProfile,
  postAuthLogin,
  postAuthRegister,
  postClaimUsername,
} from './lib/authApiClient';
import {
  getBrowserSupabaseClient,
  loadPublicSupabaseConfig,
} from './lib/supabaseClient';
import {
  ActivitiesScreen,
  CareerScreen,
  HomeScreen,
  SocialScreen,
  StoryScreen,
} from './screens';
import { SYNC_ACTIVITY_ID } from './shared/rules/actionRules';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
} from './shared/rules/actionTypes';
import { DEFAULT_TAB } from './shared/rules/navigationRules';
import type { HudSnapshot, TabId } from './shared/rules/types';

function createClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `k_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getActionSignature(
  payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
): string {
  return `${payload.activityId}|${payload.skillId ?? ''}|${payload.choiceId ?? ''}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>(DEFAULT_TAB);
  const [authLoading, setAuthLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [googleLoginEnabled, setGoogleLoginEnabled] = useState(false);
  const [testModeEnabled, setTestModeEnabled] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [needsUsername, setNeedsUsername] = useState(false);
  const [profileChecking, setProfileChecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  const [player, setPlayer] = useState<PlayerPublicState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [core1aActive, setCore1aActive] = useState(false);

  // Keeps the same idempotencyKey while an action is in-flight OR waiting to retry after a network drop.
  const pendingKeysRef = useRef<Map<string, string>>(new Map());
  const inFlightSignaturesRef = useRef<Set<string>>(new Set());

  const syncPlayerState = useCallback(async (accessToken: string) => {
    setSyncing(true);
    setAuthError(null);
    try {
      const response = await postGameAction(accessToken, {
        activityId: SYNC_ACTIVITY_ID,
      });
      if (response.ok) {
        setPlayer(response.player);
      } else {
        setAuthError(response.reason);
      }
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Không thể đồng bộ trạng thái nhân vật.',
      );
    } finally {
      setSyncing(false);
    }
  }, []);

  const refreshProfileAndSync = useCallback(
    async (accessToken: string) => {
      setProfileChecking(true);
      try {
        const profile = await getAuthProfile(accessToken);
        if (profile.ok) {
          setUsername(profile.username);
          setNeedsUsername(profile.needsUsername);
          if (!profile.needsUsername) {
            await syncPlayerState(accessToken);
          }
        } else {
          // If profile lookup fails transiently, still try syncing player state
          await syncPlayerState(accessToken);
        }
      } finally {
        setProfileChecking(false);
      }
    },
    [syncPlayerState],
  );

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    (async () => {
      const cfg = await loadPublicSupabaseConfig();
      if (!active) return;
      setSupabaseConfigured(cfg.configured);
      setGoogleLoginEnabled(cfg.googleLoginEnabled);
      setTestModeEnabled(cfg.testModeEnabled);

      if (!cfg.configured) {
        setAuthLoading(false);
        return;
      }

      const client = await getBrowserSupabaseClient();
      if (!active || !client) {
        setAuthLoading(false);
        return;
      }

      const { data, error } = await client.auth.getSession();
      if (!active) return;
      if (error) {
        setAuthError('Không thể khôi phục phiên đăng nhập. Vui lòng thử lại.');
      }

      const initialSession = data.session ?? null;
      setSession(initialSession);
      setAuthLoading(false);

      if (initialSession?.access_token) {
        void refreshProfileAndSync(initialSession.access_token);
      }

      const { data: listener } = client.auth.onAuthStateChange(
        (event, nextSession) => {
          setSession(nextSession);
          if (nextSession?.access_token) {
            if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
              void refreshProfileAndSync(nextSession.access_token);
            }
          } else {
            setPlayer(null);
            setUsername(null);
            setNeedsUsername(false);
            setFeedback(null);
            setCore1aActive(false);
            pendingKeysRef.current.clear();
            inFlightSignaturesRef.current.clear();
          }
        },
      );
      unsubscribe = () => listener.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [refreshProfileAndSync]);

  const handleLoginPassword = useCallback(
    async (identifier: string, password: string) => {
      setAuthSubmitting(true);
      setAuthError(null);
      setAuthInfo(null);
      try {
        const res = await postAuthLogin({ identifier, password });
        if (!res.ok) {
          setAuthError(res.reason);
          return;
        }
        if (!res.session) {
          setAuthError('Không nhận được phiên đăng nhập hợp lệ. Vui lòng thử lại.');
          return;
        }

        const client = await getBrowserSupabaseClient();
        if (!client) {
          setAuthError('Chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.');
          return;
        }

        setUsername(res.username);
        setNeedsUsername(res.needsUsername);
        if (res.message) {
          setAuthInfo(res.message);
        }

        const { data, error } = await client.auth.setSession({
          access_token: res.session.access_token,
          refresh_token: res.session.refresh_token,
        });
        if (error || !data.session) {
          setAuthError('Không thể lưu phiên đăng nhập trên trình duyệt.');
          return;
        }
        setSession(data.session);
      } finally {
        setAuthSubmitting(false);
      }
    },
    [],
  );

  const handleRegisterPassword = useCallback(
    async (nextUsername: string, email: string, password: string) => {
      setAuthSubmitting(true);
      setAuthError(null);
      setAuthInfo(null);
      try {
        const res = await postAuthRegister({
          username: nextUsername,
          email,
          password,
        });
        if (!res.ok) {
          setAuthError(res.reason);
          return;
        }

        if (!res.session) {
          setAuthInfo(
            res.message ??
              'Đăng ký thành công. Vui lòng kiểm tra email để xác nhận rồi đăng nhập.',
          );
          return;
        }

        const client = await getBrowserSupabaseClient();
        if (!client) {
          setAuthError('Chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.');
          return;
        }

        setUsername(res.username);
        setNeedsUsername(res.needsUsername);
        if (res.message) {
          setAuthInfo(res.message);
        }

        const { data, error } = await client.auth.setSession({
          access_token: res.session.access_token,
          refresh_token: res.session.refresh_token,
        });
        if (error || !data.session) {
          setAuthError('Tài khoản đã được tạo nhưng chưa lưu được phiên. Hãy thử đăng nhập.');
          return;
        }
        setSession(data.session);
      } finally {
        setAuthSubmitting(false);
      }
    },
    [],
  );

  const handleSubmitMissingUsername = useCallback(
    async (chosenUsername: string) => {
      const accessToken = session?.access_token;
      if (!accessToken) {
        setAuthError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }

      setAuthSubmitting(true);
      setAuthError(null);
      setAuthInfo(null);
      try {
        const res = await postClaimUsername(accessToken, chosenUsername);
        if (!res.ok) {
          setAuthError(res.reason);
          return;
        }
        setUsername(res.username);
        setNeedsUsername(res.needsUsername);
        if (!res.needsUsername) {
          await syncPlayerState(accessToken);
        }
      } finally {
        setAuthSubmitting(false);
      }
    },
    [session, syncPlayerState],
  );

  const handleSignInGoogle = useCallback(async () => {
    setAuthError(null);
    setAuthInfo(null);
    const client = await getBrowserSupabaseClient();
    if (!client) {
      setAuthError('Chưa cấu hình SUPABASE_URL và SUPABASE_PUBLISHABLE_KEY.');
      return;
    }

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });

    if (error) {
      setAuthError('Không thể bắt đầu đăng nhập Google. Vui lòng thử lại.');
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    const client = await getBrowserSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setSession(null);
    setPlayer(null);
    setUsername(null);
    setNeedsUsername(false);
    setAuthError(null);
    setAuthInfo(null);
    setFeedback(null);
    setCore1aActive(false);
    pendingKeysRef.current.clear();
    inFlightSignaturesRef.current.clear();
  }, []);

  const handleClearAuthMessages = useCallback(() => {
    setAuthError(null);
    setAuthInfo(null);
  }, []);

  const handleDispatchAction = useCallback(
    async (
      payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
    ): Promise<ActionResponse | null> => {
      const accessToken = session?.access_token;
      if (!accessToken) {
        const reason = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
        setFeedback({ ok: false, text: reason });
        return { ok: false, reason };
      }

      const sig = getActionSignature(payload);
      // Reuse existing idempotencyKey if rapid-clicked or retrying after a network error.
      let idempotencyKey = pendingKeysRef.current.get(sig);
      if (!idempotencyKey) {
        idempotencyKey = createClientIdempotencyKey();
        pendingKeysRef.current.set(sig, idempotencyKey);
      }

      // If the exact same click is already in-flight, send nothing extra (and even if sent,
      // the server replays the same idempotencyKey inside SELECT ... FOR UPDATE).
      if (inFlightSignaturesRef.current.has(sig)) {
        return null;
      }

      inFlightSignaturesRef.current.add(sig);
      setBusyActionKey(
        payload.choiceId
          ? `${payload.activityId}:${payload.choiceId}`
          : payload.activityId,
      );

      try {
        const response = await postGameAction(accessToken, {
          ...payload,
          idempotencyKey,
        });

        // Definite server response received -> clear pending key for next intentional click.
        pendingKeysRef.current.delete(sig);

        if (response.ok) {
          setPlayer(response.player);
          setFeedback({
            ok: true,
            text: response.outcome.message,
          });
        } else {
          setFeedback({
            ok: false,
            text: response.reason,
          });
        }
        return response;
      } catch (error) {
        // Network drop -> KEEP idempotencyKey in pendingKeysRef so retry reuses the exact old key!
        const reason =
          error instanceof NetworkActionError
            ? error.message
            : 'Mất kết nối mạng. Bấm lại để gửi lại cùng mã lượt cũ.';
        setFeedback({
          ok: false,
          text: reason,
        });
        return { ok: false, reason };
      } finally {
        inFlightSignaturesRef.current.delete(sig);
        setBusyActionKey(null);
      }
    },
    [session],
  );

  const defaultResources = getBalanceFactorsConfig().resources;
  const hudSnapshot: HudSnapshot = player
    ? {
        ap: player.ap,
        maxAp: player.maxAp,
        cash: player.cash,
        stress: player.stress,
      }
    : {
        ap: defaultResources.apInitial,
        maxAp: defaultResources.apMax,
        cash: defaultResources.cashInitial,
        stress: defaultResources.stressInitial,
      };

  const renderScreen = () => {
    if (!session || needsUsername) {
      return (
        <AuthGate
          configured={supabaseConfigured}
          googleLoginEnabled={googleLoginEnabled}
          loading={authLoading}
          submitting={authSubmitting}
          needsUsername={Boolean(session && needsUsername)}
          errorMessage={authError}
          infoMessage={authInfo}
          onLoginPassword={handleLoginPassword}
          onRegisterPassword={handleRegisterPassword}
          onSubmitMissingUsername={handleSubmitMissingUsername}
          onSignInGoogle={handleSignInGoogle}
          onSignOut={handleSignOut}
          onClearMessages={handleClearAuthMessages}
        />
      );
    }

    if (!player && (syncing || profileChecking)) {
      return (
        <div className="min-h-full w-full px-5 py-10 flex items-center justify-center bg-pearl">
          <p className="text-[14px] text-ink-soft">Đang tải hồ sơ nhân vật...</p>
        </div>
      );
    }

    const showActivities = activeTab === 'activities' || core1aActive;

    return (
      <>
        {showActivities ? (
          <div className={activeTab === 'activities' ? 'h-full' : 'hidden'}>
            <ActivitiesScreen
              player={player}
              busyActionKey={busyActionKey}
              feedback={feedback}
              isActiveTab={activeTab === 'activities'}
              onMiniGameOpenChange={setCore1aActive}
              onDispatchAction={handleDispatchAction}
            />
          </div>
        ) : null}

        {activeTab === 'home' ? (
          <HomeScreen
            player={player}
            username={username}
            userEmail={session.user?.email ?? null}
            syncing={syncing}
            busyActionKey={busyActionKey}
            feedback={feedback}
            onSync={() => {
              if (session.access_token) {
                void syncPlayerState(session.access_token);
              }
            }}
            onSignOut={handleSignOut}
            onDispatchAction={handleDispatchAction}
          />
        ) : null}

        {activeTab === 'career' ? (
          <CareerScreen
            player={player}
            busyActionKey={busyActionKey}
            feedback={feedback}
            testModeEnabled={testModeEnabled}
            onDispatchAction={handleDispatchAction}
          />
        ) : null}

        {activeTab === 'social' ? (
          <SocialScreen
            player={player}
            busyActionKey={busyActionKey}
            feedback={feedback}
            onDispatchAction={handleDispatchAction}
          />
        ) : null}

        {activeTab === 'story' ? (
          <StoryScreen
            player={player}
            busyActionKey={busyActionKey}
            feedback={feedback}
            onDispatchAction={handleDispatchAction}
          />
        ) : null}
      </>
    );
  };

  return (
    <AppShell
      hud={hudSnapshot}
      tabs={APP_TABS}
      activeTab={activeTab}
      onSelectTab={(tab) => {
        setFeedback(null);
        setActiveTab(tab);
      }}
    >
      {renderScreen()}
    </AppShell>
  );
}
