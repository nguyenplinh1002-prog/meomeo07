import balanceFactorsJson from '../../data/config_balance_factors.json';
import coreSkillsAdrJson from '../../data/config_core_skills_adr.json';
import economyGigsJson from '../../data/config_economy_gigs.json';
import leisureVenuesNpcJson from '../../data/config_leisure_venues_npc.json';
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
  CoreSkillEntry,
  CoreSkillsAdrConfig,
  EconomyGigsConfig,
  LeisureVenuesNpcConfig,
  LockStressRule,
  TrainingVenuesConfig,
  UnlockCondition,
  UnlockRulesConfig,
} from './configTypes';
import { calculateAdr, calculateSkillGain, roundToStep } from './progressionRules';
import {
  applyLazyCatchUp,
  clampStress,
  createEmptyDailyCounts,
  getVietnamDateKey,
} from './timeRules';

const BALANCE_CONFIG = balanceFactorsJson as BalanceFactorsConfig;
const SKILLS_CONFIG = coreSkillsAdrJson as CoreSkillsAdrConfig;
const ECONOMY_CONFIG = economyGigsJson as EconomyGigsConfig;
const LEISURE_CONFIG = leisureVenuesNpcJson as LeisureVenuesNpcConfig;
const TRAINING_CONFIG = trainingVenuesJson as TrainingVenuesConfig;
const UNLOCK_CONFIG = unlockRulesJson as UnlockRulesConfig;

export const INITIAL_PERSONALITY_VALUE = 20;

