import { useEffect, useState } from 'react';
import { ScreenScaffold } from '../components/ScreenScaffold';
import { VisualPlaceholderBox } from '../components/VisualPlaceholderBox';
import { VocalHoldMiniGame } from '../components/VocalHoldMiniGame';
import {
  getCoreSkillsAdrConfig,
  getEconomyGigsConfig,
  getVisibleEconomyJobs,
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
import type {
  BranchId,
  EconomyJobOrGigEntry,
  TrainingVenueEntry,
} from '../shared/rules/configTypes';
import { SUPPORTED_STRESS_LEISURE_IDS } from '../shared/rules/dailyLoopRules';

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

type ActivitySection = 'training' | 'economy' | 'leisure';

// TODO: Thay scorePercent = 50 (tạm Hạng B) bằng điểm thực từ mini-game cho các kỹ năng còn lại (Vocal đã có Lõi 1A).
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

function previewEconomyCash(
  job: EconomyJobOrGigEntry,
  skills: Record<string, number>,
): { total: number; bonus: number } {
  if (!job.cashSkillBonus) {
    return { total: job.cashReward, bonus: 0 };
  }
  const skillVal = skills[job.cashSkillBonus.skill] ?? 0;
  const raw = skillVal * job.cashSkillBonus.multiplier;
  const rounded =
    job.cashSkillBonus.rounding === 'floor'
      ? Math.floor(raw)
      : job.cashSkillBonus.rounding === 'ceil'
        ? Math.ceil(raw)
        : Math.round(raw);
  const bonus = Math.min(job.cashSkillBonus.cap, Math.max(0, rounded));
  return { total: job.cashReward + bonus, bonus };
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
  const [section, setSection] = useState<ActivitySection>('training');
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    availableSkills[0]?.id ?? 'skill_vocal',
  );
  const [activeVocalVenue, setActiveVocalVenue] =
    useState<TrainingVenueEntry | null>(null);

  useEffect(() => {
    if (
      !availableSkills.some((s) => s.id === selectedSkillId) &&
      availableSkills.length > 0
    ) {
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
  const economyConfig = getEconomyGigsConfig();
  const allEconomyJobs = getVisibleEconomyJobs();
  // Gig only shows for the player's branch; part-time jobs (branch === 'both') always show.
  const visibleEconomyJobs = allEconomyJobs.filter(
    (job) =>
      job.branch === 'both' ||
      (player?.branch !== null && job.branch === player?.branch),
  );

  const allSkills = getCoreSkillsAdrConfig().skills;
  const leisureActivities = getVisibleLeisureActivities().filter((item) =>
    (SUPPORTED_STRESS_LEISURE_IDS as readonly string[]).includes(item.id),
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
        <div className="space-y-5">
          {/* 3-section switcher */}
          <div
            role="tablist"
            aria-label="Nhóm hoạt động"
            className="grid grid-cols-3 gap-1.5 rounded-xl border border-beige-border bg-cream/70 p-1"
          >
            {(
              [
                { id: 'training', label: 'Tự luyện' },
                { id: 'economy', label: 'Làm thêm' },
                { id: 'leisure', label: 'Hồi Stress' },
              ] as const
            ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  data-testid={`activities-section-${item.id}`}
                  aria-selected={active}
                  onClick={() => setSection(item.id)}
                  className={`min-h-[44px] rounded-lg px-2 text-[12.5px] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep ${
                    active
                      ? 'bg-pearl text-sea-deep shadow-xs'
                      : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Section 1: Tự luyện */}
          {section === 'training' ? (
            <div data-testid="section-training" className="space-y-3">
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
                  const unlockCheck = evaluateUnlockCondition(
                    venue.unlock,
                    evalPlayer,
                  );
                  const stressCheck = checkStressLockThreshold(
                    evalPlayer.stress,
                    venue.lockStressAtLeast,
                    venue.name,
                  );
                  const usedCount =
                    player.dailyCounts.activities[venue.id] ?? 0;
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
                      <VisualPlaceholderBox
                        slotId={`VENUE_${venue.id}`}
                        label={`Khung ảnh · ${venue.name}`}
                      />

                      <div>
                        <p className="text-[14px] font-semibold text-ink">
                          {venue.name}
                        </p>
                        <p className="mt-1 text-[12px] text-ink-soft tabular-nums">
                          −{venue.ap} AP ·{' '}
                          {venue.cashCost > 0
                            ? `−${venue.cashCost} Cash`
                            : '0 Cash'}{' '}
                          · +{venue.baseStress} Stress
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
          ) : null}

          {/* Section 2: Làm thêm & Gig */}
          {section === 'economy' ? (
            <div data-testid="section-economy" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-ink">
                  Làm thêm & Gig
                </h2>
                <span className="text-[12px] text-ink-soft tabular-nums">
                  PNP việc lặp: {player.dailyCounts.repeatPnpEarned}/
                  {economyConfig.rules.repeatPnpPerDay} hôm nay
                </span>
              </div>

              {!player.branch ? (
                <p className="text-[12px] text-ink-soft">
                  Hoàn thành Prologue ở tab Story để xem các Gig thuộc nhánh của bạn.
                </p>
              ) : null}

              <div className="space-y-2.5">
                {visibleEconomyJobs.map((job) => {
                  const unlockCheck = evaluateUnlockCondition(
                    job.unlock,
                    evalPlayer,
                  );
                  const stressCheck = checkStressLockThreshold(
                    evalPlayer.stress,
                    job.lockStressAtLeast,
                    job.name,
                  );
                  const usedCount = player.dailyCounts.activities[job.id] ?? 0;
                  const limitReached = usedCount >= job.dailyLimit;
                  const insufficientAp = player.ap < job.ap;

                  let lockReason: string | null = null;
                  if (!unlockCheck.unlocked) {
                    lockReason = unlockCheck.reason ?? 'Đang khóa.';
                  } else if (stressCheck.locked) {
                    lockReason = stressCheck.reason ?? 'Stress quá cao.';
                  } else if (limitReached) {
                    lockReason = `Đã hết lượt hôm nay (${usedCount}/${job.dailyLimit}).`;
                  } else if (insufficientAp) {
                    lockReason = `Cần ${job.ap} AP (hiện có ${player.ap} AP).`;
                  }

                  const cashPreview = previewEconomyCash(job, player.skills);
                  const skillGainLabels = Object.entries(job.skillGains).map(
                    ([sId, val]) => {
                      const sName =
                        allSkills.find((s) => s.id === sId)?.name ?? sId;
                      return `+${val} ${sName}`;
                    },
                  );
                  const isBusy = busyActionKey === job.id;

                  return (
                    <div
                      key={job.id}
                      data-testid={`economy-${job.id}`}
                      className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                    >
                      <VisualPlaceholderBox
                        slotId={`ECONOMY_${job.id}`}
                        label={`Khung ảnh · ${job.name}`}
                      />

                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-[14px] font-semibold text-ink">
                            {job.name}
                          </p>
                          <span className="text-[11px] font-medium text-ink-muted shrink-0">
                            {job.kind === 'gig' ? 'Gig nhánh' : 'Làm thêm'}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] text-ink-soft tabular-nums">
                          −{job.ap} AP · +{cashPreview.total} Cash
                          {cashPreview.bonus > 0
                            ? ` (gồm +${cashPreview.bonus} thưởng kỹ năng)`
                            : ''}{' '}
                          · +{job.stress} Stress · {usedCount}/{job.dailyLimit}{' '}
                          lượt
                        </p>
                        {job.pnp > 0 ||
                        skillGainLabels.length > 0 ||
                        job.followers ? (
                          <p className="mt-1 text-[12px] text-sea-deep tabular-nums">
                            {[
                              job.pnp > 0 ? `+${job.pnp} PNP` : null,
                              ...skillGainLabels,
                              job.followers
                                ? `+${job.followers.min}–${job.followers.max} Followers`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        ) : null}
                      </div>

                      {job.affinity && job.affinity.length > 0 ? (
                        <p className="text-[11px] text-ink-muted">
                          TODO:{' '}
                          {job.affinity
                            .map((a) => `+${a.value} Affinity (${a.npc})`)
                            .join(', ')}{' '}
                          — chưa làm hệ thống NPC.
                        </p>
                      ) : null}

                      {lockReason ? (
                        <p className="text-[12px] leading-snug text-blush-deep">
                          {lockReason}
                        </p>
                      ) : null}

                      <button
                        type="button"
                        disabled={Boolean(lockReason) || isBusy}
                        onClick={() =>
                          void onDispatchAction({
                            activityId: job.id,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-sea-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-sea-deep"
                      >
                        {isBusy
                          ? 'Đang gửi...'
                          : `${job.kind === 'gig' ? 'Nhận Gig' : 'Làm ca'} (−${job.ap} AP, +${cashPreview.total} Cash)`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11.5px] text-ink-muted leading-relaxed">
                TODO: Tình huống ngẫu nhiên trong ca làm sẽ bổ sung ở đợt sau.
              </p>
            </div>
          ) : null}

          {/* Section 3: Hồi Stress (5 hoạt động từ config_leisure_venues_npc.json) */}
          {section === 'leisure' ? (
            <div data-testid="section-leisure" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-ink">
                  Hồi Stress
                </h2>
                <span className="text-[12px] text-ink-soft tabular-nums">
                  Stress hiện tại: {player.stress}/100
                </span>
              </div>

              <div className="space-y-2.5">
                {leisureActivities.map((act) => {
                  const unlockCheck = evaluateUnlockCondition(
                    act.unlock,
                    evalPlayer,
                  );
                  const usedCount = player.dailyCounts.activities[act.id] ?? 0;
                  const limitReached = usedCount >= act.dailyLimit;
                  const insufficientAp = player.ap < act.ap;
                  const costCash =
                    act.cashDelta < 0 ? Math.abs(act.cashDelta) : 0;
                  const insufficientCash = player.cash < costCash;

                  let lockReason: string | null = null;
                  if (!unlockCheck.unlocked) {
                    lockReason = unlockCheck.reason ?? 'Đang khóa.';
                  } else if (limitReached) {
                    lockReason = `Đã hết lượt hôm nay (${usedCount}/${act.dailyLimit}).`;
                  } else if (insufficientAp) {
                    lockReason = `Cần ${act.ap} AP (hiện có ${player.ap} AP).`;
                  } else if (insufficientCash) {
                    lockReason = `Cần ${costCash} Cash (hiện có ${player.cash} Cash).`;
                  }

                  const isBusy = busyActionKey === act.id;
                  const todoHint =
                    act.id === 'LEISURE_REST'
                      ? 'TODO: Cộng thêm −3 Stress khi trưng bình hoa (chưa làm cắm hoa).'
                      : act.id === 'LEISURE_GYM'
                        ? 'TODO: Quay Sự kiện 14 (chưa làm sự kiện ngẫu nhiên).'
                        : act.id === 'LEISURE_LIGHTHOUSE'
                          ? 'TODO: Quay Sự kiện 13 (chưa làm sự kiện ngẫu nhiên).'
                          : act.id === 'LEISURE_EATOUT'
                            ? 'TODO: Tính chung trần 2 món/ngày với Nấu ăn (chưa làm nấu ăn).'
                            : null;

                  return (
                    <div
                      key={act.id}
                      data-testid={`activity-${act.id}`}
                      className="rounded-2xl border border-beige-border bg-cream/65 px-4 py-3.5 space-y-2.5"
                    >
                      <VisualPlaceholderBox
                        slotId={`LEISURE_${act.id}`}
                        label={`Khung ảnh · ${act.name}`}
                      />

                      <div>
                        <p className="text-[14px] font-semibold text-ink">
                          {act.name}
                        </p>
                        <p className="mt-1 text-[12px] text-ink-soft tabular-nums">
                          {act.ap > 0 ? `−${act.ap} AP` : '0 AP'} ·{' '}
                          {act.cashDelta < 0
                            ? `${act.cashDelta} Cash`
                            : '0 Cash'}{' '}
                          · {act.stress} Stress · {usedCount}/{act.dailyLimit}{' '}
                          lượt
                        </p>
                      </div>

                      {todoHint ? (
                        <p className="text-[11px] text-ink-muted">{todoHint}</p>
                      ) : null}

                      {lockReason ? (
                        <p className="text-[12px] leading-snug text-blush-deep">
                          {lockReason}
                        </p>
                      ) : null}

                      <button
                        type="button"
                        disabled={Boolean(lockReason) || isBusy}
                        onClick={() =>
                          void onDispatchAction({
                            activityId: act.id,
                          })
                        }
                        className="w-full min-h-[44px] rounded-xl bg-blush-deep px-3.5 py-2 text-[13px] font-semibold text-pearl transition-opacity duration-150 hover:opacity-95 disabled:bg-beige disabled:text-ink-muted disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-blush-deep"
                      >
                        {isBusy
                          ? 'Đang gửi...'
                          : `${act.name} (${act.ap > 0 ? `−${act.ap} AP, ` : ''}${act.cashDelta < 0 ? `${act.cashDelta} Cash, ` : ''}${act.stress} Stress)`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11.5px] text-ink-muted leading-relaxed">
                TODO: Nấu ăn, câu cá, cắm hoa và đánh cờ sẽ bổ sung ở đợt sau.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </ScreenScaffold>
  );
}
