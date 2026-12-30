import { ScreenScaffold } from '../components/ScreenScaffold';
import { VisualPlaceholderBox } from '../components/VisualPlaceholderBox';
import { getDailyQuestsConfig } from '../data/gameConfigs';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
} from '../shared/rules/actionTypes';
import {
  DAILY_QUEST_CLAIM_ACTIVITY_ID,
  evaluateDailyQuestStatuses,
} from '../shared/rules/dailyLoopRules';

interface HomeScreenProps {
  player: PlayerPublicState | null;
  username: string | null;
  userEmail: string | null;
  syncing: boolean;
  busyActionKey: string | null;
  feedback: { ok: boolean; text: string } | null;
  onSync: () => void;
  onSignOut: () => void;
  onDispatchAction: (
    payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
  ) => Promise<ActionResponse | null>;
}

export function HomeScreen({
  player,
  username,
  userEmail,
  syncing,
  busyActionKey,
  feedback,
  onSync,
  onSignOut,
  onDispatchAction,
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

  const dailyQuestsConfig = getDailyQuestsConfig();
  const questStatuses = player
    ? evaluateDailyQuestStatuses(player, dailyQuestsConfig)
    : [];

  return (
    <ScreenScaffold tabId="home" title="Trang chủ">
      {feedback ? (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          className={`mb-4 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed ${
            feedback.ok
              ? 'border-sea/50 bg-sea-soft/60 text-sea-deep'
              : 'border-blush bg-blush-soft/75 text-blush-deep'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {player ? (
        <div className="space-y-5">
          {/* Profile Summary */}
          <div className="rounded-2xl border border-beige-border bg-cream/70 px-4 py-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[12px] font-medium text-ink-soft">
                Hồ sơ nghệ sĩ
              </span>
              <span className="text-[12px] text-ink-muted truncate max-w-[190px]">
                {accountLabel}
              </span>
            </div>

            <VisualPlaceholderBox
              slotId="HOME_ARTIST_PORTRAIT"
              label="Khung ảnh · Chân dung nghệ sĩ"
              size="md"
            />

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-beige-border/70">
              <div>
                <p className="text-[11px] text-ink-soft">Nhánh</p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">
                  {branchLabel}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">Career Rank</p>
                <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  Rank {player.careerRank}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">ADR</p>
                <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {player.adr.toFixed(1)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-beige-border/70 tabular-nums">
              <div>
                <p className="text-[11px] text-ink-soft">PNP</p>
                <p className="mt-0.5 text-[13px] font-semibold text-ink">
                  {player.pnp}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">Followers</p>
                <p className="mt-0.5 text-[13px] font-semibold text-ink">
                  {player.followers}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">Popularity</p>
                <p className="mt-0.5 text-[13px] font-semibold text-ink">
                  {player.popularity.toFixed(1)}
                </p>
              </div>
            </div>

            <p className="text-[12px] text-ink-soft pt-1 border-t border-beige-border/70">
              {player.prologueDone
                ? `Chương đã xong: ${player.chapterDone} · Ngày hiện tại (VN): ${player.dailyDate}.`
                : 'Chưa hoàn thành Prologue · Vào tab Story để chọn nhánh và Sở trường.'}
            </p>
          </div>

          {/* Daily Quests (status="tam") */}
          <div data-testid="daily-quests-section" className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">
                Nhiệm vụ ngày
              </h2>
              <span className="text-[12px] text-ink-soft tabular-nums">
                AP thưởng: {player.dailyCounts.dailyQuestApClaimed}/
                {dailyQuestsConfig.rules.maxApPerDay} · Tạm
              </span>
            </div>

            <div className="space-y-2.5">
              {questStatuses.map((item) => {
                const { quest } = item;
                const rewardParts: string[] = [];
                if (quest.apReward > 0) rewardParts.push(`+${quest.apReward} AP`);
                if (quest.cashReward > 0)
                  rewardParts.push(`+${quest.cashReward} Cash`);
                if (quest.pnp > 0) rewardParts.push(`+${quest.pnp} PNP`);
                if (quest.stress !== 0)
                  rewardParts.push(`${quest.stress} Stress`);

                const isBusy =
                  busyActionKey === `${DAILY_QUEST_CLAIM_ACTIVITY_ID}:${quest.id}` ||
                  busyActionKey === DAILY_QUEST_CLAIM_ACTIVITY_ID;
                const pct = Math.min(
                  100,
                  Math.round((item.current / Math.max(1, item.target)) * 100),
                );

                return (
                  <div
                    key={quest.id}
                    data-testid={`daily-quest-${quest.id}`}
                    className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[14px] font-semibold text-ink">
                        {quest.name}
                      </p>
                      <span className="text-[12px] font-semibold text-sea-deep tabular-nums shrink-0">
                        {item.current}/{item.target}
                      </span>
                    </div>

                    <p className="text-[12px] text-ink-soft leading-snug">
                      {quest.goalText}
                    </p>

                    <div className="h-1.5 w-full rounded-full bg-beige overflow-hidden">
                      <div
                        className="h-full bg-sea-deep transition-[width] duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <p className="text-[12px] text-ink tabular-nums">
                      Thưởng: {rewardParts.join(' · ')}
                    </p>

                    {item.unavailableNote ? (
                      <p
                        data-testid={`daily-quest-unavailable-${quest.id}`}
                        className="text-[12px] font-medium text-blush-deep"
                      >
                        {item.unavailableNote}
                      </p>
                    ) : null}

                    {item.todoRewardNote ? (
                      <p className="text-[11px] text-ink-muted">
                        {item.todoRewardNote}
                      </p>
                    ) : null}

                    <button
                      type="button"
                      disabled={!item.canClaim || isBusy}
                      onClick={() =>
                        void onDispatchAction({
                          activityId: DAILY_QUEST_CLAIM_ACTIVITY_ID,
                          choiceId: quest.id,
                        })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-sea-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
                    >
                      {item.claimed
                        ? 'Đã nhận hôm nay'
                        : isBusy
                          ? 'Đang nhận...'
                          : item.canClaim
                            ? 'Nhận thưởng'
                            : 'Chưa hoàn thành'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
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
