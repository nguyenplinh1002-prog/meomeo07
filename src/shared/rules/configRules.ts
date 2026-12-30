import type {
  ConfigFileCountSummary,
  ConfigFileName,
  GameConfigBundle,
  PostMvpFlagged,
  ProvisionalConfigEntry,
  UnlockCondition,
} from './configTypes';

/**
 * Signed resource rules:
 * - ap, cashCost: positive cost paid by player -> negative delta
 * - apReward, cashReward: positive reward received by player -> positive delta
 * - cashDelta, stress: signed (negative reduces, positive increases)
 */
export function getSignedApDelta(entry: { ap?: number; apReward?: number }): number {
  const paid = typeof entry.ap === 'number' ? entry.ap : 0;
  const received = typeof entry.apReward === 'number' ? entry.apReward : 0;
  return received - paid;
}

export function getSignedCashDelta(entry: {
  cashCost?: number;
  cashReward?: number;
  cashDelta?: number;
}): number {
  if (typeof entry.cashDelta === 'number') {
    return entry.cashDelta;
  }
  const paid = typeof entry.cashCost === 'number' ? entry.cashCost : 0;
  const received = typeof entry.cashReward === 'number' ? entry.cashReward : 0;
  return received - paid;
}

export function getSignedStressDelta(entry: {
  stress?: number;
  baseStress?: number;
}): number {
  if (typeof entry.stress === 'number') {
    return entry.stress;
  }
  if (typeof entry.baseStress === 'number') {
    return entry.baseStress;
  }
  return 0;
}

/**
 * Entries marked with postMvp: true (either directly or on unlock.postMvp)
 * must not be displayed in the MVP game.
 */
export function isPostMvpEntry(entry: PostMvpFlagged | null | undefined): boolean {
  if (!entry) {
    return false;
  }
  return entry.postMvp === true || entry.unlock?.postMvp === true;
}

export function filterMvpVisible<T extends PostMvpFlagged>(items: readonly T[]): T[] {
  return items.filter((item) => !isPostMvpEntry(item));
}

/**
 * unlock.textOnly === true means the condition has no structured rule yet
 * and MUST be treated as LOCKED.
 */
export function isUnlockLockedByTextOnly(
  unlock: UnlockCondition | null | undefined,
): boolean {
  return unlock?.textOnly === true;
}

export type StaticUnlockBlockReason = 'post_mvp' | 'text_only';

export function getStaticUnlockBlockReason(
  unlock: UnlockCondition | null | undefined,
): StaticUnlockBlockReason | null {
  if (!unlock) {
    return null;
  }
  if (unlock.postMvp === true) {
    return 'post_mvp';
  }
  if (unlock.textOnly === true) {
    return 'text_only';
  }
  return null;
}

export function isStaticallyLocked(
  unlock: UnlockCondition | null | undefined,
): boolean {
  return getStaticUnlockBlockReason(unlock) !== null;
}

const FILE_KEY_MAP: ReadonlyArray<{
  key: keyof GameConfigBundle;
  file: ConfigFileName;
}> = [
  { key: 'balanceFactors', file: 'config_balance_factors.json' },
  { key: 'careerRank', file: 'config_career_rank.json' },
  { key: 'coreSkillsAdr', file: 'config_core_skills_adr.json' },
  { key: 'dailyQuests', file: 'config_daily_quests.json' },
  { key: 'economyGigs', file: 'config_economy_gigs.json' },
  { key: 'interactiveCores', file: 'config_interactive_cores.json' },
  { key: 'leisureChess', file: 'config_leisure_chess_4.json' },
  { key: 'leisureCooking', file: 'config_leisure_cooking_10.json' },
  { key: 'leisureFishing', file: 'config_leisure_fishing_12.json' },
  { key: 'leisureFlowers', file: 'config_leisure_flowers_6.json' },
  { key: 'leisureVenuesNpc', file: 'config_leisure_venues_npc.json' },
  { key: 'levels', file: 'config_levels.json' },
  { key: 'shopOutfits', file: 'config_shop_outfits.json' },
  { key: 'statusPosts', file: 'config_status_posts.json' },
  { key: 'trainingVenues', file: 'config_training_venues.json' },
  { key: 'unlockRules', file: 'config_unlock_rules.json' },
];

