import { useEffect, useState } from 'react';
import { ScreenScaffold } from '../components/ScreenScaffold';
import { VocalHoldMiniGame } from '../components/VocalHoldMiniGame';
import {
  getVisibleLeisureActivities,
  getVisibleTrainingVenues,
} from '../data/gameConfigs';
import {
  checkStressLockThreshold,
  evaluateUnlockCondition,
  getBranchSkills,
} from '../shared/rules/actionRules';
import type {
  ActionRequestPayload,
  ActionResponse,
  PlayerPublicState,
  PlayerRecord,
} from '../shared/rules/actionTypes';
import type { BranchId, TrainingVenueEntry } from '../shared/rules/configTypes';

interface ActivitiesScreenProps {
  player: PlayerPublicState | null;
  busyActionKey: string | null;
  feedback: { ok: boolean; text: string } | null;
  isActiveTab: boolean;
  onMiniGameOpenChange: (open: boolean) => void;
  onDispatchAction: (
    payload: Omit<ActionRequestPayload, 'idempotencyKey'>,
  ) => Promise<ActionResponse | null>;
}

// TODO: Thay scorePercent = 50 (tạm Hạng B) bằng điểm thực từ mini-game 5 Lõi.
const TEMPORARY_TRAINING_SCORE_PERCENT = 50;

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

