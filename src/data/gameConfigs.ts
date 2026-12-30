import balanceFactorsRaw from './config_balance_factors.json';
import careerRankRaw from './config_career_rank.json';
import coreSkillsAdrRaw from './config_core_skills_adr.json';
import dailyQuestsRaw from './config_daily_quests.json';
import economyGigsRaw from './config_economy_gigs.json';
import interactiveCoresRaw from './config_interactive_cores.json';
import leisureChessRaw from './config_leisure_chess_4.json';
import leisureCookingRaw from './config_leisure_cooking_10.json';
import leisureFishingRaw from './config_leisure_fishing_12.json';
import leisureFlowersRaw from './config_leisure_flowers_6.json';
import leisureVenuesNpcRaw from './config_leisure_venues_npc.json';
import levelsRaw from './config_levels.json';
import shopOutfitsRaw from './config_shop_outfits.json';
import statusPostsRaw from './config_status_posts.json';
import trainingVenuesRaw from './config_training_venues.json';
import unlockRulesRaw from './config_unlock_rules.json';

import {
  collectProvisionalEntries,
  filterMvpVisible,
  formatProvisionalLogLines,
  summarizeConfigCounts,
} from '../shared/rules/configRules';
import type {
  BalanceFactorsConfig,
  CareerRankConfig,
  ChessGameEntry,
  ConfigFileCountSummary,
  CookingDishEntry,
  CoreSkillEntry,
  CoreSkillsAdrConfig,
  DailyQuestEntry,
  DailyQuestsConfig,
  EconomyGigsConfig,
  EconomyJobOrGigEntry,
  FishSpeciesEntry,
  FishingBaitEntry,
  FlowerEntry,
  GameConfigBundle,
  InteractiveCoreEntry,
  InteractiveCoresConfig,
  LeisureChessConfig,
  LeisureCookingConfig,
  LeisureFishingConfig,
  LeisureFlowersConfig,
  LeisureVenueNpcActivity,
  LeisureVenuesNpcConfig,
  LevelThresholdEntry,
  LevelsConfig,
  ProvisionalConfigEntry,
  ShopItemEntry,
  ShopOutfitsConfig,
  StatusPostTopicEntry,
  StatusPostsConfig,
  TrainingVenueEntry,
  TrainingVenuesConfig,
  UnlockActivityEntry,
  UnlockFeatureEntry,
  UnlockLocationEntry,
  UnlockRulesConfig,
  UnlockTitleEntry,
} from '../shared/rules/configTypes';
import {
  validateGameConfigBundle,
  type RawGameConfigBundle,
} from '../shared/rules/configValidator';

export const RAW_GAME_CONFIGS: RawGameConfigBundle = {
  balanceFactors: balanceFactorsRaw,
  careerRank: careerRankRaw,
  coreSkillsAdr: coreSkillsAdrRaw,
  dailyQuests: dailyQuestsRaw,
  economyGigs: economyGigsRaw,
  interactiveCores: interactiveCoresRaw,
  leisureChess: leisureChessRaw,
  leisureCooking: leisureCookingRaw,
  leisureFishing: leisureFishingRaw,
  leisureFlowers: leisureFlowersRaw,
  leisureVenuesNpc: leisureVenuesNpcRaw,
  levels: levelsRaw,
  shopOutfits: shopOutfitsRaw,
  statusPosts: statusPostsRaw,
  trainingVenues: trainingVenuesRaw,
  unlockRules: unlockRulesRaw,
};

let cachedBundle: GameConfigBundle | null = null;
let hasLoggedProvisional = false;

export interface InitGameConfigsOptions {
  logger?: Pick<Console, 'info'>;
  forceLog?: boolean;
}

/**
 * Validates all 16 JSON config files on startup and logs every entry marked status="tam".
 * Throws ConfigValidationError with filename and row label on missing fields, wrong types, or duplicate IDs.
 */
export function initGameConfigs(
  options: InitGameConfigsOptions = {},
): GameConfigBundle {
  const bundle = cachedBundle ?? validateGameConfigBundle(RAW_GAME_CONFIGS);
  cachedBundle = bundle;

  const logger = options.logger ?? console;
  if (!hasLoggedProvisional || options.forceLog) {
    const provisional = collectProvisionalEntries(bundle);
    const lines = formatProvisionalLogLines(provisional);
    logger.info(
      `[SPOTLIGHT] Đã nạp 16 file cấu hình. Danh sách mục chưa chốt (status="tam"): ${provisional.length} mục.`,
    );
    for (const line of lines) {
      logger.info(line);
    }
    hasLoggedProvisional = true;
  }

  return bundle;
}

export function getGameConfigs(): GameConfigBundle {
  if (!cachedBundle) {
    cachedBundle = validateGameConfigBundle(RAW_GAME_CONFIGS);
  }
  return cachedBundle;
}

export function getProvisionalConfigEntries(): ProvisionalConfigEntry[] {
  return collectProvisionalEntries(getGameConfigs());
}

export function getConfigCountsSummary(): ConfigFileCountSummary[] {
  return summarizeConfigCounts(getGameConfigs());
}

/* ---------- Raw file accessors ---------- */

export function getBalanceFactorsConfig(): BalanceFactorsConfig {
  return getGameConfigs().balanceFactors;
}

