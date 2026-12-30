import { ScreenScaffold } from '../components/ScreenScaffold';
import { VisualPlaceholderBox } from '../components/VisualPlaceholderBox';
import {
  getCareerRankConfig,
  getCoreSkillsAdrConfig,
} from '../data/gameConfigs';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
} from '../shared/rules/actionTypes';
import {
  evaluateCareerSummary,
  TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID,
  TEST_QUALIFY_RANK_2_ACTIVITY_ID,
} from '../shared/rules/dailyLoopRules';

interface CareerScreenProps {
  player: PlayerPublicState | null;
  busyActionKey: string | null;
  feedback: { ok: boolean; text: string } | null;
  testModeEnabled: boolean;
  onDispatchAction: (
    payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
  ) => Promise<ActionResponse | null>;
}

export function CareerScreen({
  player,
  busyActionKey,
  feedback,
  testModeEnabled,
  onDispatchAction,
}: CareerScreenProps) {
  const careerRankConfig = getCareerRankConfig();
  const skillsConfig = getCoreSkillsAdrConfig();
  const summary = player
    ? evaluateCareerSummary(player, careerRankConfig, skillsConfig)
    : null;

  return (
    <ScreenScaffold tabId="career" title="Sự nghiệp">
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

      {player && summary ? (
        <div className="space-y-5">
          {/* Current Career Rank & 6-Skill Sum */}
          <div
            data-testid="career-rank-card"
            className="rounded-2xl border border-beige-border bg-cream/75 px-4 py-4 space-y-3"
          >
            <VisualPlaceholderBox
              slotId={`CAREER_RANK_BADGE_${summary.currentRankEntry.rank}`}
              label={`Khung huy hiệu · Career Rank ${summary.currentRankEntry.rank}`}
              size="md"
            />

            <div>
              <p className="text-[12px] text-ink-soft">Career Rank hiện tại</p>
              <h2 className="mt-0.5 font-display text-[20px] font-semibold text-ink">
                Rank {summary.currentRankEntry.rank} · {summary.currentRankEntry.name}
              </h2>
              <p className="mt-1 text-[12px] text-ink-soft leading-relaxed">
                {summary.currentRankEntry.opensText}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-beige-border/70 tabular-nums">
              <div className="rounded-xl border border-beige-border bg-pearl px-3 py-2">
                <p className="text-[11px] text-ink-soft">Tổng 6 kỹ năng nhánh</p>
                <p
                  data-testid="career-skill-sum"
                  className="mt-0.5 text-[16px] font-semibold text-ink"
                >
                  {summary.skillSum.toFixed(1)}
                </p>
              </div>
              <div className="rounded-xl border border-beige-border bg-pearl px-3 py-2">
                <p className="text-[11px] text-ink-soft">Kỹ năng thấp nhất</p>
                <p
                  data-testid="career-skill-lowest"
                  className="mt-0.5 text-[16px] font-semibold text-ink"
                >
                  {summary.lowestSkill.toFixed(1)}
                </p>
              </div>
              <div className="rounded-xl border border-beige-border bg-pearl px-3 py-2">
                <p className="text-[11px] text-ink-soft">PNP tích lũy</p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">
                  {player.pnp}
                </p>
              </div>
              <div className="rounded-xl border border-beige-border bg-pearl px-3 py-2">
                <p className="text-[11px] text-ink-soft">Số Gig đã xong</p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">
                  {player.careerProgress.gigsDone}
                </p>
              </div>
            </div>
          </div>

          {/* Opening Route Quest (3 items) */}
          <div data-testid="opening-route-quest" className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">
                Route Quest mở đầu
              </h2>
              <span className="text-[12px] font-medium text-sea-deep">
                {summary.openingRouteQuestDone ? 'Đã hoàn thành' : 'Đang thực hiện'}
              </span>
            </div>

            <div className="space-y-2">
              {summary.openingRouteQuest.map((rq) => {
                const pct = Math.min(
                  100,
                  Math.round((rq.current / Math.max(1, rq.target)) * 100),
                );
                return (
                  <div
                    key={rq.item.id}
                    data-testid={`route-quest-${rq.item.id}`}
                    className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3 space-y-1.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[13.5px] font-semibold text-ink">
                        {rq.item.name}
                      </p>
                      <span
                        className={`text-[12px] font-semibold tabular-nums shrink-0 ${
                          rq.done ? 'text-sea-deep' : 'text-ink-soft'
                        }`}
                      >
                        {rq.current}/{rq.target}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink-soft">{rq.item.note}</p>
                    <div className="h-1.5 w-full rounded-full bg-beige overflow-hidden">
                      <div
                        className="h-full bg-sea-deep transition-[width] duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Missing Conditions for Next Rank */}
          {summary.nextRankEntry ? (
            <div
              data-testid="career-missing-requirements"
              className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
            >
              <h2 className="text-[14px] font-semibold text-ink">
                Điều kiện còn thiếu để lên Rank {summary.nextRankEntry.rank} (
                {summary.nextRankEntry.name})
              </h2>

              {summary.missingForNextRank.length > 0 ? (
                <ul className="space-y-1.5 text-[12.5px] text-ink-soft leading-relaxed list-disc pl-4">
                  {summary.missingForNextRank.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[12.5px] font-medium text-sea-deep">
                  Đã đủ toàn bộ điều kiện cho hạng tiếp theo.
                </p>
              )}

              <p className="text-[11.5px] text-ink-muted pt-1 border-t border-beige-border/70">
                {careerRankConfig.rules}
              </p>
            </div>
          ) : null}

          {/* TODO: Xóa khối thử nghiệm TEST_MODE khi hoàn thiện tính năng Portfolio đầu tay. */}
          {testModeEnabled ? (
            <div
              data-testid="career-test-mode-panel"
              className="rounded-2xl border border-dashed border-blush-deep/50 bg-blush-soft/45 px-4 py-3.5 space-y-2.5"
            >
              <div>
                <p className="text-[13px] font-semibold text-blush-deep">
                  Công cụ thử nghiệm Rank 2 (TEST_MODE · TODO)
                </p>
                <p className="mt-0.5 text-[11.5px] text-ink-soft leading-snug">
                  Chỉ hiển thị khi server bật TEST_MODE=true. Đi qua POST /api/action.
                </p>
              </div>

              <button
                type="button"
                data-testid="test-complete-portfolio-btn"
                disabled={
                  player.portfolioDone ||
                  busyActionKey === TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID
                }
                onClick={() =>
                  void onDispatchAction({
                    activityId: TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID,
                  })
                }
                className="w-full min-h-[44px] rounded-xl border border-beige-border bg-pearl px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:bg-cream disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {player.portfolioDone
                  ? 'Đã hoàn thành Portfolio đầu tay'
                  : busyActionKey === TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID
                    ? 'Đang xử lý...'
                    : 'Hoàn thành Portfolio (TEST · TODO)'}
              </button>

              <button
                type="button"
                data-testid="test-qualify-rank2-btn"
                disabled={
                  !player.prologueDone ||
                  busyActionKey === TEST_QUALIFY_RANK_2_ACTIVITY_ID
                }
                onClick={() =>
                  void onDispatchAction({
                    activityId: TEST_QUALIFY_RANK_2_ACTIVITY_ID,
                  })
                }
                className="w-full min-h-[44px] rounded-xl bg-blush-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer"
              >
                {busyActionKey === TEST_QUALIFY_RANK_2_ACTIVITY_ID
                  ? 'Đang xử lý...'
                  : 'Đủ điều kiện Rank 2 (TEST · TODO)'}
              </button>

              {!player.prologueDone ? (
                <p className="text-[11.5px] text-blush-deep">
                  Cần hoàn thành Prologue trong tab Story để xác định nhánh trước khi dùng nút Đủ điều kiện Rank 2.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
