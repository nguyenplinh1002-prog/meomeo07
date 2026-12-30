import type { BranchId, ExecutionRank } from './configTypes';

export interface DailyCounts {
  activities: Record<string, number>;
  skills: Record<string, number>;
  /** PNP earned today from repeatable jobs/gigs (capped at repeatPnpPerDay = 25). */
  repeatPnpEarned: number;
  /** Randomly rolled oneOf daily quest ID for the current Vietnam day, persisted in DB. */
  dailyQuestChoiceId: string | null;
  /** Quest IDs already claimed on the current Vietnam day (each claimable once/day). */
  dailyQuestsClaimed: string[];
  /** Total AP reward claimed from daily quests today (capped at maxApPerDay = 6). */
  dailyQuestApClaimed: number;
  /** Training sessions completed today (for DQ_TRAIN_2). */
  dailyTrainingCount: number;
  /** Training sessions with Rank >= A today (for DQ_RANK_A). */
  dailyRankAHits: number;
  /** Jobs or gigs completed today (for DQ_ECON_1). */
  dailyEconCount: number;
  /** Eligible leisure quest activities completed today (Gym / Lighthouse for DQ_LEISURE_1). */
  dailyLeisureQuestCount: number;
  /** Eligible social quest activities completed today (Status Post for DQ_SOCIAL_1). */
  dailySocialQuestCount: number;
}

export interface CareerProgress {
  /** Total professional training sessions (TRAIN_*) for RQ_TRAIN_10. */
  rqTrainCount: number;
  /** Total basic part-time shifts (strictly JOB_SAO_MAI / JOB_NOODLE, NOT gigs) for RQ_JOB_3. */
  rqJobCount: number;
  /** Total "Vừa tập khuya / Hậu trường" (POST_PRACTICE) posts for RQ_POST_3. */
  rqPostPracticeCount: number;
  /** Total completed gigs (kind === "gig") for Rank 3 milestone. */
  gigsDone: number;
}

export type HiddenPersonalityKey =
  | 'disciplined'
  | 'introverted'
  | 'ambitious'
  | 'warm'
  | 'perfectionist'
  | 'bold'
  | 'pragmatic';

export type HiddenPersonalitiesMap = Record<HiddenPersonalityKey, number>;

export interface VisiblePersonalityBadge {
  name: string;
  color: 'xanh' | 'vang' | 'do';
}

/**
 * Internal server/DB player state.
 * NEVER send raw `personalities` numbers to the browser or result_snapshot.
 */
export interface PlayerRecord {
  id: string;
  branch: BranchId | null;
  ap: number;
  apUpdatedAtMs: number;
  cash: number;
  stress: number;
  careerRank: number;
  prologueDone: boolean;
  chapterDone: number;
  pnp: number;
  followers: number;
  /** Decimal Popularity (e.g. +0.2 to +0.8 per status post, stored as Postgres numeric). */
  popularity: number;
  portfolioDone: boolean;
  careerProgress: CareerProgress;
  skills: Record<string, number>;
  adr: number;
  dailyDate: string;
  dailyCounts: DailyCounts;
  personalities: HiddenPersonalitiesMap;
}

/**
 * Safe public player state returned to the browser and stored in result_snapshot.
 * Strictly omits numeric hidden personalities.
 */
export interface PlayerPublicState {
  id: string;
  branch: BranchId | null;
  ap: number;
  maxAp: number;
  apUpdatedAt: string;
  cash: number;
  stress: number;
  careerRank: number;
  prologueDone: boolean;
  chapterDone: number;
  pnp: number;
  followers: number;
  popularity: number;
  portfolioDone: boolean;
  careerProgress: CareerProgress;
  skills: Record<string, number>;
  adr: number;
  dailyDate: string;
  dailyCounts: DailyCounts;
  visiblePersonalities: VisiblePersonalityBadge[];
}

/**
 * Exact allowed request shape sent by browser to POST /api/action (docs/RULES.md).
 */
export interface ActionRequestPayload {
  activityId: string;
  skillId?: string | null;
  choiceId?: string | null;
  scorePercent?: number | null;
  idempotencyKey?: string | null;
}

export interface ActionOutcomeDetail {
  activityId: string;
  message: string;
  apDelta: number;
  cashDelta: number;
  stressDelta: number;
  pnpDelta?: number;
  followersDelta?: number;
  popularityDelta?: number;
  skillId?: string;
  skillGain?: number;
  rank?: ExecutionRank;
  repeatFactorR?: number;
  sessionInDay?: number;
  promotedToRank?: number;
  questId?: string;
  replayed?: boolean;
}

export interface ActionSuccessResponse {
  ok: true;
  serverTime: string;
  player: PlayerPublicState;
  outcome: ActionOutcomeDetail;
}

export interface ActionErrorResponse {
  ok: false;
  reason: string;
  serverTime?: string;
}

export type ActionResponse = ActionSuccessResponse | ActionErrorResponse;
