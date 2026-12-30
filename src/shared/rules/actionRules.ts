import balanceFactorsJson from '../../data/config_balance_factors.json';
import careerRankJson from '../../data/config_career_rank.json';
import coreSkillsAdrJson from '../../data/config_core_skills_adr.json';
import dailyQuestsJson from '../../data/config_daily_quests.json';
import economyGigsJson from '../../data/config_economy_gigs.json';
import leisureVenuesNpcJson from '../../data/config_leisure_venues_npc.json';
import statusPostsJson from '../../data/config_status_posts.json';
import trainingVenuesJson from '../../data/config_training_venues.json';
import unlockRulesJson from '../../data/config_unlock_rules.json';
import type {
  ActionOutcomeDetail,
  ActionRequestPayload,
  DailyCounts,
  HiddenPersonalitiesMap,
  PlayerPublicState,
  PlayerRecord,
  VisiblePersonalityBadge,
} from './actionTypes';
import { isPostMvpEntry, isUnlockLockedByTextOnly } from './configRules';
import type {
  BalanceFactorsConfig,
  BranchId,
  CareerRankConfig,
  CoreSkillEntry,
  CoreSkillsAdrConfig,
  DailyQuestsConfig,
  EconomyGigsConfig,
  LeisureVenuesNpcConfig,
  LockStressRule,
  StatusPostsConfig,
  TrainingVenuesConfig,
  UnlockCondition,
  UnlockRulesConfig,
} from './configTypes';
import {
  CHAPTER_1_ACTIVITY_ID,
  CHAPTER_2_ACTIVITY_ID,
  computeAutoCareerRank,
  createEmptyCareerProgress,
  DAILY_QUEST_CLAIM_ACTIVITY_ID,
  evaluateDailyQuestStatuses,
  getActiveDailyQuestIds,
  LEISURE_ACTIVITY_TO_QUEST_TAG,
  rankMeetsMinimum,
  resolveDailyQuestChoice,
  rollInclusiveInt,
  STATUS_POST_ACTIVITY_ID,
  SUPPORTED_STRESS_LEISURE_IDS,
  TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID,
  TEST_QUALIFY_RANK_2_ACTIVITY_ID,
} from './dailyLoopRules';
import { calculateAdr, calculateSkillGain, roundToStep } from './progressionRules';
import {
  applyLazyCatchUp,
  clampStress,
  createEmptyDailyCounts,
  getVietnamDateKey,
} from './timeRules';

const BALANCE_CONFIG = balanceFactorsJson as BalanceFactorsConfig;
const CAREER_RANK_CONFIG = careerRankJson as CareerRankConfig;
const SKILLS_CONFIG = coreSkillsAdrJson as CoreSkillsAdrConfig;
const DAILY_QUESTS_CONFIG = dailyQuestsJson as DailyQuestsConfig;
const ECONOMY_CONFIG = economyGigsJson as EconomyGigsConfig;
const LEISURE_CONFIG = leisureVenuesNpcJson as LeisureVenuesNpcConfig;
const STATUS_POSTS_CONFIG = statusPostsJson as StatusPostsConfig;
const TRAINING_CONFIG = trainingVenuesJson as TrainingVenuesConfig;
const UNLOCK_CONFIG = unlockRulesJson as UnlockRulesConfig;

export const INITIAL_PERSONALITY_VALUE = 20;

export const SYNC_ACTIVITY_ID = 'SYNC';
export const PROLOGUE_ACTIVITY_ID = 'STORY_COMPLETE_PROLOGUE';

export interface EvaluateGameActionOptions {
  /** Server-only env flag (process.env.TEST_MODE === 'true'). Defaults to false. */
  testModeEnabled?: boolean;
  /** Pure injectable RNG returning [0, 1) for deterministic server/unit testing. */
  rng?: () => number;
}

export function createInitialPersonalities(): HiddenPersonalitiesMap {
  return {
    disciplined: INITIAL_PERSONALITY_VALUE,
    introverted: INITIAL_PERSONALITY_VALUE,
    ambitious: INITIAL_PERSONALITY_VALUE,
    warm: INITIAL_PERSONALITY_VALUE,
    perfectionist: INITIAL_PERSONALITY_VALUE,
    bold: INITIAL_PERSONALITY_VALUE,
    pragmatic: INITIAL_PERSONALITY_VALUE,
  };
}

export function createInitialSkills(): Record<string, number> {
  const map: Record<string, number> = {};
  for (const skill of SKILLS_CONFIG.skills) {
    map[skill.id] = skill.initial;
  }
  return map;
}

export function createInitialPlayerRecord(
  playerId: string,
  nowMs: number,
): PlayerRecord {
  const skills = createInitialSkills();
  const initialAdr = calculateAdr('solo', skills, SKILLS_CONFIG);
  return {
    id: playerId,
    branch: null,
    ap: BALANCE_CONFIG.resources.apInitial,
    apUpdatedAtMs: nowMs,
    cash: BALANCE_CONFIG.resources.cashInitial,
    stress: BALANCE_CONFIG.resources.stressInitial,
    careerRank: 1,
    prologueDone: false,
    chapterDone: 0,
    pnp: 0,
    followers: 0,
    popularity: 0,
    portfolioDone: false,
    careerProgress: createEmptyCareerProgress(),
    skills,
    adr: initialAdr,
    dailyDate: getVietnamDateKey(nowMs),
    dailyCounts: createEmptyDailyCounts(),
    personalities: createInitialPersonalities(),
  };
}

export function getBranchSkills(branch: BranchId): CoreSkillEntry[] {
  return SKILLS_CONFIG.skills.filter((skill) => skill.adrWeight[branch] > 0);
}

export function isSkillInBranch(skillId: string, branch: BranchId): boolean {
  const def = SKILLS_CONFIG.skills.find((s) => s.id === skillId);
  return def !== undefined && def.adrWeight[branch] > 0;
}

