export type ConfigFileName =
  | 'config_balance_factors.json'
  | 'config_career_rank.json'
  | 'config_core_skills_adr.json'
  | 'config_daily_quests.json'
  | 'config_economy_gigs.json'
  | 'config_interactive_cores.json'
  | 'config_leisure_chess_4.json'
  | 'config_leisure_cooking_10.json'
  | 'config_leisure_fishing_12.json'
  | 'config_leisure_flowers_6.json'
  | 'config_leisure_venues_npc.json'
  | 'config_levels.json'
  | 'config_shop_outfits.json'
  | 'config_status_posts.json'
  | 'config_training_venues.json'
  | 'config_unlock_rules.json';

export type ConfigStatus = 'tam';
export type BranchId = 'solo' | 'actor';
export type BranchScope = BranchId | 'both';
export type ExecutionRank = 'C' | 'B' | 'A' | 'S';
export type FishRarity = 'common' | 'uncommon' | 'rare' | 'epic';
export type CoreFamily = 'TIMING' | 'SEQUENCE' | 'MATCHER' | 'CRISIS' | 'DRAFTING';

export interface ConfigMeta {
  source: string;
  tabs: string[];
  note: string;
}

export interface UnlockAnyOfBranch {
  patronMilestone?: number;
  pnp?: number;
  professionalRespect?: number;
  signedAgency?: boolean;
  gigsDone?: number;
}

/**
 * Shared unlock rule structure across config files.
 * - textOnly: true means the condition has no structured rule yet and MUST be treated as locked.
 * - postMvp: true means the entry belongs to post-MVP content and MUST be hidden in game.
 */
export interface UnlockCondition {
  prologueDone?: boolean;
  chapterDone?: number;
  careerRank?: number;
  adr?: number;
  level?: number;
  skills?: Record<string, number>;
  location?: string;
  npcMet?: boolean;
  fishCaught?: string;
  movedHome?: boolean;
  moveCostCash?: number;
  portfolioFirst?: boolean;
  mainSkillMin?: number;
  otherSkillsMin?: number;
  reputation?: number;
  pnpMilestones?: number[];
  sRanksInSkill?: number;
  storyPart?: string;
  academySessions?: number;
  personalityPoint?: number;
  debutStarted?: boolean;
  anyOf?: UnlockAnyOfBranch[];
  see?: string;
  postMvp?: boolean;
  textOnly?: boolean;
  text?: string | null;
  extraText?: string | null;
}

export interface PostMvpFlagged {
  postMvp?: boolean;
  unlock?: Pick<UnlockCondition, 'postMvp'> | null;
}

export interface NumberRange {
  min: number;
  max: number;
}

/* ---------- 1. config_balance_factors.json ---------- */

export interface BalanceResources {
  apInitial: number;
  apMax: number;
  apRegenPerRealDay: number;
  apDailyQuestMax: number;
  apMaxPerRealDay: number;
  cashInitial: number;
  stressInitial: number;
  /** Signed delta: negative reduces stress */
  stressDailyDecay: number;
  stressReductionCap: number;
  apRegenMinutesPerPoint: number;
  stressMin: number;
  stressMax: number;
}

export interface StressLevelRule {
  min: number;
  max: number;
  label: string;
  C: number;
  locksGroups: string[];
  locksText: string;
}

export interface StressLockGroups {
  training_intensive: string[];
  training: string;
  economy: string;
  career: string;
}

export interface RepeatFactorRule {
  fromSession: number;
  toSession: number | null;
  R: number;
}

export interface ExecutionFactorRule {
  rank: ExecutionRank;
  minP: number;
  E: number;
  /** Signed delta: negative reduces stress */
  stressBonus: number;
  eventRate: number;
}

export interface QuickPracticeRule {
  rank: ExecutionRank;
  unlockAfterSRanks: number;
  /** Signed delta */
  stressBonus: number;
}

export interface DiminishingTestCase {
  skill: number;
  D: number;
}

export interface DiminishingDRule {
  formula: string;
  constant: number;
  tests: DiminishingTestCase[];
}