export function ActivitiesScreen({
  player,
  busyActionKey,
  feedback,
  isActiveTab,
  onMiniGameOpenChange,
  onDispatchAction,
}: ActivitiesScreenProps) {
  const effectiveBranch: BranchId = player?.branch ?? 'solo';
  const availableSkills = getBranchSkills(effectiveBranch);
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    availableSkills[0]?.id ?? 'skill_vocal',
  );
  const [activeVocalVenue, setActiveVocalVenue] =
    useState<TrainingVenueEntry | null>(null);

  useEffect(() => {
    if (!availableSkills.some((s) => s.id === selectedSkillId) && availableSkills.length > 0) {
      setSelectedSkillId(availableSkills[0].id);
    }
  }, [availableSkills, selectedSkillId]);

  useEffect(() => {
    onMiniGameOpenChange(activeVocalVenue !== null);
    return () => {
      onMiniGameOpenChange(false);
    };
  }, [activeVocalVenue, onMiniGameOpenChange]);

  const trainingVenues = getVisibleTrainingVenues();
  const restActivity = getVisibleLeisureActivities().find(
    (item) => item.id === 'LEISURE_REST',
  );

  const evalPlayer = player ? toEvalPlayerRecord(player) : null;
  const skillSessionsToday = player?.dailyCounts.skills[selectedSkillId] ?? 0;
  const vocalSkillName =
    availableSkills.find((s) => s.id === 'skill_vocal')?.name ?? 'Thanh nhạc';

  if (activeVocalVenue && player) {
    return (
      <VocalHoldMiniGame
        venue={activeVocalVenue}
        skillName={vocalSkillName}
        isActiveTab={isActiveTab}
        onSubmitScore={(scorePercent) =>
          onDispatchAction({
            activityId: activeVocalVenue.id,
            skillId: 'skill_vocal',
            scorePercent,
          })
        }
        onClose={() => setActiveVocalVenue(null)}
      />
    );
  }

  return (
    <ScreenScaffold tabId="activities" title="Hoạt động">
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
        <div className="space-y-6">
          {/* Section 1: Tự luyện */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">Tự luyện</h2>
              <span className="text-[12px] text-ink-soft tabular-nums">
                Đã tập kỹ năng này: {skillSessionsToday} buổi hôm nay
              </span>
            </div>

            <div>
              <label
                htmlFor="training-skill-select"
                className="block text-[12px] font-medium text-ink-soft mb-1.5"
              >
                Kỹ năng muốn luyện
              </label>
              <select
                id="training-skill-select"
                value={selectedSkillId}
                onChange={(e) => setSelectedSkillId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-beige-border bg-cream/60 px-3 py-2 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-sea-deep"
              >
                {availableSkills.map((skill) => {
                  const val = player.skills[skill.id] ?? skill.initial;
                  const sessions = player.dailyCounts.skills[skill.id] ?? 0;
                  return (
                    <option key={skill.id} value={skill.id}>
                      {skill.name} ({val.toFixed(1)} · {sessions} buổi hôm nay)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-2.5">
              {trainingVenues.map((venue) => {
                const unlockCheck = evaluateUnlockCondition(venue.unlock, evalPlayer);
                const stressCheck = checkStressLockThreshold(
                  evalPlayer.stress,
                  venue.lockStressAtLeast,
                  venue.name,
                );
                const usedCount = player.dailyCounts.activities[venue.id] ?? 0;
                const limitReached =
                  venue.dailyLimit !== null && usedCount >= venue.dailyLimit;
                const insufficientAp = player.ap < venue.ap;
                const insufficientCash = player.cash < venue.cashCost;

                let lockReason: string | null = null;
                if (!unlockCheck.unlocked) {
                  lockReason = unlockCheck.reason ?? 'Đang khóa.';
                } else if (stressCheck.locked) {
                  lockReason = stressCheck.reason ?? 'Stress quá cao.';
                } else if (limitReached) {
                  lockReason = `Đã hết lượt hôm nay (${usedCount}/${venue.dailyLimit}).`;
                } else if (insufficientAp) {
                  lockReason = `Cần ${venue.ap} AP (hiện có ${player.ap} AP).`;
                } else if (insufficientCash) {
                  lockReason = `Cần ${venue.cashCost} Cash (hiện có ${player.cash} Cash).`;
                }

                const isBusy = busyActionKey === venue.id;

                return (
                  <div
                    key={venue.id}
                    data-testid={`venue-${venue.id}`}
                    className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                  >
                    <div>
                      <p className="text-[14px] font-semibold text-ink">
                        {venue.name}
                      </p>
                      <p className="mt-1 text-[12px] text-ink-soft tabular-nums">
                        −{venue.ap} AP · {venue.cashCost > 0 ? `−${venue.cashCost} Cash` : '0 Cash'} · +{venue.baseStress} Stress
                        {venue.dailyLimit !== null
                          ? ` · ${usedCount}/${venue.dailyLimit} lượt`
                          : ''}
                      </p>
                    </div>

                    {lockReason ? (
                      <p className="text-[12px] leading-snug text-blush-deep">
                        {lockReason}
                      </p>
                    ) : null}

                    <button
                      type="button"
                      disabled={Boolean(lockReason)}
                      onClick={() => {
                        if (selectedSkillId === 'skill_vocal') {
                          setActiveVocalVenue(venue);
                          return;
                        }
                        void onDispatchAction({
                          activityId: venue.id,
                          skillId: selectedSkillId,
                          scorePercent: TEMPORARY_TRAINING_SCORE_PERCENT,
                        });
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-sea-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
                    >
                      {isBusy
                        ? 'Đang gửi...'
                        : selectedSkillId === 'skill_vocal'
                          ? `Giữ hơi · Thanh nhạc (−${venue.ap} AP)`
                          : `Luyện tập (−${venue.ap} AP)`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Nghỉ ngơi */}
          {restActivity ? (
            <div className="space-y-3 pt-2 border-t border-beige-border/75">
              <h2 className="text-[15px] font-semibold text-ink">Nghỉ ngơi</h2>

              {(() => {
                const unlockCheck = evaluateUnlockCondition(
                  restActivity.unlock,
                  evalPlayer,
                );
                const usedCount = player.dailyCounts.activities[restActivity.id] ?? 0;
                const limitReached = usedCount >= restActivity.dailyLimit;
                const insufficientAp = player.ap < restActivity.ap;

                let lockReason: string | null = null;
                if (!unlockCheck.unlocked) {
                  lockReason = unlockCheck.reason ?? 'Đang khóa.';
                } else if (limitReached) {
                  lockReason = `Đã nghỉ đủ ${restActivity.dailyLimit} lần trong hôm nay.`;
                } else if (insufficientAp) {
                  lockReason = `Cần ${restActivity.ap} AP (hiện có ${player.ap} AP).`;
                }

                const isBusy = busyActionKey === restActivity.id;

                return (
                  <div
                    data-testid="activity-LEISURE_REST"
                    className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                  >
                    <div>
                      <p className="text-[14px] font-semibold text-ink">
                        {restActivity.name}
                      </p>
                      <p className="mt-1 text-[12px] text-ink-soft tabular-nums">
                        −{restActivity.ap} AP · 0 Cash · {restActivity.stress} Stress · {usedCount}/{restActivity.dailyLimit} lượt
                      </p>
                    </div>

                    {lockReason ? (
                      <p className="text-[12px] leading-snug text-blush-deep">
                        {lockReason}
                      </p>
                    ) : null}

                    <button
                      type="button"
                      disabled={Boolean(lockReason)}
                      onClick={() =>
                        onDispatchAction({
                          activityId: restActivity.id,
                        })
                      }
                      className="w-full min-h-[44px] rounded-xl bg-blush-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-blush-deep"
                    >
                      {isBusy
                        ? 'Đang gửi...'
                        : `Nghỉ ngơi (−${restActivity.ap} AP, ${restActivity.stress} Stress)`}
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : null}
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