export function normalizeDailyCounts(raw: unknown): DailyCounts {
  const empty = createEmptyDailyCounts();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return empty;
  }
  const obj = raw as Record<string, unknown>;
  const activities: Record<string, number> = {};
  const skills: Record<string, number> = {};

  if (obj.activities && typeof obj.activities === 'object' && !Array.isArray(obj.activities)) {
    for (const [k, v] of Object.entries(obj.activities as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        activities[k] = Math.floor(v);
      }
    }
  }
  if (obj.skills && typeof obj.skills === 'object' && !Array.isArray(obj.skills)) {
    for (const [k, v] of Object.entries(obj.skills as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        skills[k] = Math.floor(v);
      }
    }
  }

  const readNonNegInt = (key: string) => {
    const val = obj[key];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0
      ? Math.floor(val)
      : 0;
  };

  const dailyQuestChoiceId =
    typeof obj.dailyQuestChoiceId === 'string' && obj.dailyQuestChoiceId.trim().length > 0
      ? obj.dailyQuestChoiceId.trim()
      : null;

  const dailyQuestsClaimed = Array.isArray(obj.dailyQuestsClaimed)
    ? Array.from(
        new Set(
          obj.dailyQuestsClaimed.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          ),
        ),
      )
    : [];

  return {
    activities,
    skills,
    repeatPnpEarned: readNonNegInt('repeatPnpEarned'),
    dailyQuestChoiceId,
    dailyQuestsClaimed,
    dailyQuestApClaimed: readNonNegInt('dailyQuestApClaimed'),
    dailyTrainingCount: readNonNegInt('dailyTrainingCount'),
    dailyRankAHits: readNonNegInt('dailyRankAHits'),
    dailyEconCount: readNonNegInt('dailyEconCount'),
    dailyLeisureQuestCount: readNonNegInt('dailyLeisureQuestCount'),
    dailySocialQuestCount: readNonNegInt('dailySocialQuestCount'),
  };
}

/**
 * Converts internal player record into browser-safe public state.
 * Strictly strips numeric hidden personality values (docs/RULES.md).
 */
export function toPublicPlayerState(record: PlayerRecord): PlayerPublicState {
  const personalityThreshold =
    UNLOCK_CONFIG.features.find((f) => f.id === 'FEAT_PERSONALITY_NAME')?.unlock
      .personalityPoint ?? 40;

  const visiblePersonalities: VisiblePersonalityBadge[] = [];
  const labelMap: Record<keyof HiddenPersonalitiesMap, string> = {
    disciplined: 'Kỷ luật',
    introverted: 'Hướng nội',
    ambitious: 'Tham vọng',
    warm: 'Ấm áp',
    perfectionist: 'Cầu toàn',
    bold: 'Bản lĩnh',
    pragmatic: 'Thực tế',
  };

  for (const [key, value] of Object.entries(record.personalities) as Array<
    [keyof HiddenPersonalitiesMap, number]
  >) {
    if (value >= personalityThreshold && visiblePersonalities.length < 2) {
      visiblePersonalities.push({
        name: labelMap[key],
        color: value >= 65 ? 'do' : value >= 50 ? 'vang' : 'xanh',
      });
    }
  }

  return {
    id: record.id,
    branch: record.branch,
    ap: record.ap,
    maxAp: BALANCE_CONFIG.resources.apMax,
    apUpdatedAt: new Date(record.apUpdatedAtMs).toISOString(),
    cash: record.cash,
    stress: clampStress(record.stress, BALANCE_CONFIG),
    careerRank: record.careerRank,
    prologueDone: record.prologueDone,
    chapterDone: record.chapterDone,
    pnp: record.pnp,
    followers: record.followers,
    popularity: roundToStep(record.popularity, 0.1),
    portfolioDone: record.portfolioDone,
    careerProgress: { ...record.careerProgress },
    skills: { ...record.skills },
    adr: record.adr,
    dailyDate: record.dailyDate,
    dailyCounts: {
      ...record.dailyCounts,
      activities: { ...record.dailyCounts.activities },
      skills: { ...record.dailyCounts.skills },
      dailyQuestsClaimed: [...record.dailyCounts.dailyQuestsClaimed],
    },
    visiblePersonalities,
  };
}

export interface UnlockEvaluationResult {
  unlocked: boolean;
  reason?: string;
}

const DESCRIPTIVE_UNLOCK_KEYS = new Set(['text', 'extraText']);

function evaluateSingleUnlockConditionObject(
  cond: Record<string, unknown>,
  player: PlayerRecord,
  fallbackText?: string | null,
): UnlockEvaluationResult {
  if (cond.postMvp === true) {
    return { unlocked: false, reason: 'Nội dung này thuộc giai đoạn sau MVP.' };
  }
  if (cond.textOnly === true) {
    return {
      unlocked: false,
      reason:
        typeof cond.text === 'string' && cond.text.length > 0
          ? `Đang khóa (${cond.text}).`
          : 'Điều kiện mở khóa chưa có luật, hiện đang khóa.',
    };
  }

  for (const [key, expected] of Object.entries(cond)) {
    if (DESCRIPTIVE_UNLOCK_KEYS.has(key) || key === 'postMvp' || key === 'textOnly') {
      continue;
    }

    switch (key) {
      case 'prologueDone': {
        if (expected === true && !player.prologueDone) {
          return {
            unlocked: false,
            reason: 'Cần hoàn thành Prologue trong tab Story để mở khóa.',
          };
        }
        break;
      }
      case 'chapterDone': {
        if (typeof expected === 'number' && player.chapterDone < expected) {
          return {
            unlocked: false,
            reason: `Cần hoàn thành Chương ${expected} để mở khóa.`,
          };
        }
        break;
      }
      case 'careerRank': {
        if (typeof expected === 'number' && player.careerRank < expected) {
          return {
            unlocked: false,
            reason: `Cần đạt Career Rank ${expected} để mở khóa.`,
          };
        }
        break;
      }
      case 'adr': {
        if (typeof expected === 'number' && player.adr < expected) {
          return {
            unlocked: false,
            reason: `Cần đạt ADR tối thiểu ${expected} (hiện tại ${player.adr}).`,
          };
        }
        break;
      }
      case 'pnp': {
        if (typeof expected === 'number' && player.pnp < expected) {
          return {
            unlocked: false,
            reason: `Cần đạt tối thiểu ${expected} PNP (hiện tại ${player.pnp}).`,
          };
        }
        break;
      }
      case 'skills': {
        if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
          for (const [skillId, minVal] of Object.entries(
            expected as Record<string, unknown>,
          )) {
            if (typeof minVal === 'number') {
              const currentVal = player.skills[skillId] ?? 0;
              if (currentVal < minVal) {
                const skillName =
                  SKILLS_CONFIG.skills.find((s) => s.id === skillId)?.name ?? skillId;
                return {
                  unlocked: false,
                  reason: `Cần ${skillName} tối thiểu ${minVal} (hiện tại ${currentVal}).`,
                };
              }
            }
          }
        }
        break;
      }
      case 'anyOf': {
        if (!Array.isArray(expected) || expected.length === 0) {
          return { unlocked: false, reason: 'Điều kiện mở khóa chưa khả dụng.' };
        }
        let anyBranchPassed = false;
        for (const branchCond of expected) {
          if (branchCond && typeof branchCond === 'object' && !Array.isArray(branchCond)) {
            const subRes = evaluateSingleUnlockConditionObject(
              branchCond as Record<string, unknown>,
              player,
              fallbackText,
            );
            if (subRes.unlocked) {
              anyBranchPassed = true;
              break;
            }
          }
        }
        if (!anyBranchPassed) {
          return {
            unlocked: false,
            reason:
              fallbackText && fallbackText.length > 0
                ? `Đang khóa: ${fallbackText}.`
                : 'Chưa đủ điều kiện mở khóa.',
          };
        }
        break;
      }
      default: {
        // Any unlock condition key that the server does not yet track
        // (e.g. patronMilestone, professionalRespect, movedHome, moveCostCash, fishCaught, ...)
        // MUST be treated as LOCKED.
        return {
          unlocked: false,
          reason:
            fallbackText && fallbackText.length > 0
              ? `Đang khóa: ${fallbackText}.`
              : `Đang khóa (chưa đủ dữ kiện "${key}").`,
        };
      }
    }
  }

  return { unlocked: true };
}

