import { ScreenScaffold } from '../components/ScreenScaffold';
import type { PlayerPublicState } from '../shared/rules/actionTypes';

interface HomeScreenProps {
  player: PlayerPublicState | null;
  username: string | null;
  userEmail: string | null;
  syncing: boolean;
  onSync: () => void;
  onSignOut: () => void;
}

export function HomeScreen({
  player,
  username,
  userEmail,
  syncing,
  onSync,
  onSignOut,
}: HomeScreenProps) {
  const branchLabel =
    player?.branch === 'solo'
      ? 'Solo'
      : player?.branch === 'actor'
        ? 'Actor'
        : 'Chưa chọn nhánh';
  const accountLabel = username
    ? `@${username}`
    : (userEmail ?? 'Tài khoản SPOTLIGHT');

  return (
    <ScreenScaffold tabId="home" title="Trang chủ">
      {player ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-beige-border bg-cream/70 px-4 py-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] text-ink-soft">Hồ sơ nghệ sĩ</span>
              <span className="text-[12px] text-ink-muted truncate max-w-[190px]">
                {accountLabel}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 border-t border-beige-border/70">
              <div>
                <p className="text-[11px] text-ink-soft">Nhánh</p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">{branchLabel}</p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">Career Rank</p>
                <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {player.careerRank}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">ADR</p>
                <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {player.adr.toFixed(1)}
                </p>
              </div>
            </div>

            <p className="text-[12px] text-ink-soft pt-1 border-t border-beige-border/70">
              {player.prologueDone
                ? 'Đã hoàn thành Prologue · Mở khóa Tự luyện và Nghỉ ngơi ở tab Activities.'
                : 'Chưa hoàn thành Prologue · Vào tab Story để chọn nhánh và Sở trường.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-beige-border bg-cream text-ink text-[13px] font-medium transition-colors duration-150 hover:bg-beige/60 disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              {syncing ? 'Đang đồng bộ...' : 'Đồng bộ trạng thái'}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-beige-border bg-pearl text-ink-soft text-[13px] font-medium transition-colors duration-150 hover:text-ink hover:bg-cream cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
