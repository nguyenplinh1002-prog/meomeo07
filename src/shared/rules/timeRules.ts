import balanceFactorsJson from '../../data/config_balance_factors.json';
import type { BalanceFactorsConfig } from './configTypes';
import type { DailyCounts, PlayerRecord } from './actionTypes';
import { calculateApRegenFromTimestamps } from './progressionRules';

const DEFAULT_BALANCE_CONFIG = balanceFactorsJson as BalanceFactorsConfig;

/** Asia/Ho_Chi_Minh is fixed UTC+7 with no daylight saving time. */
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getVietnamDateKey(timestampMs: number): string {
  const vnDate = new Date(timestampMs + VIETNAM_UTC_OFFSET_MS);
  const year = vnDate.getUTCFullYear();
  const month = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKeyToUtcDayNumber(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  return Math.floor(ms / MS_PER_DAY);
}

/**
 * Counts how many 00:00 Asia/Ho_Chi_Minh day boundaries have elapsed
 * between `fromDateKey` and `toDateKey` (clamped at >= 0).
 */
export function countElapsedVietnamDays(
  fromDateKey: string,
  toDateKey: string,
): number {
  const fromDay = parseDateKeyToUtcDayNumber(fromDateKey);
  const toDay = parseDateKeyToUtcDayNumber(toDateKey);
  if (fromDay === null || toDay === null) {
    return 0;
  }
  return Math.max(0, toDay - fromDay);
}

export function createEmptyDailyCounts(): DailyCounts {
  return {
    activities: {},
    skills: {},
    repeatPnpEarned: 0,
    dailyQuestChoiceId: null,
    dailyQuestsClaimed: [],
    dailyQuestApClaimed: 0,
    dailyTrainingCount: 0,
    dailyRankAHits: 0,
    dailyEconCount: 0,
    dailyLeisureQuestCount: 0,
    dailySocialQuestCount: 0,
  };
}

export function clampStress(
  stress: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): number {
  if (!Number.isFinite(stress)) {
    return config.resources.stressMin;
  }
  return Math.min(
    config.resources.stressMax,
    Math.max(config.resources.stressMin, Math.round(stress)),
  );
}

export interface LazyCatchUpResult {
  player: PlayerRecord;
  changed: boolean;
  elapsedDays: number;
  apGained: number;
  stressDecayed: number;
}

/**
 * Pure lazy catch-up run on server clock `nowMs` (no background timers):
 * 1. AP regen using single `apUpdatedAtMs`: pushes timestamp forward by consumed 30-min blocks;
 *    when AP reaches apMax (180), sets apUpdatedAtMs = nowMs so future spending gets no free backfill.
 * 2. Day rollover at 00:00 Asia/Ho_Chi_Minh: resets dailyCounts and applies stressDailyDecay (-10)
 *    for every elapsed day, clamped to [stressMin, stressMax].
 */
export function applyLazyCatchUp(
  player: PlayerRecord,
  nowMs: number,
  config: BalanceFactorsConfig = DEFAULT_BALANCE_CONFIG,
): LazyCatchUpResult {
  const apRegen = calculateApRegenFromTimestamps(
    {
      currentAp: player.ap,
      lastRegenAtMs: player.apUpdatedAtMs,
      nowMs,
    },
    config,
  );

  const currentDateKey = getVietnamDateKey(nowMs);
  const elapsedDays = countElapsedVietnamDays(player.dailyDate, currentDateKey);

  let nextStress = clampStress(player.stress, config);
  let stressDecayed = 0;
  let nextDailyCounts = player.dailyCounts;
  let nextDailyDate = player.dailyDate;

  if (elapsedDays > 0) {
    const rawDecayedStress = nextStress + config.resources.stressDailyDecay * elapsedDays;
    const clampedStress = clampStress(rawDecayedStress, config);
    stressDecayed = clampedStress - nextStress;
    nextStress = clampedStress;
    nextDailyCounts = createEmptyDailyCounts();
    nextDailyDate = currentDateKey;
  }

  const changed =
    apRegen.ap !== player.ap ||
    apRegen.lastRegenAtMs !== player.apUpdatedAtMs ||
    nextStress !== player.stress ||
    nextDailyDate !== player.dailyDate;

  return {
    player: {
      ...player,
      ap: apRegen.ap,
      apUpdatedAtMs: apRegen.lastRegenAtMs,
      stress: nextStress,
      dailyDate: nextDailyDate,
      dailyCounts: nextDailyCounts,
    },
    changed,
    elapsedDays,
    apGained: apRegen.gained,
    stressDecayed,
  };
}
