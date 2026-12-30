import balanceFactorsJson from '../../data/config_balance_factors.json';
import coreSkillsAdrJson from '../../data/config_core_skills_adr.json';
import type {
  BalanceFactorsConfig,
  BranchId,
  CoreSkillsAdrConfig,
  ExecutionRank,
} from './configTypes';

const DEFAULT_CORE_SKILLS_CONFIG = coreSkillsAdrJson as CoreSkillsAdrConfig;
const DEFAULT_BALANCE_CONFIG = balanceFactorsJson as BalanceFactorsConfig;

export type SkillValuesMap = Partial<Record<string, number>>;

export function roundToStep(value: number, step = 0.1): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) {
    return 0;
  }
  const precision = Math.round(1 / step);
  return Math.round((value + Number.EPSILON) * precision) / precision;
}

/* ---------- 1. ADR ---------- */

/**
 * Calculates ADR = sum(weight * 100 * ln(1 + skill)), rounded to 0.1.
 * Reads weights and multiplier directly from config_core_skills_adr.json by default.
 */
export function calculateAdr(
  branch: BranchId,
  skills: SkillValuesMap,
  config: CoreSkillsAdrConfig = DEFAULT_CORE_SKILLS_CONFIG,
): number {
  const multiplier = config.adr.multiplier;
  let total = 0;

  for (const skillDef of config.skills) {
    const weight = skillDef.adrWeight[branch];
    if (!Number.isFinite(weight) || weight <= 0) {
      continue;
    }
    const rawValue = skills[skillDef.id] ?? 0;
    const safeSkill = Number.isFinite(rawValue) ? Math.max(0, rawValue) : 0;
    total += weight * multiplier * Math.log(1 + safeSkill);
  }

  return roundToStep(total, config.adr.roundTo);
}

/* ---------- 2. Skill Gain ---------- */

export function getStressFactorC(
  stress: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const minStress = config.resources.stressMin;
  const maxStress = config.resources.stressMax;
  const clamped = Number.isFinite(stress)
    ? Math.min(maxStress, Math.max(minStress, stress))
    : minStress;

  for (const band of config.stressLevels) {
    if (clamped >= band.min && clamped <= band.max) {
      return band.C;
    }
  }

  return config.stressLevels[config.stressLevels.length - 1]?.C ?? 1;
}

export function getDiminishingFactorD(
  currentSkill: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const constant = config.diminishingD.constant;
  const safeSkill = Number.isFinite(currentSkill) ? Math.max(0, currentSkill) : 0;
  return constant / (constant + safeSkill);
}

export function getRepeatFactorR(
  sessionInDay: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): number {
  const safeSession = Number.isFinite(sessionInDay)
    ? Math.max(1, Math.floor(sessionInDay))
    : 1;

  for (const band of config.repeatFactorR) {
    const meetsMin = safeSession >= band.fromSession;
    const meetsMax = band.toSession === null || safeSession <= band.toSession;
    if (meetsMin && meetsMax) {
      return band.R;
    }
  }

  return config.repeatFactorR[config.repeatFactorR.length - 1]?.R ?? 0.2;
}

export function getExecutionRuleForScore(
  scoreP: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): { rank: ExecutionRank; E: number } {
  const safeP = Number.isFinite(scoreP) ? scoreP : 0;
  const sorted = [...config.executionE].sort((a, b) => b.minP - a.minP);

  for (const rule of sorted) {
    if (safeP >= rule.minP) {
      return { rank: rule.rank, E: rule.E };
    }
  }

  const fallback = sorted[sorted.length - 1];
  return fallback ? { rank: fallback.rank, E: fallback.E } : { rank: 'C', E: 0.85 };
}

export function getExecutionRank(
  scoreP: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): ExecutionRank {
  return getExecutionRuleForScore(scoreP, config).rank;
}

export function getExecutionFactorE(
  scoreP: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): number {
  return getExecutionRuleForScore(scoreP, config).E;
}

export interface SkillGainInput {
  currentSkill: number;
  stress: number;
  baseGain: number;
  Q: number;
  sessionInDay: number;
  scoreP: number;
}

