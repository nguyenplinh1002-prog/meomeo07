import { ScreenScaffold } from '../components/ScreenScaffold';
import { VisualPlaceholderBox } from '../components/VisualPlaceholderBox';
import {
  getLeisureVenuesNpcConfig,
  getStatusPostsConfig,
  getVisibleStatusPostTopics,
} from '../data/gameConfigs';
import { evaluateUnlockCondition } from '../shared/rules/actionRules';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
  PlayerRecord,
} from '../shared/rules/actionTypes';
import { STATUS_POST_ACTIVITY_ID } from '../shared/rules/dailyLoopRules';

interface SocialScreenProps {
  player: PlayerPublicState | null;
  busyActionKey: string | null;
  feedback: { ok: boolean; text: string } | null;
  onDispatchAction: (
    payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
  ) => Promise<ActionResponse | null>;
}

function toEvalPlayerRecord(publicPlayer: PlayerPublicState): PlayerRecord {
  return {
    id: publicPlayer.id,
    branch: publicPlayer.branch,
    ap: publicPlayer.ap,
    apUpdatedAtMs: Date.parse(publicPlayer.apUpdatedAt) || 0,
    cash: publicPlayer.cash,
    stress: publicPlayer.stress,
    careerRank: publicPlayer.careerRank,
    prologueDone: publicPlayer.prologueDone,
    chapterDone: publicPlayer.chapterDone,
    pnp: publicPlayer.pnp,
    followers: publicPlayer.followers,
    popularity: publicPlayer.popularity,
    portfolioDone: publicPlayer.portfolioDone,
    careerProgress: publicPlayer.careerProgress,
    skills: publicPlayer.skills,
    adr: publicPlayer.adr,
    dailyDate: publicPlayer.dailyDate,
    dailyCounts: publicPlayer.dailyCounts,
    personalities: {
      disciplined: 20,
      introverted: 20,
      ambitious: 20,
      warm: 20,
      perfectionist: 20,
      bold: 20,
      pragmatic: 20,
    },
  };
}

export function SocialScreen({
  player,
  busyActionKey,
  feedback,
  onDispatchAction,
}: SocialScreenProps) {
  const statusPostsConfig = getStatusPostsConfig();
  const leisurePostDef = getLeisureVenuesNpcConfig().activities.find(
    (a) => a.id === STATUS_POST_ACTIVITY_ID,
  );
  const topics = getVisibleStatusPostTopics();
  const evalPlayer = player ? toEvalPlayerRecord(player) : null;

  const dailyLimit = Math.min(
    leisurePostDef?.dailyLimit ?? statusPostsConfig.rules.rewardedPerDay,
    statusPostsConfig.rules.rewardedPerDay,
  );
  const usedCount = player?.dailyCounts.activities[STATUS_POST_ACTIVITY_ID] ?? 0;
  const featureUnlock =
    evalPlayer && leisurePostDef
      ? evaluateUnlockCondition(leisurePostDef.unlock, evalPlayer)
      : { unlocked: false, reason: 'Đang khóa.' };

  return (
    <ScreenScaffold tabId="social" title="Mạng xã hội">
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

      {player && evalPlayer ? (
        <div className="space-y-5">
          {/* Social Overview */}
          <div className="rounded-2xl border border-beige-border bg-cream/70 px-4 py-3.5 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">
                Bài đăng trạng thái
              </h2>
              <span className="text-[12px] font-medium text-sea-deep tabular-nums">
                {usedCount}/{dailyLimit} bài hôm nay
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-beige-border/70 tabular-nums">
              <div>
                <p className="text-[11px] text-ink-soft">Followers</p>
                <p className="text-[14px] font-semibold text-ink">
                  {player.followers}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-ink-soft">Popularity</p>
                <p className="text-[14px] font-semibold text-ink">
                  {player.popularity.toFixed(1)}
                </p>
              </div>
            </div>

            <p className="text-[12px] text-ink-soft">
              Chi phí: {statusPostsConfig.rules.ap} AP · {statusPostsConfig.rules.cash} Cash ·{' '}
              {statusPostsConfig.rules.stress} Stress mỗi bài · Quy đổi{' '}
              {statusPostsConfig.rules.followersPerPopularity} Followers = 1.0 Popularity.
            </p>
          </div>

          {/* Topics */}
          <div className="space-y-3">
            {topics.map((topic) => {
              const topicUnlock = evaluateUnlockCondition(topic.unlock, evalPlayer);
              const limitReached = usedCount >= dailyLimit;

              let lockReason: string | null = null;
              if (!featureUnlock.unlocked) {
                lockReason = featureUnlock.reason ?? 'Cần hoàn thành Prologue.';
              } else if (!topicUnlock.unlocked) {
                lockReason = topicUnlock.reason ?? 'Chủ đề hiện đang khóa.';
              } else if (limitReached) {
                lockReason = `Đã đăng đủ ${dailyLimit}/${dailyLimit} bài có thưởng hôm nay.`;
              }

              const minPop = (
                topic.followers.min / statusPostsConfig.rules.followersPerPopularity
              ).toFixed(1);
              const maxPop = (
                topic.followers.max / statusPostsConfig.rules.followersPerPopularity
              ).toFixed(1);
              const isBusy =
                busyActionKey === `${STATUS_POST_ACTIVITY_ID}:${topic.id}` ||
                busyActionKey === STATUS_POST_ACTIVITY_ID;

              return (
                <div
                  key={topic.id}
                  data-testid={`status-post-${topic.id}`}
                  className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                >
                  <VisualPlaceholderBox
                    slotId={`STATUS_POST_${topic.id}`}
                    label={`Khung ảnh · ${topic.name}`}
                  />

                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[14px] font-semibold text-ink">
                      {topic.name}
                    </p>
                    <span className="text-[11px] font-medium text-ink-muted shrink-0">
                      {topic.tone}
                    </span>
                  </div>

                  <p className="text-[12.5px] italic text-ink-soft leading-relaxed">
                    “{topic.sample}”
                  </p>

                  <p className="text-[12px] text-ink tabular-nums">
                    {statusPostsConfig.rules.stress} Stress · +{topic.followers.min}–
                    {topic.followers.max} Followers · +{minPop}–{maxPop} Popularity
                  </p>

                  {topic.id === 'POST_PRACTICE' ? (
                    <p className="text-[11.5px] font-medium text-sea-deep">
                      Tính vào Route Quest mở đầu ({player.careerProgress.rqPostPracticeCount}/3 bài)
                    </p>
                  ) : null}

                  {lockReason ? (
                    <p className="text-[12px] text-blush-deep leading-snug">
                      {lockReason}
                    </p>
                  ) : null}

                  <button
                    type="button"
                    disabled={Boolean(lockReason) || isBusy}
                    onClick={() =>
                      void onDispatchAction({
                        activityId: STATUS_POST_ACTIVITY_ID,
                        choiceId: topic.id,
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl bg-sea-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
                  >
                    {isBusy
                      ? 'Đang đăng bài...'
                      : `Đăng bài (${statusPostsConfig.rules.ap} AP)`}
                  </button>
                </div>
              );
            })}
          </div>

          <p className="text-[11.5px] text-ink-muted leading-relaxed">
            TODO: Trò chuyện & tặng quà NPC, bình luận tiêu cực từ Rank 2 (DX47) và ảnh hưởng Hướng nội ≥ 45 sẽ bổ sung ở đợt sau.
          </p>
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