function walkProvisional(
  file: ConfigFileName,
  value: unknown,
  path: string,
  out: ProvisionalConfigEntry[],
): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      walkProvisional(file, value[i], `${path}[${i}]`, out);
    }
    return;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (record.status === 'tam') {
      out.push({
        file,
        path: path || '(root)',
        id: typeof record.id === 'string' ? record.id : null,
        name: typeof record.name === 'string' ? record.name : null,
        status: 'tam',
      });
    }

    for (const [k, child] of Object.entries(record)) {
      if (k === '_meta') {
        continue;
      }
      const nextPath = path ? `${path}.${k}` : k;
      walkProvisional(file, child, nextPath, out);
    }
  }
}

export function collectProvisionalEntries(
  bundle: GameConfigBundle,
): ProvisionalConfigEntry[] {
  const results: ProvisionalConfigEntry[] = [];
  for (const { key, file } of FILE_KEY_MAP) {
    walkProvisional(file, bundle[key], '', results);
  }
  return results;
}

export function formatProvisionalLogLines(
  entries: readonly ProvisionalConfigEntry[],
): string[] {
  return entries.map((entry) => {
    const labelParts: string[] = [];
    if (entry.id) {
      labelParts.push(`id=${entry.id}`);
    }
    if (entry.name) {
      labelParts.push(`name="${entry.name}"`);
    }
    const suffix = labelParts.length > 0 ? ` (${labelParts.join(', ')})` : '';
    return `[SPOTLIGHT][status=tam] ${entry.file} -> ${entry.path}${suffix}`;
  });
}