export function evaluateUnlockCondition(
  unlock: UnlockCondition | null | undefined,
  player: PlayerRecord,
): UnlockEvaluationResult {
  if (!unlock) {
    return { unlocked: true };
  }
  if (isUnlockLockedByTextOnly(unlock)) {
    return {
      unlocked: false,
      reason:
        unlock.text && unlock.text.length > 0
          ? `Đang khóa (${unlock.text}).`
          : 'Điều kiện mở khóa chưa có luật, hiện đang khóa.',
    };
  }
  const fallbackText = unlock.extraText ?? unlock.text ?? null;
  return evaluateSingleUnlockConditionObject(
    unlock as unknown as Record<string, unknown>,
    player,
    fallbackText,
  );
}

/**
 * Checks Stress lock strictly using `lockStressAtLeast` read from JSON configs
 * (never hardcoding 70/80/90 in code).
 */
export function checkStressLockThreshold(
  stress: number,
  lockStressAtLeast: LockStressRule | undefined,
  activityName: string,
): { locked: boolean; reason?: string } {
  if (typeof lockStressAtLeast !== 'number') {
    return { locked: false };
  }
  if (stress >= lockStressAtLeast) {
    return {
      locked: true,
      reason: `Stress hiện tại là ${stress} (từ mức ${lockStressAtLeast} trở lên sẽ khóa "${activityName}"). Hãy nghỉ ngơi để giảm Stress trước.`,
    };
  }
  return { locked: false };
}

export interface ActionEvaluationError {
  ok: false;
  status: number;
  reason: string;
}

export interface ActionEvaluationSuccess {
  ok: true;
  writeActivityLog: boolean;
  nextPlayer: PlayerRecord;
  outcome: ActionOutcomeDetail;
  apDelta: number;
  cashDelta: number;
  stressDelta: number;
}

export type ActionEvaluationResult = ActionEvaluationError | ActionEvaluationSuccess;

function validateScorePercent(
  rawScore: unknown,
  required: boolean,
): { valid: true; value: number } | { valid: false; reason: string } {
  if (rawScore === undefined || rawScore === null) {
    if (required) {
      return { valid: false, reason: 'Thiếu điểm thực hiện (scorePercent).' };
    }
    return { valid: true, value: 0 };
  }
  if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) {
    return { valid: false, reason: 'Điểm thực hiện (scorePercent) không hợp lệ.' };
  }
  if (rawScore < 0 || rawScore > 100) {
    return {
      valid: false,
      reason: 'Điểm thực hiện (scorePercent) phải nằm trong khoảng từ 0 đến 100.',
    };
  }
  return { valid: true, value: rawScore };
}

function withAutoPromotion(
  player: PlayerRecord,
  outcome: ActionOutcomeDetail,
): { nextPlayer: PlayerRecord; outcome: ActionOutcomeDetail } {
  const promotedRank = computeAutoCareerRank(
    player,
    CAREER_RANK_CONFIG,
    SKILLS_CONFIG,
  );
  if (promotedRank > player.careerRank) {
    const rankName =
      CAREER_RANK_CONFIG.ranks.find((r) => r.rank === promotedRank)?.name ??
      `Rank ${promotedRank}`;
    return {
      nextPlayer: {
        ...player,
        careerRank: promotedRank,
      },
      outcome: {
        ...outcome,
        promotedToRank: promotedRank,
        message: `${outcome.message} Thăng hạng Career Rank ${promotedRank} (${rankName})!`,
      },
    };
  }
  return { nextPlayer: player, outcome };
}

function getOpeningRouteQuestCounts(id: string): string[] {
  return (
    CAREER_RANK_CONFIG.openingRouteQuest.find((item) => item.id === id)?.counts ?? []
  );
}

/**
 * Pure server-side action evaluator (steps 3–5 of POST /api/action).
 * Receives already-loaded PlayerRecord and server clock `nowMs`.
 * Returns either a Vietnamese rejection reason (zero mutations) or the next PlayerRecord + deltas.
 */
