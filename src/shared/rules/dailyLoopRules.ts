import careerRankJson from '../../data/config_career_rank.json';
import coreSkillsAdrJson from '../../data/config_core_skills_adr.json';
import dailyQuestsJson from '../../data/config_daily_quests.json';
import {
  getDailyQuestsTuning,
  type DailyQuestsTuningFile,
} from '../../data/dailyQuestsTuning';
import type {
  CareerProgress,
  DailyCounts,
  PlayerPublicState,
  PlayerRecord,
} from './actionTypes';
import type {
  BranchId,
  CareerRankConfig,
  CareerRankEntry,
  CoreSkillsAdrConfig,
  DailyQuestEntry,
  DailyQuestsConfig,
  ExecutionRank,
  OpeningRouteQuestItem,
} from './configTypes';
import { roundToStep } from './progressionRules';

const CAREER_RANK_CONFIG = careerRankJson as CareerRankConfig;
const SKILLS_CONFIG = coreSkillsAdrJson as CoreSkillsAdrConfig;
const DAILY_QUESTS_CONFIG = dailyQuestsJson as DailyQuestsConfig;

export const DAILY_QUEST_CLAIM_ACTIVITY_ID = 'DAILY_QUEST_CLAIM';
export const CHAPTER_1_ACTIVITY_ID = 'STORY_COMPLETE_CHAPTER_1';
export const CHAPTER_2_ACTIVITY_ID = 'STORY_COMPLETE_CHAPTER_2';
export const TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID = 'TEST_COMPLETE_PORTFOLIO';
export const TEST_QUALIFY_RANK_2_ACTIVITY_ID = 'TEST_QUALIFY_RANK_2';

export const SUPPORTED_STRESS_LEISURE_IDS = [
  'LEISURE_REST',
  'LEISURE_GYM',
  'LEISURE_LIGHTHOUSE',
  'LEISURE_EATOUT',
  'LEISURE_WATER_PLANTS',
] as const;

export const STATUS_POST_ACTIVITY_ID = 'LEISURE_STATUS_POST';

/** Maps leisure activity IDs to the activity category names used in config_daily_quests.json. */
export const LEISURE_ACTIVITY_TO_QUEST_TAG: Readonly<Record<string, string>> = {
  LEISURE_GYM: 'gym',
  LEISURE_LIGHTHOUSE: 'lighthouse',
};

export function createEmptyCareerProgress(): CareerProgress {
  return {
    rqTrainCount: 0,
    rqJobCount: 0,
    rqPostPracticeCount: 0,
    gigsDone: 0,
  };
}

export function normalizeCareerProgress(raw: unknown): CareerProgress {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyCareerProgress();
  }
  const obj = raw as Record<string, unknown>;
  const readNonNegInt = (key: string) => {
    const val = obj[key];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0
      ? Math.floor(val)
      : 0;
  };
  return {
    rqTrainCount: readNonNegInt('rqTrainCount'),
    rqJobCount: readNonNegInt('rqJobCount'),
    rqPostPracticeCount: readNonNegInt('rqPostPracticeCount'),
    gigsDone: readNonNegInt('gigsDone'),
  };
}

/**
 * Pure server-side inclusive integer roll using an injectable RNG in [0, 1).
 */
export function rollInclusiveInt(min: number, max: number, rngValue: number): number {
  const safeMin = Math.ceil(Math.min(min, max));
  const safeMax = Math.floor(Math.max(min, max));
  const clampedRng = Number.isFinite(rngValue)
    ? Math.min(0.999999999, Math.max(0, rngValue))
    : 0;
  return safeMin + Math.floor(clampedRng * (safeMax - safeMin + 1));
}

/**
 * Picks the daily rotating oneOf quest once per Vietnam day using weights from
 * config_daily_quests_tuning.json (status="tam", 0.5 / 0.5).
 * If dailyQuestChoiceId is already valid for today, returns it unchanged.
 */