export function summarizeConfigCounts(
  bundle: GameConfigBundle,
): ConfigFileCountSummary[] {
  const provisionalByFile = new Map<ConfigFileName, number>();
  for (const entry of collectProvisionalEntries(bundle)) {
    provisionalByFile.set(entry.file, (provisionalByFile.get(entry.file) ?? 0) + 1);
  }

  const countHidden = (items: readonly PostMvpFlagged[]): number =>
    items.filter((item) => isPostMvpEntry(item)).length;

  return [
    {
      file: 'config_balance_factors.json',
      sections: {
        stressLevels: bundle.balanceFactors.stressLevels.length,
        repeatFactorR: bundle.balanceFactors.repeatFactorR.length,
        executionE: bundle.balanceFactors.executionE.length,
        diminishingTests: bundle.balanceFactors.diminishingD.tests.length,
        dailyLimits: bundle.balanceFactors.dailyLimits.length,
        timeUnits: bundle.balanceFactors.timeUnits.length,
      },
      hiddenPostMvpCount: countHidden(bundle.balanceFactors.dailyLimits),
      provisionalCount: provisionalByFile.get('config_balance_factors.json') ?? 0,
    },
    {
      file: 'config_career_rank.json',
      sections: {
        ranks: bundle.careerRank.ranks.length,
        openingRouteQuest: bundle.careerRank.openingRouteQuest.length,
      },
      hiddenPostMvpCount:
        countHidden(bundle.careerRank.ranks) +
        countHidden(bundle.careerRank.openingRouteQuest),
      provisionalCount: provisionalByFile.get('config_career_rank.json') ?? 0,
    },
    {
      file: 'config_core_skills_adr.json',
      sections: {
        skills: bundle.coreSkillsAdr.skills.length,
        tests: bundle.coreSkillsAdr.tests.length,
      },
      hiddenPostMvpCount: countHidden(bundle.coreSkillsAdr.skills),
      provisionalCount: provisionalByFile.get('config_core_skills_adr.json') ?? 0,
    },
    {
      file: 'config_daily_quests.json',
      sections: {
        quests: bundle.dailyQuests.quests.length,
      },
      hiddenPostMvpCount: countHidden(bundle.dailyQuests.quests),
      provisionalCount: provisionalByFile.get('config_daily_quests.json') ?? 0,
    },
    {
      file: 'config_economy_gigs.json',
      sections: {
        jobs: bundle.economyGigs.jobs.length,
      },
      hiddenPostMvpCount: countHidden(bundle.economyGigs.jobs),
      provisionalCount: provisionalByFile.get('config_economy_gigs.json') ?? 0,
    },
    {
      file: 'config_interactive_cores.json',
      sections: {
        cores: bundle.interactiveCores.cores.length,
        promptsTotal: bundle.interactiveCores.cores.reduce(
          (sum, core) => sum + core.prompts.length,
          0,
        ),
      },
      hiddenPostMvpCount: countHidden(bundle.interactiveCores.cores),
      provisionalCount: provisionalByFile.get('config_interactive_cores.json') ?? 0,
    },
    {
      file: 'config_leisure_chess_4.json',
      sections: {
        games: bundle.leisureChess.games.length,
      },
      hiddenPostMvpCount: countHidden(bundle.leisureChess.games),
      provisionalCount: provisionalByFile.get('config_leisure_chess_4.json') ?? 0,
    },
    {
      file: 'config_leisure_cooking_10.json',
      sections: {
        dishes: bundle.leisureCooking.dishes.length,
      },
      hiddenPostMvpCount: countHidden(bundle.leisureCooking.dishes),
      provisionalCount: provisionalByFile.get('config_leisure_cooking_10.json') ?? 0,
    },
    {
      file: 'config_leisure_fishing_12.json',
      sections: {
        timeSlots: bundle.leisureFishing.timeSlots.length,
        baits: bundle.leisureFishing.baits.length,
        fish: bundle.leisureFishing.fish.length,
      },
      hiddenPostMvpCount:
        countHidden(bundle.leisureFishing.baits) +
        countHidden(bundle.leisureFishing.fish),
      provisionalCount: provisionalByFile.get('config_leisure_fishing_12.json') ?? 0,
    },
    {
      file: 'config_leisure_flowers_6.json',
      sections: {
        flowers: bundle.leisureFlowers.flowers.length,
      },
      hiddenPostMvpCount: countHidden(bundle.leisureFlowers.flowers),
      provisionalCount: provisionalByFile.get('config_leisure_flowers_6.json') ?? 0,
    },
    {
      file: 'config_leisure_venues_npc.json',
      sections: {
        activities: bundle.leisureVenuesNpc.activities.length,
      },
      hiddenPostMvpCount: countHidden(bundle.leisureVenuesNpc.activities),
      provisionalCount: provisionalByFile.get('config_leisure_venues_npc.json') ?? 0,
    },
    {
      file: 'config_levels.json',
      sections: {
        levels: bundle.levels.levels.length,
      },
      hiddenPostMvpCount: countHidden(bundle.levels.levels),
      provisionalCount: provisionalByFile.get('config_levels.json') ?? 0,
    },
    {
      file: 'config_shop_outfits.json',
      sections: {
        items: bundle.shopOutfits.items.length,
      },
      hiddenPostMvpCount: countHidden(bundle.shopOutfits.items),
      provisionalCount: provisionalByFile.get('config_shop_outfits.json') ?? 0,
    },
    {
      file: 'config_status_posts.json',
      sections: {
        topics: bundle.statusPosts.topics.length,
      },
      hiddenPostMvpCount: countHidden(bundle.statusPosts.topics),
      provisionalCount: provisionalByFile.get('config_status_posts.json') ?? 0,
    },
    {
      file: 'config_training_venues.json',
      sections: {
        venues: bundle.trainingVenues.venues.length,
      },
      hiddenPostMvpCount: countHidden(bundle.trainingVenues.venues),
      provisionalCount: provisionalByFile.get('config_training_venues.json') ?? 0,
    },
    {
      file: 'config_unlock_rules.json',
      sections: {
        locations: bundle.unlockRules.locations.length,
        activities: bundle.unlockRules.activities.length,
        features: bundle.unlockRules.features.length,
        titles: bundle.unlockRules.titles.length,
      },
      hiddenPostMvpCount:
        countHidden(bundle.unlockRules.locations) +
        countHidden(bundle.unlockRules.activities) +
        countHidden(bundle.unlockRules.features) +
        countHidden(bundle.unlockRules.titles),
      provisionalCount: provisionalByFile.get('config_unlock_rules.json') ?? 0,
    },
  ];
}