export interface SkillGainResult {
  gain: number;
  rawGain: number;
  rank: ExecutionRank;
  factors: {
    baseGain: number;
    Q: number;
    C: number;
    D: number;
    R: number;
    E: number;
  };
}

/**
 * Calculates Skill Gain = Base * Q * C * D * R * E, rounded to 0.1.
 */
export function calculateSkillGain(
  input: SkillGainInput,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): SkillGainResult {
  const C = getStressFactorC(input.stress, config);
  const D = getDiminishingFactorD(input.currentSkill, config);
  const R = getRepeatFactorR(input.sessionInDay, config);
  const { rank, E } = getExecutionRuleForScore(input.scoreP, config);

  const rawGain = input.baseGain * input.Q * C * D * R * E;
  const gain = roundToStep(rawGain, config.skillGain.roundTo);

  return {
    gain,
    rawGain,
    rank,
    factors: {
      baseGain: input.baseGain,
      Q: input.Q,
      C,
      D,
      R,
      E,
    },
  };
}

/* ---------- 3. AP Regeneration ---------- */

export interface ApRegenInput {
  currentAp: number;
  elapsedMinutes: number;
  remainderMinutes?: number;
}

export interface ApRegenResult {
  ap: number;
  gained: number;
  remainderMinutes: number;
  capped: boolean;
}

/**
 * Regenerates AP at +1 per 30 minutes (including offline time),
 * caps at apMax (180), and preserves leftover minutes when below cap.
 */
export function calculateApRegen(
  input: ApRegenInput,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): ApRegenResult {
  const apMax = config.resources.apMax;
  const minutesPerPoint = config.resources.apRegenMinutesPerPoint;

  const currentAp = Number.isFinite(input.currentAp) ? Math.max(0, input.currentAp) : 0;
  const priorRemainder =
    typeof input.remainderMinutes === 'number' && Number.isFinite(input.remainderMinutes)
      ? Math.max(0, input.remainderMinutes)
      : 0;
  const elapsedMinutes = Number.isFinite(input.elapsedMinutes)
    ? Math.max(0, input.elapsedMinutes)
    : 0;

  if (currentAp >= apMax) {
    return {
      ap: currentAp,
      gained: 0,
      remainderMinutes: 0,
      capped: true,
    };
  }

  const totalMinutes = priorRemainder + elapsedMinutes;
  const rawGained = Math.floor(totalMinutes / minutesPerPoint);
  const room = apMax - currentAp;
  const gained = Math.min(rawGained, room);
  const nextAp = currentAp + gained;
  const capped = nextAp >= apMax;
  const remainderMinutes = capped ? 0 : totalMinutes - rawGained * minutesPerPoint;

  return {
    ap: nextAp,
    gained,
    remainderMinutes,
    capped,
  };
}

export interface ApTimestampRegenInput {
  currentAp: number;
  lastRegenAtMs: number;
  nowMs: number;
}

export interface ApTimestampRegenResult {
  ap: number;
  gained: number;
  lastRegenAtMs: number;
  remainderMinutes: number;
  capped: boolean;
}

/**
 * Offline-safe AP regeneration using timestamps (ms).
 * Advances lastRegenAtMs only by consumed 30-minute ticks when below cap so leftover minutes are kept.
 */
export function calculateApRegenFromTimestamps(
  input: ApTimestampRegenInput,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): ApTimestampRegenResult {
  const minutesPerPoint = config.resources.apRegenMinutesPerPoint;
  const msPerPoint = minutesPerPoint * 60_000;
  const elapsedMs = Math.max(0, input.nowMs - input.lastRegenAtMs);

  const regen = calculateApRegen(
    {
      currentAp: input.currentAp,
      elapsedMinutes: elapsedMs / 60_000,
    },
    config,
  );

  const nextLastRegenAtMs = regen.capped
    ? input.nowMs
    : input.lastRegenAtMs + regen.gained * msPerPoint;

  return {
    ap: regen.ap,
    gained: regen.gained,
    lastRegenAtMs: nextLastRegenAtMs,
    remainderMinutes: regen.remainderMinutes,
    capped: regen.capped,
  };
}