export const SYNC_ACTIVITY_ID = 'SYNC';
export const PROLOGUE_ACTIVITY_ID = 'STORY_COMPLETE_PROLOGUE';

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
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyDailyCounts();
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

  return { activities, skills };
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
    skills: { ...record.skills },
    adr: record.adr,
    dailyDate: record.dailyDate,
    dailyCounts: {
      activities: { ...record.dailyCounts.activities },
      skills: { ...record.dailyCounts.skills },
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
        // (e.g. movedHome, moveCostCash, pnp, professionalRespect, patronMilestone, ...)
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

/**
 * Pure server-side action evaluator (steps 3–5 of POST /api/action).
 * Receives already-loaded PlayerRecord and server clock `nowMs`.
 * Returns either a Vietnamese rejection reason (zero mutations) or the next PlayerRecord + deltas.
 */
export function evaluateGameAction(
  storedPlayer: PlayerRecord,
  rawInput: unknown,
  nowMs: number,
): ActionEvaluationResult {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      ok: false,
      status: 400,
      reason: 'Dữ liệu yêu cầu không hợp lệ.',
    };
  }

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
  const player = catchUp.player;

  // Special read/sync action: no idempotencyKey required, no activity_logs write
  if (activityId === SYNC_ACTIVITY_ID) {
    return {
      ok: true,
      writeActivityLog: false,
      nextPlayer: player,
      outcome: {
        activityId: SYNC_ACTIVITY_ID,
        message: 'Đã đồng bộ trạng thái nhân vật.',
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
      },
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

  /* ---------- Action A: STORY_COMPLETE_PROLOGUE (temporary test Prologue) ---------- */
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

    const nextPlayer: PlayerRecord = {
      ...player,
      branch: choiceId,
      prologueDone: true,
      skills: nextSkills,
      adr: nextAdr,
    };

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: PROLOGUE_ACTIVITY_ID,
        message: `Đã hoàn thành Prologue nhánh ${choiceId === 'solo' ? 'Solo' : 'Actor'} (+${bonus} ${skillName}).`,
        apDelta: 0,
        cashDelta: 0,
        stressDelta: 0,
        skillId,
        skillGain: bonus,
      },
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

    const nextDailyCounts: DailyCounts = {
      activities: {
        ...player.dailyCounts.activities,
        [trainingVenue.id]: usedVenueCount + 1,
      },
      skills: {
        ...player.dailyCounts.skills,
        [skillId]: sessionInDay,
      },
    };

    const nextPlayer: PlayerRecord = {
      ...player,
      ap: player.ap + apDelta,
      cash: player.cash + cashDelta,
      stress: nextStress,
      skills: nextSkills,
      adr: nextAdr,
      dailyCounts: nextDailyCounts,
    };

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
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
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action C: Leisure Rest (config_leisure_venues_npc.json) ---------- */
  if (activityId === 'LEISURE_REST') {
    const restDef = LEISURE_CONFIG.activities.find((a) => a.id === 'LEISURE_REST');
    if (!restDef) {
      return { ok: false, status: 500, reason: 'Không tìm thấy cấu hình Nghỉ ngơi.' };
    }

    const unlockCheck = evaluateUnlockCondition(restDef.unlock, player);
    if (!unlockCheck.unlocked) {
      return {
        ok: false,
        status: 403,
        reason: unlockCheck.reason ?? 'Hoạt động Nghỉ ngơi đang bị khóa.',
      };
    }

    const usedCount = player.dailyCounts.activities[restDef.id] ?? 0;
    if (usedCount >= restDef.dailyLimit) {
      return {
        ok: false,
        status: 403,
        reason: `Bạn đã Nghỉ ngơi đủ ${restDef.dailyLimit} lần trong hôm nay.`,
      };
    }

    if (player.ap < restDef.ap) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ AP để nghỉ ngơi (cần ${restDef.ap} AP, hiện có ${player.ap} AP).`,
      };
    }

    const costCash = restDef.cashDelta < 0 ? Math.abs(restDef.cashDelta) : 0;
    if (player.cash < costCash) {
      return {
        ok: false,
        status: 400,
        reason: `Không đủ Cash (cần ${costCash} Cash, hiện có ${player.cash} Cash).`,
      };
    }

    const apDelta = -restDef.ap;
    const cashDelta = restDef.cashDelta;
    const nextStress = clampStress(player.stress + restDef.stress, BALANCE_CONFIG);
    const stressDelta = nextStress - player.stress;

    const nextPlayer: PlayerRecord = {
      ...player,
      ap: player.ap + apDelta,
      cash: player.cash + cashDelta,
      stress: nextStress,
      dailyCounts: {
        activities: {
          ...player.dailyCounts.activities,
          [restDef.id]: usedCount + 1,
        },
        skills: { ...player.dailyCounts.skills },
      },
    };

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: restDef.id,
        message: `Đã nghỉ ngơi: ${stressDelta} Stress (${apDelta} AP).`,
        apDelta,
        cashDelta,
        stressDelta,
      },
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action D: Economy Jobs & Gigs (config_economy_gigs.json) ---------- */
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
      player.branch !== null &&
      economyJob.branch !== player.branch
    ) {
      return {
        ok: false,
        status: 403,
        reason: `Công việc "${economyJob.name}" dành cho nhánh khác.`,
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

    const nextSkills = { ...player.skills };
    for (const [sId, gain] of Object.entries(economyJob.skillGains)) {
      nextSkills[sId] = roundToStep((nextSkills[sId] ?? 0) + gain, 0.1);
    }
    const nextAdr = calculateAdr(player.branch ?? 'solo', nextSkills, SKILLS_CONFIG);

    const nextPlayer: PlayerRecord = {
      ...player,
      ap: player.ap + apDelta,
      cash: player.cash + cashDelta,
      stress: nextStress,
      skills: nextSkills,
      adr: nextAdr,
      dailyCounts: {
        activities: {
          ...player.dailyCounts.activities,
          [economyJob.id]: usedCount + 1,
        },
        skills: { ...player.dailyCounts.skills },
      },
    };

    return {
      ok: true,
      writeActivityLog: true,
      nextPlayer,
      outcome: {
        activityId: economyJob.id,
        message: `${economyJob.name}: +${cashDelta} Cash (${apDelta} AP, +${stressDelta} Stress).`,
        apDelta,
        cashDelta,
        stressDelta,
      },
      apDelta,
      cashDelta,
      stressDelta,
    };
  }

  /* ---------- Action E: Career unlock-table entries (Stress lock check from JSON) ---------- */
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
