import type { BranchId, ExecutionRank } from './configTypes';

export interface DailyCounts {
  activities: Record<string, number>;
  skills: Record<string, number>;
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
  skillId?: string;
  skillGain?: number;
  rank?: ExecutionRank;
  repeatFactorR?: number;
  sessionInDay?: number;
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