export function resolveDailyQuestChoice(
  currentChoiceId: string | null | undefined,
  rngValue: number,
  config: DailyQuestsConfig = DAILY_QUESTS_CONFIG,
  tuning: DailyQuestsTuningFile = getDailyQuestsTuning(),
): string {
  const candidates = config.rules.dailySet.oneOf;
  if (candidates.length === 0) {
    return '';
  }
  if (currentChoiceId && candidates.includes(currentChoiceId)) {
    return currentChoiceId;
  }

  const weights = candidates.map((id) => {
    const w = tuning.oneOfSelection.weights[id];
    return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1;
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  const clampedRng = Number.isFinite(rngValue)
    ? Math.min(0.999999999, Math.max(0, rngValue))
    : 0;
  const threshold = clampedRng * totalWeight;

  let cumulative = 0;
  for (let i = 0; i < candidates.length; i++) {
    cumulative += weights[i];
    if (threshold < cumulative) {
      return candidates[i];
    }
  }
  return candidates[candidates.length - 1];
}

export function getActiveDailyQuestIds(
  dailyCounts: Pick<DailyCounts, 'dailyQuestChoiceId'>,
  config: DailyQuestsConfig = DAILY_QUESTS_CONFIG,
): string[] {
  const chosen =
    dailyCounts.dailyQuestChoiceId &&
    config.rules.dailySet.oneOf.includes(dailyCounts.dailyQuestChoiceId)
      ? dailyCounts.dailyQuestChoiceId
      : config.rules.dailySet.oneOf[0] ?? null;

  const activeSet = new Set<string>(config.rules.dailySet.always);
  if (chosen) {
    activeSet.add(chosen);
  }
  return config.quests
    .filter((quest) => activeSet.has(quest.id))
    .map((quest) => quest.id);
}

export function rankMeetsMinimum(actual: ExecutionRank, minRequired: ExecutionRank): boolean {
  const order: Record<ExecutionRank, number> = { C: 1, B: 2, A: 3, S: 4 };
  return order[actual] >= order[minRequired];
}

export interface DailyQuestStatusItem {
  quest: DailyQuestEntry;
  current: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  canClaim: boolean;
  unavailableNote: string | null;
  todoRewardNote: string | null;
}

export function evaluateDailyQuestStatuses(
  player: Pick<PlayerPublicState, 'careerRank' | 'dailyCounts'>,
  config: DailyQuestsConfig = DAILY_QUESTS_CONFIG,
): DailyQuestStatusItem[] {
  const activeIds = getActiveDailyQuestIds(player.dailyCounts, config);
  const claimedSet = new Set(player.dailyCounts.dailyQuestsClaimed);

  return activeIds
    .map((id) => config.quests.find((q) => q.id === id))
    .filter((q): q is DailyQuestEntry => Boolean(q))
    .map((quest) => {
      let current = 0;
      const target = quest.goal.count;

      switch (quest.goal.type) {
        case 'training_done':
          current = player.dailyCounts.dailyTrainingCount;
          break;
        case 'training_rank_at_least':
          current = player.dailyCounts.dailyRankAHits;
          break;
        case 'job_or_gig_done':
          current = player.dailyCounts.dailyEconCount;
          break;
        case 'leisure_done':
          current = player.dailyCounts.dailyLeisureQuestCount;
          break;
        case 'social_done':
          current = player.dailyCounts.dailySocialQuestCount;
          break;
        default:
          current = 0;
      }

      const claimed = claimedSet.has(quest.id);
      const completed = current >= target;

      // DQ_LEISURE_1 currently only has Gym and Lighthouse implemented (both require Rank 2).
      const unavailableNote =
        quest.id === 'DQ_LEISURE_1' && player.careerRank < 2
          ? 'Chưa làm được ở bản thử này'
          : null;

      const todoRewardNote = quest.affinity
        ? `TODO: ${quest.affinity.text} (chưa làm hệ thống Affinity)`
        : null;

      return {
        quest,
        current: Math.min(current, target),
        target,
        completed,
        claimed,
        canClaim: completed && !claimed,
        unavailableNote,
        todoRewardNote,
      };
    });
}

/* ---------- Opening Route Quest & Career Rank Evaluation ---------- */

export interface OpeningRouteQuestProgressItem {
  item: OpeningRouteQuestItem;
  current: number;
  target: number;
  done: boolean;
}

export interface CareerEvaluationSummary {
  currentRankEntry: CareerRankEntry;
  nextRankEntry: CareerRankEntry | null;
  branch: BranchId | null;
  skillSum: number;
  lowestSkill: number;
  openingRouteQuest: OpeningRouteQuestProgressItem[];
  openingRouteQuestDone: boolean;
  missingForNextRank: string[];
}

export function getBranchSkillMetrics(
  branch: BranchId | null,
  skills: Record<string, number>,
  skillsConfig: CoreSkillsAdrConfig = SKILLS_CONFIG,
): { skillSum: number; lowestSkill: number; skillIds: string[] } {
  const effectiveBranch: BranchId = branch ?? 'solo';
  const branchSkills = skillsConfig.skills.filter(
    (s) => s.adrWeight[effectiveBranch] > 0,
  );
  if (branchSkills.length === 0) {
    return { skillSum: 0, lowestSkill: 0, skillIds: [] };
  }

  let sum = 0;
  let lowest = Number.POSITIVE_INFINITY;
  const skillIds: string[] = [];

  for (const skill of branchSkills) {
    const val = skills[skill.id] ?? skill.initial;
    sum += val;
    if (val < lowest) {
      lowest = val;
    }
    skillIds.push(skill.id);
  }

  return {
    skillSum: roundToStep(sum, 0.1),
    lowestSkill: roundToStep(Number.isFinite(lowest) ? lowest : 0, 0.1),
    skillIds,
  };
}

export function getOpeningRouteQuestProgress(
  careerProgress: CareerProgress,
  config: CareerRankConfig = CAREER_RANK_CONFIG,
): OpeningRouteQuestProgressItem[] {
  return config.openingRouteQuest.map((item) => {
    let rawCount = 0;
    if (item.id === 'RQ_TRAIN_10') {
      rawCount = careerProgress.rqTrainCount;
    } else if (item.id === 'RQ_JOB_3') {
      rawCount = careerProgress.rqJobCount;
    } else if (item.id === 'RQ_POST_3') {
      rawCount = careerProgress.rqPostPracticeCount;
    }
    return {
      item,
      current: Math.min(rawCount, item.count),
      target: item.count,
      done: rawCount >= item.count,
    };
  });
}

function getMissingRequirementsForRankEntry(
  rankEntry: CareerRankEntry,
  player: Pick<
    PlayerRecord,
    'branch' | 'prologueDone' | 'skills' | 'portfolioDone' | 'careerProgress' | 'pnp'
  >,
  config: CareerRankConfig,
  skillsConfig: CoreSkillsAdrConfig,
): string[] {
  const missing: string[] = [];

  if (rankEntry.rank >= 2 && (!player.prologueDone || !player.branch)) {
    missing.push('Hoàn thành Prologue và chọn nhánh (Solo hoặc Actor)');
  }

  const { skillSum, lowestSkill } = getBranchSkillMetrics(
    player.branch,
    player.skills,
    skillsConfig,
  );

  if (rankEntry.skillSumMin !== null && skillSum < rankEntry.skillSumMin) {
    missing.push(
      `Tổng 6 kỹ năng nhánh tối thiểu ${rankEntry.skillSumMin} (hiện tại ${skillSum.toFixed(1)})`,
    );
  }

  if (rankEntry.skillLowestMin !== null && lowestSkill < rankEntry.skillLowestMin) {
    missing.push(
      `Kỹ năng thấp nhất trong 6 kỹ năng tối thiểu ${rankEntry.skillLowestMin} (hiện tại ${lowestSkill.toFixed(1)})`,
    );
  }

  const routeItems = getOpeningRouteQuestProgress(player.careerProgress, config);
  const routeQuestDone = routeItems.every((r) => r.done);

  const milestone = rankEntry.milestone;
  if (milestone.prologueDone && !player.prologueDone) {
    missing.push('Hoàn thành Prologue');
  }

  if (milestone.allOf) {
    for (const token of milestone.allOf) {
      if (token === 'portfolio_first' && !player.portfolioDone) {
        missing.push('Hoàn thành Portfolio đầu tay (chưa làm tính năng Portfolio)');
      } else if (token === 'route_quest_opening' && !routeQuestDone) {
        const remaining = routeItems
          .filter((r) => !r.done)
          .map((r) => `${r.item.name} (${r.current}/${r.target})`)
          .join(', ');
        missing.push(`Xong Route Quest mở đầu: còn ${remaining}`);
      }
    }
  }

  if (milestone.anyOf) {
    let anySatisfied = false;
    for (const branchCond of milestone.anyOf) {
      if ('signedAgency' in branchCond) {
        // Agency system not implemented yet -> always false
        continue;
      }
      if ('gigsDone' in branchCond && 'pnp' in branchCond) {
        if (
          player.careerProgress.gigsDone >= branchCond.gigsDone &&
          player.pnp >= branchCond.pnp
        ) {
          anySatisfied = true;
          break;
        }
      }
    }
    if (!anySatisfied) {
      missing.push(
        `Ký Agency (chưa mở) HOẶC hoàn thành 3 gig (${player.careerProgress.gigsDone}/3) và đạt 30 PNP (${player.pnp}/30)`,
      );
    }
  }

  if (milestone.debutStepDone !== undefined) {
    missing.push('Hoàn thành Bước 4 dự án Debut (chưa mở)');
  }
  if (milestone.mvp !== undefined || milestone.releasedProjects !== undefined) {
    missing.push('Phát hành dự án đạt yêu cầu (chưa mở)');
  }
  if (rankEntry.reputation !== null) {
    missing.push('Đạt ngưỡng danh tiếng theo bảng Career Rank (chưa đủ dữ kiện)');
  }

  return missing;
}

/**
 * Automatically evaluates sequential Career Rank promotions strictly from config_career_rank.json.
 * Never demotes; zero AP/Cash cost; no daily lock.
 */
export function computeAutoCareerRank(
  player: Pick<
    PlayerRecord,
    'careerRank' | 'branch' | 'prologueDone' | 'skills' | 'portfolioDone' | 'careerProgress' | 'pnp'
  >,
  config: CareerRankConfig = CAREER_RANK_CONFIG,
  skillsConfig: CoreSkillsAdrConfig = SKILLS_CONFIG,
): number {
  let rank = Math.max(1, player.careerRank);
  const sortedRanks = [...config.ranks].sort((a, b) => a.rank - b.rank);

  for (const entry of sortedRanks) {
    if (entry.rank <= rank) continue;
    if (entry.rank !== rank + 1) break;
    const missing = getMissingRequirementsForRankEntry(
      entry,
      player,
      config,
      skillsConfig,
    );
    if (missing.length === 0) {
      rank = entry.rank;
    } else {
      break;
    }
  }

  return rank;
}

/**
 * Pure presentation-ready summary for the Career tab (keeps all rules outside UI components).
 */
export function evaluateCareerSummary(
  player: Pick<
    PlayerPublicState,
    'careerRank' | 'branch' | 'prologueDone' | 'skills' | 'portfolioDone' | 'careerProgress' | 'pnp'
  >,
  config: CareerRankConfig = CAREER_RANK_CONFIG,
  skillsConfig: CoreSkillsAdrConfig = SKILLS_CONFIG,
): CareerEvaluationSummary {
  const currentRankEntry =
    config.ranks.find((r) => r.rank === player.careerRank) ?? config.ranks[0];
  const nextRankEntry =
    config.ranks.find((r) => r.rank === player.careerRank + 1) ?? null;

  const { skillSum, lowestSkill } = getBranchSkillMetrics(
    player.branch,
    player.skills,
    skillsConfig,
  );
  const openingRouteQuest = getOpeningRouteQuestProgress(
    player.careerProgress,
    config,
  );
  const openingRouteQuestDone = openingRouteQuest.every((r) => r.done);
  const missingForNextRank = nextRankEntry
    ? getMissingRequirementsForRankEntry(nextRankEntry, player, config, skillsConfig)
    : [];

  return {
    currentRankEntry,
    nextRankEntry,
    branch: player.branch,
    skillSum,
    lowestSkill,
    openingRouteQuest,
    openingRouteQuestDone,
    missingForNextRank,
  };
}