export interface SkillGainTestCase {
  skill: number;
  venue: string;
  stress: number;
  session: number;
  rank: ExecutionRank;
  rawGain: number;
}

export interface SkillGainRule {
  formula: string;
  roundTo: number;
  test: SkillGainTestCase;
}

export interface StressGainRule {
  formula: string;
  note: string;
}

export interface DailyResetRule {
  time: string;
  timezone: string;
}

export interface DailyLimitEntry {
  id: string;
  name: string;
  limit: number | null;
  note: string;
  period: string | null;
  cashCap?: number;
  per?: string;
  maxPerNpc?: number;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface TimeUnitRule {
  name: string;
  realDays: number;
  rule: string;
}

export interface BalanceFactorsConfig {
  _meta: ConfigMeta;
  resources: BalanceResources;
  stressLevels: StressLevelRule[];
  stressLockGroups: StressLockGroups;
  repeatFactorR: RepeatFactorRule[];
  executionE: ExecutionFactorRule[];
  quickPractice: QuickPracticeRule;
  diminishingD: DiminishingDRule;
  skillGain: SkillGainRule;
  stressGain: StressGainRule;
  dailyReset: DailyResetRule;
  dailyLimits: DailyLimitEntry[];
  timeUnits: TimeUnitRule[];
}

/* ---------- 2. config_career_rank.json ---------- */

export interface CareerReputationRequirement {
  need: number;
  of: {
    Popularity: number;
    'Artistic Prestige': number;
    'Commercial Value': number;
  };
}

export interface CareerQualityRequirement {
  min: number;
  count: number;
}

export interface CareerMilestone {
  prologueDone?: boolean;
  allOf?: string[];
  anyOf?: Array<{ signedAgency: true } | { gigsDone: number; pnp: number }>;
  debutStepDone?: number;
  mvp?: {
    releasedProjectsIncludingDebut: number;
  };
  postMvp?: {
    releasedProjectsIncludingDebut: number;
    excludeSizeSmall?: boolean;
  };
  releasedProjects?: number;
  qualityAtLeast?: CareerQualityRequirement;
  periodicAwardNominations?: number;
  awards?: number;
  annualGrandAwards?: number;
  reputation?: number;
}

export interface CareerRankEntry {
  rank: number;
  name: string;
  skillSumMin: number | null;
  skillLowestMin: number | null;
  milestoneText: string;
  reputation: CareerReputationRequirement | null;
  opensText: string;
  milestone: CareerMilestone;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface OpeningRouteQuestItem {
  id: string;
  name: string;
  count: number;
  note: string;
  counts: string[];
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface DebutRequirement {
  careerRank: number;
  portfolioRequired: boolean;
  mainSkillMin: Record<BranchId, number>;
  otherBranchSkillsMin: Record<BranchId, number>;
  profAndCharismaMin: Record<BranchId, number>;
  stressBelowEachStep: number;
  timesPerCharacter: number;
}

export interface CareerRankConfig {
  _meta: ConfigMeta;
  rules: string;
  ranks: CareerRankEntry[];
  openingRouteQuest: OpeningRouteQuestItem[];
  debutRequirement: DebutRequirement;
}

/* ---------- 3. config_core_skills_adr.json ---------- */

export interface CoreSkillEntry {
  id: string;
  name: string;
  initial: number;
  adrWeight: Record<BranchId, number>;
  mainFor: BranchId | null;
  core: string;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface AdrFormulaConfig {
  formula: string;
  multiplier: number;
  roundTo: number;
}

export interface AdrTestCase {
  case: string;
  adr: number;
}

export interface CoreSkillsAdrConfig {
  _meta: ConfigMeta;
  skills: CoreSkillEntry[];
  adr: AdrFormulaConfig;
  prologueTalentBonus: number;
  tests: AdrTestCase[];
}

/* ---------- 4. config_daily_quests.json ---------- */

export interface DailyQuestRules {
  perDay: number;
  maxApPerDay: number;
  dailySet: {
    always: string[];
    oneOf: string[];
  };
  status?: ConfigStatus;
}

export interface DailyQuestGoal {
  type: string;
  count: number;
  activities?: string[];
  rank?: ExecutionRank;
}

export interface DailyQuestAffinityReward {
  value: number;
  text: string;
}

export interface DailyQuestEntry {
  id: string;
  name: string;
  goal: DailyQuestGoal;
  goalText: string;
  /** Positive AP received */
  apReward: number;
  /** Positive Cash received */
  cashReward: number;
  pnp: number;
  /** Signed delta: negative reduces stress */
  stress: number;
  appears: string;
  affinity?: DailyQuestAffinityReward;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface DailyQuestsConfig {
  _meta: ConfigMeta;
  rules: DailyQuestRules;
  quests: DailyQuestEntry[];
}

/* ---------- 5. config_economy_gigs.json ---------- */

export interface EconomyRules {
  text: string;
  repeatPnpPerDay: number;
  rankAffectsCash: boolean;
}

export interface CashSkillBonusRule {
  skill: string;
  multiplier: number;
  cap: number;
  rounding: 'floor' | 'round' | 'ceil';
}

export interface NpcAffinityGain {
  npc: string;
  value: number;
}

export interface EconomyJobOrGigEntry {
  id: string;
  name: string;
  kind: 'job' | 'gig';
  branch: BranchScope;
  /** Positive AP cost paid */
  ap: number;
  /** Positive Cash received */
  cashReward: number;
  cashSkillBonus: CashSkillBonusRule | null;
  /** Signed delta: positive increases stress */
  stress: number;
  pnp: number;
  skillGains: Record<string, number>;
  dailyLimit: number;
  lockStressAtLeast: number;
  unlock: UnlockCondition;
  affinity?: NpcAffinityGain[];
  followers?: NumberRange;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface EconomyGigsConfig {
  _meta: ConfigMeta;
  rules: EconomyRules;
  jobs: EconomyJobOrGigEntry[];
}

/* ---------- 6. config_interactive_cores.json ---------- */

export interface Core1BPrompt {
  line: string;
  targets: string[];
}

export interface Core3APrompt {
  situation: string;
  emotion: {
    options: string[];
    answer: string;
  };
  intensity: {
    options: string[];
    answer: string;
  };
}

export interface Core3BPrompt {
  brief: string;
  answer: {
    eyes: string;
    mouth: string;
    pose: string;
  };
}

export interface Core4APrompt {
  situation: string;
  options: {
    A: string;
    B: string;
    C: string;
  };
}

export interface Core4BPrompt {
  audienceTaste: string;
  question: string;
  options: {
    A: string;
    B: string;
    C: string;
  };
}

export interface Core4CPrompt {
  good: string[];
  bad: string[];
}

export interface Core5CardAxis {
  match: string;
  near: string;
  off: string;
}

export interface Core5Prompt {
  theme: string;
  hiddenTags: string[];
  melody: Core5CardAxis;
  instrument: Core5CardAxis;
  mood: Core5CardAxis;
}

export type InteractiveCorePrompt =
  | Core1BPrompt
  | Core3APrompt
  | Core3BPrompt
  | Core4APrompt
  | Core4BPrompt
  | Core4CPrompt
  | Core5Prompt;

export interface InteractiveCoreEntry {
  id: string;
  name: string;
  family: CoreFamily;
  skill: string;
  durationText: string;
  scoringText: string;
  params: Record<string, unknown>;
  prompts: InteractiveCorePrompt[];
  optionsMissing?: string;
  promptsPerSession?: number;
  noRepeatFromPreviousSession?: boolean;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface InteractiveCoresConfig {
  _meta: ConfigMeta;
  cores: InteractiveCoreEntry[];
}

/* ---------- 7. config_leisure_chess_4.json ---------- */

export interface ChessRules {
  /** Positive AP cost paid (0 = free) */
  ap: number;
  /** Cash cost (0 = free) */
  cash: number;
  location: string;
  firstWinPerDay: {
    /** Signed delta: negative reduces stress */
    stress: number;
    /** Positive Cash received */
    cashReward: number;
    rumor: number;
  };
  laterGamesReward: boolean;
}

export interface ChessGameEntry {
  id: string;
  name: string;
  opponent: string;
  rule: string;
  winLine: string;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LeisureChessConfig {
  _meta: ConfigMeta;
  rules: ChessRules;
  games: ChessGameEntry[];
}

/* ---------- 8. config_leisure_cooking_10.json ---------- */

export interface CookingRules {
  maxDishesPerDay: number;
  maxActiveBuffs: number;
  newBuffReplacesOld: boolean;
  text: string;
}

export interface CookingBuff {
  stressReductionPct: number;
  skills: string[] | 'all';
  sessions: number;
}

export interface CookingGift {
  npcs: string[] | 'all';
  affinity: number;
}

export interface CookingDishEntry {
  id: string;
  name: string;
  /** Positive AP cost paid */
  ap: number;
  /** Signed Cash delta: negative is cost paid */
  cashDelta: number;
  /** Signed Stress delta: negative reduces stress */
  stress: number;
  fish: string | null;
  ingredientsText: string;
  buff: CookingBuff | null;
  gift: CookingGift | null;
  effectText: string;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LeisureCookingConfig {
  _meta: ConfigMeta;
  rules: CookingRules;
  dishes: CookingDishEntry[];
}

/* ---------- 9. config_leisure_fishing_12.json ---------- */

export interface FishingRules {
  /** Positive AP cost paid */
  ap: number;
  location: string;
  sellMaxPerDay: number;
  sellCashMaxPerDay: number;
  storageSlots: number;
  pick: string;
  fallback: string;
}

export interface FishingTimeSlot {
  id: string;
  name: string;
  gameFrom: string;
  gameTo: string;
  vnTimeText: string | null;
}

export interface FishingBaitEntry {
  id: string;
  name: string;
  /** Positive Cash cost paid */
  cashCost: number;
  rates: Record<FishRarity, number>;
  default: boolean;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface FishGiftInfo {
  npc: string;
  affinity: number;
}

export interface FishSpeciesEntry {
  id: string;
  name: string;
  rarity: FishRarity;
  sellCash: number;
  slots: string[];
  useText: string;
  gift: FishGiftInfo | null;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LeisureFishingConfig {
  _meta: ConfigMeta;
  rules: FishingRules;
  timeSlots: FishingTimeSlot[];
  baits: FishingBaitEntry[];
  fish: FishSpeciesEntry[];
}

/* ---------- 10. config_leisure_flowers_6.json ---------- */

export interface FlowerRules {
  /** Positive AP cost paid */
  ap: number;
  shop: string;
  maxVasesPerDay: number;
  displayRealDays: number;
  stackable: boolean;
  /** Signed delta: negative reduces stress */
  restExtraStress: number;
  giftAffinityLiked: number;
  giftAffinityOther: number;
}

export interface FlowerEntry {
  id: string;
  name: string;
  /** Positive Cash cost paid */
  cashCost: number;
  tag: string;
  tagName: string;
  likedBy: string[];
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LeisureFlowersConfig {
  _meta: ConfigMeta;
  rules: FlowerRules;
  flowers: FlowerEntry[];
}

/* ---------- 11. config_leisure_venues_npc.json ---------- */

export interface LeisureVenueNpcActivity {
  id: string;
  name: string;
  /** Positive AP cost paid */
  ap: number;
  /** Signed Cash delta: negative is paid, positive is received */
  cashDelta: number;
  /** Signed Stress delta: negative reduces stress */
  stress: number;
  dailyLimit: number;
  unlock: UnlockCondition;
  ruleText: string;
  note: string | null;
  extraStressWithFlower?: number;
  countsTowardDishLimit?: boolean;
  affinity?: number;
  familiarity?: number;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LeisureVenuesNpcConfig {
  _meta: ConfigMeta;
  activities: LeisureVenueNpcActivity[];
}

/* ---------- 12. config_levels.json ---------- */

export interface LevelThresholdEntry {
  level: number;
  adr: number;
  unlocks: string | null;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface LevelsConfig {
  _meta: ConfigMeta;
  levels: LevelThresholdEntry[];
}

/* ---------- 13. config_shop_outfits.json ---------- */

export interface ShopOutfitsRules {
  addsSkill: boolean;
  conceptFit: {
    match: number;
    neutral: number;
    mismatch: number;
  };
}

export interface ShopItemEntry {
  id: string;
  name: string;
  kind: 'outfit' | 'service' | 'gift';
  /** Signed Cash delta: negative is cost paid */
  cashDelta: number;
  tagOrUse: string;
  note: string | null;
  affinity?: number;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface ShopOutfitsConfig {
  _meta: ConfigMeta;
  rules: ShopOutfitsRules;
  items: ShopItemEntry[];
}

/* ---------- 14. config_status_posts.json ---------- */

export interface StatusPostRules {
  /** Positive AP cost paid */
  ap: number;
  cash: number;
  rewardedPerDay: number;
  /** Signed Stress delta: negative reduces stress */
  stress: number;
  followersPerPopularity: number;
  negativeCommentText: string;
}

export interface StatusPostTopicEntry {
  id: string;
  name: string;
  followers: NumberRange;
  tone: string;
  sample: string;
  unlock?: UnlockCondition;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface StatusPostsConfig {
  _meta: ConfigMeta;
  rules: StatusPostRules;
  topics: StatusPostTopicEntry[];
}

/* ---------- 15. config_training_venues.json ---------- */

export interface TrainingVenueEntry {
  id: string;
  name: string;
  /** Positive AP cost paid */
  ap: number;
  /** Positive Cash cost paid */
  cashCost: number;
  baseGain: number;
  Q: number;
  /** Positive base stress gained before modifiers */
  baseStress: number;
  dailyLimit: number | null;
  dailyLimitText?: string;
  lockStressAtLeast: number;
  unlock: UnlockCondition;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface TrainingVenuesConfig {
  _meta: ConfigMeta;
  venues: TrainingVenueEntry[];
}

/* ---------- 16. config_unlock_rules.json ---------- */

export type LockStressRule = number | Record<string, number> | null;

export interface UnlockLocationEntry {
  id: string;
  name: string;
  unlock: UnlockCondition;
  lockStressAtLeast: LockStressRule;
  activitiesText: string | null;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface UnlockActivityEntry {
  id: string;
  name: string;
  unlock: UnlockCondition;
  lockStressAtLeast: LockStressRule;
  note: string | null;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface UnlockFeatureEntry {
  id: string;
  name: string;
  unlock: UnlockCondition;
  detail: string | null;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface UnlockTitleEntry {
  id: string;
  name: string;
  type: string;
  unlockText: string;
  unlock?: UnlockCondition;
  status?: ConfigStatus;
  postMvp?: boolean;
}

export interface UnlockRulesConfig {
  _meta: ConfigMeta;
  locations: UnlockLocationEntry[];
  activities: UnlockActivityEntry[];
  features: UnlockFeatureEntry[];
  titles: UnlockTitleEntry[];
}

/* ---------- Bundle, Validation & Diagnostics ---------- */

export interface GameConfigBundle {
  balanceFactors: BalanceFactorsConfig;
  careerRank: CareerRankConfig;
  coreSkillsAdr: CoreSkillsAdrConfig;
  dailyQuests: DailyQuestsConfig;
  economyGigs: EconomyGigsConfig;
  interactiveCores: InteractiveCoresConfig;
  leisureChess: LeisureChessConfig;
  leisureCooking: LeisureCookingConfig;
  leisureFishing: LeisureFishingConfig;
  leisureFlowers: LeisureFlowersConfig;
  leisureVenuesNpc: LeisureVenuesNpcConfig;
  levels: LevelsConfig;
  shopOutfits: ShopOutfitsConfig;
  statusPosts: StatusPostsConfig;
  trainingVenues: TrainingVenuesConfig;
  unlockRules: UnlockRulesConfig;
}

export interface ConfigValidationIssue {
  file: ConfigFileName;
  row: string;
  field: string;
  message: string;
}

export interface ProvisionalConfigEntry {
  file: ConfigFileName;
  path: string;
  id: string | null;
  name: string | null;
  status: 'tam';
}

export interface ConfigFileCountSummary {
  file: ConfigFileName;
  sections: Record<string, number>;
  hiddenPostMvpCount: number;
  provisionalCount: number;
}