export function getCareerRankConfig(): CareerRankConfig {
  return getGameConfigs().careerRank;
}

export function getCoreSkillsAdrConfig(): CoreSkillsAdrConfig {
  return getGameConfigs().coreSkillsAdr;
}

export function getDailyQuestsConfig(): DailyQuestsConfig {
  return getGameConfigs().dailyQuests;
}

export function getEconomyGigsConfig(): EconomyGigsConfig {
  return getGameConfigs().economyGigs;
}

export function getInteractiveCoresConfig(): InteractiveCoresConfig {
  return getGameConfigs().interactiveCores;
}

export function getLeisureChessConfig(): LeisureChessConfig {
  return getGameConfigs().leisureChess;
}

export function getLeisureCookingConfig(): LeisureCookingConfig {
  return getGameConfigs().leisureCooking;
}

export function getLeisureFishingConfig(): LeisureFishingConfig {
  return getGameConfigs().leisureFishing;
}

export function getLeisureFlowersConfig(): LeisureFlowersConfig {
  return getGameConfigs().leisureFlowers;
}

export function getLeisureVenuesNpcConfig(): LeisureVenuesNpcConfig {
  return getGameConfigs().leisureVenuesNpc;
}

export function getLevelsConfig(): LevelsConfig {
  return getGameConfigs().levels;
}

export function getShopOutfitsConfig(): ShopOutfitsConfig {
  return getGameConfigs().shopOutfits;
}

export function getStatusPostsConfig(): StatusPostsConfig {
  return getGameConfigs().statusPosts;
}

export function getTrainingVenuesConfig(): TrainingVenuesConfig {
  return getGameConfigs().trainingVenues;
}

export function getUnlockRulesConfig(): UnlockRulesConfig {
  return getGameConfigs().unlockRules;
}

/* ---------- Game-facing readers (postMvp: true hidden by default) ---------- */

export function getVisibleSkills(): CoreSkillEntry[] {
  return filterMvpVisible(getCoreSkillsAdrConfig().skills);
}

export function getVisibleDailyQuests(): DailyQuestEntry[] {
  return filterMvpVisible(getDailyQuestsConfig().quests);
}

export function getVisibleEconomyJobs(): EconomyJobOrGigEntry[] {
  return filterMvpVisible(getEconomyGigsConfig().jobs);
}

export function getVisibleInteractiveCores(): InteractiveCoreEntry[] {
  return filterMvpVisible(getInteractiveCoresConfig().cores);
}

export function getVisibleChessGames(): ChessGameEntry[] {
  return filterMvpVisible(getLeisureChessConfig().games);
}

export function getVisibleCookingDishes(): CookingDishEntry[] {
  return filterMvpVisible(getLeisureCookingConfig().dishes);
}

export function getVisibleFishingBaits(): FishingBaitEntry[] {
  return filterMvpVisible(getLeisureFishingConfig().baits);
}

export function getVisibleFishSpecies(): FishSpeciesEntry[] {
  return filterMvpVisible(getLeisureFishingConfig().fish);
}

export function getVisibleFlowers(): FlowerEntry[] {
  return filterMvpVisible(getLeisureFlowersConfig().flowers);
}

export function getVisibleLeisureActivities(): LeisureVenueNpcActivity[] {
  return filterMvpVisible(getLeisureVenuesNpcConfig().activities);
}

export function getVisibleLevels(): LevelThresholdEntry[] {
  return filterMvpVisible(getLevelsConfig().levels);
}

export function getVisibleShopItems(): ShopItemEntry[] {
  return filterMvpVisible(getShopOutfitsConfig().items);
}

export function getVisibleStatusPostTopics(): StatusPostTopicEntry[] {
  return filterMvpVisible(getStatusPostsConfig().topics);
}

export function getVisibleTrainingVenues(): TrainingVenueEntry[] {
  return filterMvpVisible(getTrainingVenuesConfig().venues);
}

export function getVisibleUnlockLocations(): UnlockLocationEntry[] {
  return filterMvpVisible(getUnlockRulesConfig().locations);
}

export function getVisibleUnlockActivities(): UnlockActivityEntry[] {
  return filterMvpVisible(getUnlockRulesConfig().activities);
}

export function getVisibleUnlockFeatures(): UnlockFeatureEntry[] {
  return filterMvpVisible(getUnlockRulesConfig().features);
}

export function getVisibleUnlockTitles(): UnlockTitleEntry[] {
  return filterMvpVisible(getUnlockRulesConfig().titles);
}

/* ---------- Lookup helpers ---------- */

export function findSkillById(id: string): CoreSkillEntry | undefined {
  return getVisibleSkills().find((item) => item.id === id);
}

export function findTrainingVenueById(id: string): TrainingVenueEntry | undefined {
  return getVisibleTrainingVenues().find((item) => item.id === id);
}

export function findEconomyJobById(id: string): EconomyJobOrGigEntry | undefined {
  return getVisibleEconomyJobs().find((item) => item.id === id);
}

export function findFishById(id: string): FishSpeciesEntry | undefined {
  return getVisibleFishSpecies().find((item) => item.id === id);
}

export function findDishById(id: string): CookingDishEntry | undefined {
  return getVisibleCookingDishes().find((item) => item.id === id);
}