export function evaluateGameAction(
  storedPlayer: PlayerRecord,
  rawInput: unknown,
  nowMs: number,
  options: EvaluateGameActionOptions = {},
): ActionEvaluationResult {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      ok: false,
      status: 400,
      reason: 'Dữ liệu yêu cầu không hợp lệ.',
    };
  }

  const rng = options.rng ?? Math.random;
  const testModeEnabled = options.testModeEnabled === true;

  const input = rawInput as ActionRequestPayload;
  const activityId = typeof input.activityId === 'string' ? input.activityId.trim() : '';
  if (!activityId) {
    return {
      ok: false,
      status: 400,
      reason: 'Thiếu mã hành động (activityId).',
    };
  }

  // Step 3: Lazy catch-up AP regen + 00:00 Asia/Ho_Chi_Minh daily reset & Stress decay
  const catchUp = applyLazyCatchUp(storedPlayer, nowMs, BALANCE_CONFIG);
  const rolledQuestChoice = resolveDailyQuestChoice(
    catchUp.player.dailyCounts.dailyQuestChoiceId,
    rng(),
    DAILY_QUESTS_CONFIG,
  );
  const player: PlayerRecord = {
    ...catchUp.player,
    dailyCounts: {
      ...catchUp.player.dailyCounts,
      dailyQuestChoiceId: rolledQuestChoice,
    },
  };

  // Special read/sync action: no idempotencyKey required, no activity_logs write
  if (activityId === SYNC_ACTIVITY_ID) {
    const promoted = withAutoPromotion(player, {
      activityId: SYNC_ACTIVITY_ID,
      message: 'Đã đồng bộ trạng thái nhân vật.',
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    });
    return {
      ok: true,
      writeActivityLog: false,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    };
  }

  // Every non-SYNC action MUST provide a valid idempotencyKey
  const idempotencyKey =
    typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return {
      ok: false,
      status: 400,
      reason: 'Thiếu mã chống trùng lặp (idempotencyKey) hợp lệ.',
    };
  }

  // Reject any out-of-range scorePercent even on actions that don't require it
  if (input.scorePercent !== undefined && input.scorePercent !== null) {
    const scoreCheck = validateScorePercent(input.scorePercent, false);
    if (!scoreCheck.valid) {
      return { ok: false, status: 400, reason: scoreCheck.reason };
    }
  }

  /* ---------- Action A1: STORY_COMPLETE_PROLOGUE (TODO: replace with real Story flow) ---------- */
  if (activityId === PROLOGUE_ACTIVITY_ID) {
    if (player.prologueDone) {
      return {
        ok: false,
        status: 409,
        reason: 'Nhân vật này đã hoàn thành Prologue trước đó, không thể thực hiện lại.',
      };
    }

    const choiceId = typeof input.choiceId === 'string' ? input.choiceId.trim() : '';
    if (choiceId !== 'solo' && choiceId !== 'actor') {
      return {
        ok: false,
        status: 400,
        reason: 'Hãy chọn nhánh hợp lệ: Solo hoặc Actor.',
      };
    }

    const skillId = typeof input.skillId === 'string' ? input.skillId.trim() : '';
    if (!skillId || !isSkillInBranch(skillId, choiceId)) {
      return {
        ok: false,
        status: 400,
        reason: 'Sở trường phải thuộc đúng 6 kỹ năng của nhánh đã chọn.',
      };
    }

    const bonus = SKILLS_CONFIG.prologueTalentBonus;
    const nextSkills = {
      ...player.skills,
      [skillId]: roundToStep((player.skills[skillId] ?? 0) + bonus, 0.1),
    };
    const nextAdr = calculateAdr(choiceId, nextSkills, SKILLS_CONFIG);
    const skillName =
      SKILLS_CONFIG.skills.find((s) => s.id === skillId)?.name ?? skillId;

    const promoted = withAutoPromotion(
      {
        ...player,
        branch: choiceId,
        prologueDone: true,
        skills: nextSkills,
        adr: nextAdr,
      },
      {
        activityId: PROLOGUE_ACTIVITY_ID,
        message: `Đã hoàn thành Prologue nhánh ${choiceId === 'solo' ? 'Solo' : 'Actor'} (+${bonus} ${skillName}).`,
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
        skillId,
        skillGain: bonus,
      },
    );

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    };
  }

  /* ---------- Action A2: Temporary Chapter 1 & Chapter 2 Unlock Buttons (TODO) ---------- */
  if (activityId === CHAPTER_1_ACTIVITY_ID) {
    if (!player.prologueDone) {
      return {
        ok: false,
        status: 403,
        reason: 'Cần hoàn thành Prologue trước khi hoàn thành Chương 1.',
      };
    }
    if (player.chapterDone >= 1) {
      return {
        ok: false,
        status: 409,
        reason: 'Nhân vật đã hoàn thành Chương 1 trước đó.',
      };
    }

    const nextPlayer: PlayerRecord = {
      ...player,
      chapterDone: 1,
    };
    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: CHAPTER_1_ACTIVITY_ID,
        message: 'Đã hoàn thành Chương 1 (tạm). Đã mở khóa việc làm thêm và Ăn mì Hẻm Khói Bếp.',
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
      },
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    };
  }

  if (activityId === CHAPTER_2_ACTIVITY_ID) {
    if (player.chapterDone < 1) {
      return {
        ok: false,
        status: 403,
        reason: 'Cần hoàn thành Chương 1 trước khi hoàn thành Chương 2.',
      };
    }
    if (player.chapterDone >= 2) {
      return {
        ok: false,
        status: 409,
        reason: 'Nhân vật đã hoàn thành Chương 2 trước đó.',
      };
    }

    const nextPlayer: PlayerRecord = {
      ...player,
      chapterDone: 2,
    };
    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: CHAPTER_2_ACTIVITY_ID,
        message: 'Đã hoàn thành Chương 2 (tạm). Đã mở khóa Thuê phòng tập Xưởng Sóng.',
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
      },
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    };
  }

  /* ---------- Action A3: TEST_MODE-only Portfolio & Rank 2 Qualification (TODO) ---------- */
  if (
    activityId === TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID ||
    activityId === TEST_QUALIFY_RANK_2_ACTIVITY_ID
  ) {
    if (!testModeEnabled) {
      return {
        ok: false,
        status: 403,
        reason: 'Chế độ thử nghiệm (TEST_MODE) đang tắt trên máy chủ.',
      };
    }

    if (activityId === TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID) {
      if (player.portfolioDone) {
        return {
          ok: false,
          status: 409,
          reason: 'Portfolio đầu tay đã được đánh dấu hoàn thành trước đó.',
        };
      }

      // Only marks portfolioDone = true; adds ZERO skills, AP, Cash, or rewards.
      const promoted = withAutoPromotion(
        {
          ...player,
          portfolioDone: true,
        },
        {
          activityId: TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID,
          message: 'Đã đánh dấu hoàn thành Portfolio đầu tay (chế độ thử nghiệm).',
          apDelta: 0,
          cashDelta: 0,
          stressDelta: 0,
        },
      );

      return {
        ok: true,
        writeActivityLog: true,
        nextPlayer: promoted.nextPlayer,
        outcome: promoted.outcome,
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
      };
    }

    // TEST_QUALIFY_RANK_2: requires Prologue done so the player's branch is known.
    if (!player.prologueDone || !player.branch) {
      return {
        ok: false,
        status: 400,
        reason: 'Cần hoàn thành Prologue để xác định nhánh trước khi dùng nút Đủ điều kiện Rank 2.',
      };
    }

    const branchSkills = getBranchSkills(player.branch);
    const nextSkills = { ...player.skills };
    for (const skill of branchSkills) {
      const currentVal = nextSkills[skill.id] ?? skill.initial;
      if (currentVal < 15) {
        nextSkills[skill.id] = 15;
      }
    }
    const nextAdr = calculateAdr(player.branch, nextSkills, SKILLS_CONFIG);

    const rqTrainTarget =
      CAREER_RANK_CONFIG.openingRouteQuest.find((r) => r.id === 'RQ_TRAIN_10')?.count ?? 10;
    const rqJobTarget =
      CAREER_RANK_CONFIG.openingRouteQuest.find((r) => r.id === 'RQ_JOB_3')?.count ?? 3;
    const rqPostTarget =
      CAREER_RANK_CONFIG.openingRouteQuest.find((r) => r.id === 'RQ_POST_3')?.count ?? 3;

    const preparedPlayer: PlayerRecord = {
      ...player,
      chapterDone: Math.max(player.chapterDone, 2),
      portfolioDone: true,
      skills: nextSkills,
      adr: nextAdr,
      careerProgress: {
        ...player.careerProgress,
        rqTrainCount: Math.max(player.careerProgress.rqTrainCount, rqTrainTarget),
        rqJobCount: Math.max(player.careerProgress.rqJobCount, rqJobTarget),
        rqPostPracticeCount: Math.max(
          player.careerProgress.rqPostPracticeCount,
          rqPostTarget,
        ),
      },
    };

    const promoted = withAutoPromotion(preparedPlayer, {
      activityId: TEST_QUALIFY_RANK_2_ACTIVITY_ID,
      message: 'Đã chuẩn bị đủ điều kiện Rank 2 (6 kỹ năng ≥ 15, Chương 1–2, Portfolio, Route Quest).',
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    });

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta: 0,
      cashDelta: 0,
      stressDelta: 0,
    };
  }

  /* ---------- Action B: Training Venues (config_training_venues.json) ---------- */
  const trainingVenue = TRAINING_CONFIG.venues.find((v) => v.id === activityId);
  if (trainingVenue) {
    if (isPostMvpEntry(trainingVenue)) {
      return {
        ok: false,
        status: 403,
        reason: 'Địa điểm luyện tập này thuộc giai đoạn sau MVP và hiện chưa mở.',
      };
    }

    const scoreCheck = validateScorePercent(input.scorePercent, true);
    if (!scoreCheck.valid) {
      return { ok: false, status: 400, reason: scoreCheck.reason };
    }

    const skillId = typeof input.skillId === 'string' ? input.skillId.trim() : '';
    const skillDef = SKILLS_CONFIG.skills.find((s) => s.id === skillId);
    if (!skillDef) {
      return {
        ok: false,
        status: 400,
        reason: 'Mã kỹ năng luyện tập (skillId) không hợp lệ.',
      };
    }
    if (player.branch && !isSkillInBranch(skillId, player.branch)) {
      return {
        ok: false,
        status: 400,
        reason: `Kỹ năng "${skillDef.name}" không thuộc nhánh hiện tại của nhân vật.`,
      };
    }

    const unlockCheck = evaluateUnlockCondition(trainingVenue.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? 'Địa điểm luyện tập này đang bị khóa.',
      };
    }

    const stressLock = checkStressLockThreshold(
      player.stress,
      trainingVenue.lockStressAtLeast,
      trainingVenue.name,
    );
    if (stressLock.locked) {
      return {
        ok: false,
        status: 403,
        reason: stressLock.reason ?? 'Stress quá cao để luyện tập tại đây.',
      };
    }

    const usedVenueCount = player.dailyCounts.activities[trainingVenue.id] ?? 0;
    if (trainingVenue.dailyLimit !== null && usedVenueCount >= trainingVenue.dailyLimit) {
      return {
        ok: false,
        status: 403,
        reason: `Đã hết lượt trong ngày cho "${trainingVenue.name}" (${usedVenueCount}/${trainingVenue.dailyLimit}).`,
      };
    }

    if (player.ap < trainingVenue.ap) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ AP (cần ${trainingVenue.ap} AP, hiện có ${player.ap} AP).`,
      };
    }

    if (player.cash < trainingVenue.cashCost) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ Cash (cần ${trainingVenue.cashCost} Cash, hiện có ${player.cash} Cash).`,
      };
    }

    const currentSkillVal = player.skills[skillId] ?? 0;
    const sessionInDay = (player.dailyCounts.skills[skillId] ?? 0) + 1;
    const gainResult = calculateSkillGain(
      {
        currentSkill: currentSkillVal,
        stress: player.stress,
        baseGain: trainingVenue.baseGain,
        Q: trainingVenue.Q,
        sessionInDay,
        scoreP: scoreCheck.value,
      },
      BALANCE_CONFIG,
    );

    const execRule = BALANCE_CONFIG.executionE.find((e) => e.rank === gainResult.rank);
    const stressBonus = execRule?.stressBonus ?? 0;
    const rawNextStress = player.stress + trainingVenue.baseStress + stressBonus;
    const nextStress = clampStress(rawNextStress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    const apDelta = -trainingVenue.ap;
    const cashDelta = -trainingVenue.cashCost;
    const nextSkills = {
      ...player.skills,
      [skillId]: roundToStep(currentSkillVal + gainResult.gain, 0.1),
    };
    const branchForAdr: BranchId = player.branch ?? 'solo';
    const nextAdr = calculateAdr(branchForAdr, nextSkills, SKILLS_CONFIG);

    const rankAQuestMin =
      DAILY_QUESTS_CONFIG.quests.find((q) => q.id === 'DQ_RANK_A')?.goal.rank ?? 'A';
    const hitRankA = rankMeetsMinimum(gainResult.rank, rankAQuestMin);

    const nextDailyCounts: DailyCounts = {
      ...player.dailyCounts,
      activities: {
        ...player.dailyCounts.activities,
        [trainingVenue.id]: usedVenueCount + 1,
      },
      skills: {
        ...player.dailyCounts.skills,
        [skillId]: sessionInDay,
      },
      dailyTrainingCount: player.dailyCounts.dailyTrainingCount + 1,
      dailyRankAHits: player.dailyCounts.dailyRankAHits + (hitRankA ? 1 : 0),
    };

    const promoted = withAutoPromotion(
      {
        ...player,
        ap: player.ap + apDelta,
        cash: player.cash + cashDelta,
        stress: nextStress,
        skills: nextSkills,
        adr: nextAdr,
        careerProgress: {
          ...player.careerProgress,
          rqTrainCount: player.careerProgress.rqTrainCount + 1,
        },
        dailyCounts: nextDailyCounts,
      },
      {
        activityId: trainingVenue.id,
        message: `${trainingVenue.name}: ${skillDef.name} +${gainResult.gain} (Hạng ${gainResult.rank}, buổi ${sessionInDay}).`,
        apDelta,
        cashDelta,
        stressDelta,
        skillId,
        skillGain: gainResult.gain,
        rank: gainResult.rank,
        repeatFactorR: gainResult.factors.R,
        sessionInDay,
      },
    );

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action C1: 5 Stress-Recovery Leisure Activities ---------- */
  if (
    (SUPPORTED_STRESS_LEISURE_IDS as readonly string[]).includes(activityId)
  ) {
    const leisureDef = LEISURE_CONFIG.activities.find((a) => a.id === activityId);
    if (!leisureDef) {
      return {
        ok: false,
        status: 500,
        reason: `Không tìm thấy cấu hình hoạt động "${activityId}".`,
      };
    }

    const unlockCheck = evaluateUnlockCondition(leisureDef.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? `Hoạt động "${leisureDef.name}" đang bị khóa.`,
      };
    }

    const usedCount = player.dailyCounts.activities[leisureDef.id] ?? 0;
    if (usedCount >= leisureDef.dailyLimit) {
      return {
        ok: false,
        status: 403,
        reason: `Đã hết lượt trong ngày cho "${leisureDef.name}" (${usedCount}/${leisureDef.dailyLimit}).`,
      };
    }

    if (player.ap < leisureDef.ap) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ AP cho "${leisureDef.name}" (cần ${leisureDef.ap} AP, hiện có ${player.ap} AP).`,
      };
    }

    const costCash = leisureDef.cashDelta < 0 ? Math.abs(leisureDef.cashDelta) : 0;
    if (player.cash < costCash) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ Cash (cần ${costCash} Cash, hiện có ${player.cash} Cash).`,
      };
    }

    const apDelta = -leisureDef.ap;
    const cashDelta = leisureDef.cashDelta;
    // TODO: Cộng thêm extraStressWithFlower (-3) cho LEISURE_REST khi có tính năng cắm hoa.
    // TODO: Quay Sự kiện 14 (LEISURE_GYM) / Sự kiện 13 (LEISURE_LIGHTHOUSE) khi có sự kiện ngẫu nhiên.
    // TODO: Tính LEISURE_EATOUT vào trần chung 2 món/ngày khi có tính năng nấu ăn.
    const nextStress = clampStress(player.stress + leisureDef.stress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    const leisureQuestActivities =
      DAILY_QUESTS_CONFIG.quests.find((q) => q.id === 'DQ_LEISURE_1')?.goal.activities ?? [];
    const mappedTag = LEISURE_ACTIVITY_TO_QUEST_TAG[leisureDef.id];
    const countsForLeisureQuest = Boolean(
      mappedTag && leisureQuestActivities.includes(mappedTag),
    );

    const nextPlayer: PlayerRecord = {
      ...player,
      ap: player.ap + apDelta,
      cash: player.cash + cashDelta,
      stress: nextStress,
      dailyCounts: {
        ...player.dailyCounts,
        activities: {
          ...player.dailyCounts.activities,
          [leisureDef.id]: usedCount + 1,
        },
        skills: { ...player.dailyCounts.skills },
        dailyLeisureQuestCount:
          player.dailyCounts.dailyLeisureQuestCount + (countsForLeisureQuest ? 1 : 0),
      },
    };

    const parts: string[] = [`${stressDelta} Stress`];
    if (apDelta !== 0) parts.push(`${apDelta} AP`);
    if (cashDelta !== 0) parts.push(`${cashDelta > 0 ? `+${cashDelta}` : cashDelta} Cash`);

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: leisureDef.id,
        message: `${leisureDef.name}: ${parts.join(', ')}.`,
        apDelta,
        cashDelta,
        stressDelta,
      },
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action C2: Status Posts (config_status_posts.json) ---------- */
  if (activityId === STATUS_POST_ACTIVITY_ID) {
    const leisurePostDef = LEISURE_CONFIG.activities.find(
      (a) => a.id === STATUS_POST_ACTIVITY_ID,
    );
    if (!leisurePostDef) {
      return {
        ok: false,
        status: 500,
        reason: 'Không tìm thấy cấu hình Bài đăng có thưởng.',
      };
    }

    const unlockCheck = evaluateUnlockCondition(leisurePostDef.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? 'Tính năng Đăng bài đang bị khóa.',
      };
    }

    const topicId = typeof input.choiceId === 'string' ? input.choiceId.trim() : '';
    const topic = STATUS_POSTS_CONFIG.topics.find((t) => t.id === topicId);
    if (!topic || isPostMvpEntry(topic)) {
      return {
        ok: false,
        status: 400,
        reason: 'Hãy chọn chủ đề bài đăng hợp lệ.',
      };
    }

    const topicUnlock = evaluateUnlockCondition(topic.unlock, player);
    if (!topicUnlock.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: topicUnlock.reason ?? `Chủ đề "${topic.name}" hiện đang khóa.`,
      };
    }

    const postRules = STATUS_POSTS_CONFIG.rules;
    const dailyLimit = Math.min(leisurePostDef.dailyLimit, postRules.rewardedPerDay);
    const usedCount = player.dailyCounts.activities[STATUS_POST_ACTIVITY_ID] ?? 0;
    if (usedCount >= dailyLimit) {
      return {
        ok: false,
        status: 403,
        reason: `Đã đăng đủ ${dailyLimit} bài có thưởng trong hôm nay.`,
      };
    }

    if (player.ap < postRules.ap) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ AP (cần ${postRules.ap} AP, hiện có ${player.ap} AP).`,
      };
    }

    const apDelta = -postRules.ap;
    const cashDelta = postRules.cash;
    const nextStress = clampStress(player.stress + postRules.stress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    // TODO: Bình luận tiêu cực từ Rank 2 (DX47) và giảm Popularity khi Introverted >= 45
    // chưa có thông số số học trong config_status_posts.json nên tạm để TODO.
    const followersDelta = rollInclusiveInt(
      topic.followers.min,
      topic.followers.max,
      rng(),
    );
    const popularityDelta = roundToStep(
      followersDelta / postRules.followersPerPopularity,
      0.1,
    );

    const rqPostIds = getOpeningRouteQuestCounts('RQ_POST_3');
    const countsForRqPost = rqPostIds.includes(topic.id);

    const promoted = withAutoPromotion(
      {
        ...player,
        ap: player.ap + apDelta,
        cash: player.cash + cashDelta,
        stress: nextStress,
        followers: player.followers + followersDelta,
        popularity: roundToStep(player.popularity + popularityDelta, 0.1),
        careerProgress: {
          ...player.careerProgress,
          rqPostPracticeCount:
            player.careerProgress.rqPostPracticeCount + (countsForRqPost ? 1 : 0),
        },
        dailyCounts: {
          ...player.dailyCounts,
          activities: {
            ...player.dailyCounts.activities,
            [STATUS_POST_ACTIVITY_ID]: usedCount + 1,
          },
          skills: { ...player.dailyCounts.skills },
          dailySocialQuestCount: player.dailyCounts.dailySocialQuestCount + 1,
        },
      },
      {
        activityId: STATUS_POST_ACTIVITY_ID,
        message: `Đã đăng bài "${topic.name}": +${followersDelta} Followers (+${popularityDelta.toFixed(1)} Popularity, ${stressDelta} Stress).`,
        apDelta,
        cashDelta,
        stressDelta,
        followersDelta,
        popularityDelta,
      },
    );

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action D: Economy Jobs & 4 Gigs (config_economy_gigs.json) ---------- */
  const economyJob = ECONOMY_CONFIG.jobs.find((j) => j.id === activityId);
  if (economyJob) {
    if (isPostMvpEntry(economyJob)) {
      return {
        ok: false,
        status: 403,
        reason: 'Công việc này thuộc giai đoạn sau MVP và hiện chưa mở.',
      };
    }

    if (
      economyJob.branch !== 'both' &&
      (!player.branch || economyJob.branch !== player.branch)
    ) {
      return {
        ok: false,
        status: 403,
        reason: `Công việc "${economyJob.name}" dành cho nhánh ${economyJob.branch === 'solo' ? 'Solo' : 'Actor'}.`,
      };
    }

    const unlockCheck = evaluateUnlockCondition(economyJob.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? `Công việc "${economyJob.name}" đang bị khóa.`,
      };
    }

    const stressLock = checkStressLockThreshold(
      player.stress,
      economyJob.lockStressAtLeast,
      economyJob.name,
    );
    if (stressLock.locked) {
      return {
        ok: false,
        status: 403,
        reason: stressLock.reason ?? 'Stress quá cao để làm việc.',
      };
    }

    const usedCount = player.dailyCounts.activities[economyJob.id] ?? 0;
    if (usedCount >= economyJob.dailyLimit) {
      return {
        ok: false,
        status: 403,
        reason: `Đã hết lượt trong ngày cho "${economyJob.name}" (${usedCount}/${economyJob.dailyLimit}).`,
      };
    }

    if (player.ap < economyJob.ap) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ AP (cần ${economyJob.ap} AP, hiện có ${player.ap} AP).`,
      };
    }

    let cashBonus = 0;
    if (economyJob.cashSkillBonus) {
      const skillVal = player.skills[economyJob.cashSkillBonus.skill] ?? 0;
      const rawBonus = skillVal * economyJob.cashSkillBonus.multiplier;
      const roundedBonus =
        economyJob.cashSkillBonus.rounding === 'floor'
          ? Math.floor(rawBonus)
          : economyJob.cashSkillBonus.rounding === 'ceil'
            ? Math.ceil(rawBonus)
            : Math.round(rawBonus);
      cashBonus = Math.min(economyJob.cashSkillBonus.cap, Math.max(0, roundedBonus));
    }

    const apDelta = -economyJob.ap;
    const cashDelta = economyJob.cashReward + cashBonus;
    const nextStress = clampStress(player.stress + economyJob.stress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    // Repeat PNP cap per day from config_economy_gigs.json (repeatPnpPerDay = 25)
    const repeatPnpCap = ECONOMY_CONFIG.rules.repeatPnpPerDay;
    const remainingRepeatPnp = Math.max(
      0,
      repeatPnpCap - player.dailyCounts.repeatPnpEarned,
    );
    const pnpDelta = Math.min(economyJob.pnp, remainingRepeatPnp);
    const nextRepeatPnpEarned = player.dailyCounts.repeatPnpEarned + pnpDelta;

    let followersDelta = 0;
    let popularityDelta = 0;
    if (economyJob.followers) {
      followersDelta = rollInclusiveInt(
        economyJob.followers.min,
        economyJob.followers.max,
        rng(),
      );
      popularityDelta = roundToStep(
        followersDelta / STATUS_POSTS_CONFIG.rules.followersPerPopularity,
        0.1,
      );
    }

    const nextSkills = { ...player.skills };
    for (const [sId, gain] of Object.entries(economyJob.skillGains)) {
      nextSkills[sId] = roundToStep((nextSkills[sId] ?? 0) + gain, 0.1);
    }
    const nextAdr = calculateAdr(player.branch ?? 'solo', nextSkills, SKILLS_CONFIG);

    // RQ_JOB_3 strictly counts ONLY IDs listed in config_career_rank.json (JOB_SAO_MAI, JOB_NOODLE).
    // Gigs NEVER count toward RQ_JOB_3; gigs increment gigsDone instead.
    // DQ_ECON_1 counts BOTH jobs and gigs.
    const rqJobIds = getOpeningRouteQuestCounts('RQ_JOB_3');
    const countsForRqJob = rqJobIds.includes(economyJob.id);
    const isGig = economyJob.kind === 'gig';

    // TODO: Cộng Affinity (ví dụ JOB_NOODLE +1 Chú Bảy) và tình huống trong ca làm khi triển khai NPC/Sự kiện.
    const messageParts: string[] = [
      `+${cashDelta} Cash`,
      `${apDelta} AP`,
      `+${stressDelta} Stress`,
    ];
    if (pnpDelta > 0) messageParts.push(`+${pnpDelta} PNP`);
    if (followersDelta > 0) {
      messageParts.push(`+${followersDelta} Followers`);
    }

    const promoted = withAutoPromotion(
      {
        ...player,
        ap: player.ap + apDelta,
        cash: player.cash + cashDelta,
        stress: nextStress,
        pnp: player.pnp + pnpDelta,
        followers: player.followers + followersDelta,
        popularity: roundToStep(player.popularity + popularityDelta, 0.1),
        skills: nextSkills,
        adr: nextAdr,
        careerProgress: {
          ...player.careerProgress,
          rqJobCount: player.careerProgress.rqJobCount + (countsForRqJob ? 1 : 0),
          gigsDone: player.careerProgress.gigsDone + (isGig ? 1 : 0),
        },
        dailyCounts: {
          ...player.dailyCounts,
          activities: {
            ...player.dailyCounts.activities,
            [economyJob.id]: usedCount + 1,
          },
          skills: { ...player.dailyCounts.skills },
          repeatPnpEarned: nextRepeatPnpEarned,
          dailyEconCount: player.dailyCounts.dailyEconCount + 1,
        },
      },
      {
        activityId: economyJob.id,
        message: `${economyJob.name}: ${messageParts.join(', ')}.`,
        apDelta,
        cashDelta,
        stressDelta,
        ...(pnpDelta > 0 ? { pnpDelta } : {}),
        ...(followersDelta > 0 ? { followersDelta, popularityDelta } : {}),
      },
    );

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action E: Daily Quest Claim (config_daily_quests.json, status="tam") ---------- */
  if (activityId === DAILY_QUEST_CLAIM_ACTIVITY_ID) {
    const questId = typeof input.choiceId === 'string' ? input.choiceId.trim() : '';
    const activeQuestIds = getActiveDailyQuestIds(
      player.dailyCounts,
      DAILY_QUESTS_CONFIG,
    );
    if (!questId || !activeQuestIds.includes(questId)) {
      return {
        ok: false,
        status: 400,
        reason: 'Nhiệm vụ này không thuộc danh sách nhiệm vụ hôm nay.',
      };
    }

    if (player.dailyCounts.dailyQuestsClaimed.includes(questId)) {
      return {
        ok: false,
        status: 409,
        reason: 'Bạn đã nhận thưởng nhiệm vụ này trong hôm nay rồi.',
      };
    }

    const statuses = evaluateDailyQuestStatuses(player, DAILY_QUESTS_CONFIG);
    const status = statuses.find((s) => s.quest.id === questId);
    if (!status) {
      return {
        ok: false,
        status: 400,
        reason: 'Không tìm thấy thông tin nhiệm vụ ngày.',
      };
    }
    if (!status.completed) {
      return {
        ok: false,
        status: 403,
        reason: `Nhiệm vụ "${status.quest.name}" chưa hoàn thành (${status.current}/${status.target}).`,
      };
    }

    const quest = status.quest;
    const maxQuestApPerDay = DAILY_QUESTS_CONFIG.rules.maxApPerDay;
    const remainingQuestApAllowance = Math.max(
      0,
      maxQuestApPerDay - player.dailyCounts.dailyQuestApClaimed,
    );
    const allowedQuestAp = Math.min(quest.apReward, remainingQuestApAllowance);

    const apMax = BALANCE_CONFIG.resources.apMax;
    const nextAp = Math.min(apMax, player.ap + allowedQuestAp);
    const apDelta = nextAp - player.ap;
    const nextApUpdatedAtMs = nextAp >= apMax ? nowMs : player.apUpdatedAtMs;

    const cashDelta = quest.cashReward;
    const pnpDelta = quest.pnp;
    const nextStress = clampStress(player.stress + quest.stress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    // TODO: Cộng Affinity (+2 ở DQ_SOCIAL_1) khi hệ thống NPC & quản lý được xây dựng.
    const rewardParts: string[] = [];
    if (apDelta > 0) rewardParts.push(`+${apDelta} AP`);
    if (cashDelta > 0) rewardParts.push(`+${cashDelta} Cash`);
    if (pnpDelta > 0) rewardParts.push(`+${pnpDelta} PNP`);
    if (stressDelta !== 0) rewardParts.push(`${stressDelta} Stress`);

    const promoted = withAutoPromotion(
      {
        ...player,
        ap: nextAp,
        apUpdatedAtMs: nextApUpdatedAtMs,
        cash: player.cash + cashDelta,
        stress: nextStress,
        pnp: player.pnp + pnpDelta,
        dailyCounts: {
          ...player.dailyCounts,
          activities: { ...player.dailyCounts.activities },
          skills: { ...player.dailyCounts.skills },
          dailyQuestsClaimed: [...player.dailyCounts.dailyQuestsClaimed, quest.id],
          dailyQuestApClaimed:
            player.dailyCounts.dailyQuestApClaimed + allowedQuestAp,
        },
      },
      {
        activityId: DAILY_QUEST_CLAIM_ACTIVITY_ID,
        questId: quest.id,
        message: `Đã nhận thưởng "${quest.name}"${rewardParts.length > 0 ? `: ${rewardParts.join(', ')}` : ''}.`,
        apDelta,
        cashDelta,
        stressDelta,
        ...(pnpDelta > 0 ? { pnpDelta } : {}),
      },
    );

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer: promoted.nextPlayer,
      outcome: promoted.outcome,
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action F: Career unlock-table entries (Stress lock check from JSON) ---------- */
  const unlockActivity = UNLOCK_CONFIG.activities.find((a) => a.id === activityId);
  if (unlockActivity) {
    if (isPostMvpEntry(unlockActivity)) {
      return {
        ok: false,
        status: 403,
        reason: 'Hoạt động này thuộc giai đoạn sau MVP và hiện chưa mở.',
      };
    }

    const stressLock = checkStressLockThreshold(
      player.stress,
      unlockActivity.lockStressAtLeast,
      unlockActivity.name,
    );
    if (stressLock.locked) {
      return {
        ok: false,
        status: 403,
        reason: stressLock.reason ?? 'Stress quá cao để thực hiện hoạt động này.',
      };
    }

    const unlockCheck = evaluateUnlockCondition(unlockActivity.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? `Hoạt động "${unlockActivity.name}" đang bị khóa.`,
      };
    }

    return {
      ok: false,
      status: 400,
      reason: `Hoạt động "${unlockActivity.name}" chưa được triển khai trong phiên bản này.`,
    };
  }

  /* ---------- Unknown activityId ---------- */
  return {
    ok: false,
    status: 400,
    reason: `Mã hành động "${activityId}" không hợp lệ.`,
  };
}
