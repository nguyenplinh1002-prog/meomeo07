import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getConfigCountsSummary,
  getProvisionalConfigEntries,
  getVisibleTrainingVenues,
  getVisibleUnlockActivities,
  getVisibleUnlockLocations,
  initGameConfigs,
  RAW_GAME_CONFIGS,
} from '../../data/gameConfigs';
import {
  filterMvpVisible,
  getSignedApDelta,
  getSignedCashDelta,
  getSignedStressDelta,
  getStaticUnlockBlockReason,
  isPostMvpEntry,
  isStaticallyLocked,
  isUnlockLockedByTextOnly,
} from './configRules';
import {
  ConfigValidationError,
  validateGameConfigBundle,
} from './configValidator';

test('all 16 JSON config files pass startup validation without error', () => {
  const loggedLines: string[] = [];
  const bundle = initGameConfigs({
    logger: {
      info: (...args: unknown[]) => {
        loggedLines.push(args.map(String).join(' '));
      },
    },
    forceLog: true,
  });

  assert.equal(bundle.coreSkillsAdr.skills.length, 10);
  assert.equal(bundle.levels.levels.length, 100);
  assert.equal(bundle.careerRank.ranks.length, 8);
  assert.equal(bundle.dailyQuests.quests.length, 5);
  assert.equal(bundle.economyGigs.jobs.length, 6);
  assert.equal(bundle.interactiveCores.cores.length, 10);
  assert.equal(bundle.leisureChess.games.length, 4);
  assert.equal(bundle.leisureCooking.dishes.length, 10);
  assert.equal(bundle.leisureFishing.fish.length, 12);
  assert.equal(bundle.leisureFlowers.flowers.length, 6);
  assert.equal(bundle.leisureVenuesNpc.activities.length, 9);
  assert.equal(bundle.shopOutfits.items.length, 10);
  assert.equal(bundle.statusPosts.topics.length, 5);
  assert.equal(bundle.trainingVenues.venues.length, 6);
  assert.equal(bundle.unlockRules.locations.length, 17);
  assert.equal(bundle.unlockRules.activities.length, 16);
  assert.equal(bundle.unlockRules.features.length, 12);
  assert.equal(bundle.unlockRules.titles.length, 7);

  // Startup log prints summary + every status="tam" entry
  const provisional = getProvisionalConfigEntries();
  assert.equal(provisional.length, 17);
  assert.equal(loggedLines.length, 1 + provisional.length);
  assert.ok(loggedLines.some((l) => l.includes('config_training_venues.json') && l.includes('TRAIN_HOME_SILVER')));
  assert.ok(loggedLines.some((l) => l.includes('config_daily_quests.json') && l.includes('DQ_TRAIN_2')));
  assert.ok(loggedLines.some((l) => l.includes('config_shop_outfits.json') && l.includes('OUTFIT_CASUAL')));
  assert.ok(loggedLines.some((l) => l.includes('config_unlock_rules.json') && l.includes('ACT_SHOW_REGIONAL')));
});

test('postMvp entries are hidden from MVP game readers', () => {
  const visibleVenues = getVisibleTrainingVenues();
  assert.equal(visibleVenues.length, 5);
  assert.equal(visibleVenues.some((v) => v.id === 'TRAIN_CAMP'), false);

  const visibleLocations = getVisibleUnlockLocations();
  assert.equal(visibleLocations.length, 16);
  assert.equal(visibleLocations.some((l) => l.id === 'LOC_POST_MVP_CITIES'), false);

  const visibleActivities = getVisibleUnlockActivities();
  assert.equal(visibleActivities.length, 13);
  assert.equal(visibleActivities.some((a) => a.id === 'ACT_CASTING_MID'), false);
  assert.equal(visibleActivities.some((a) => a.id === 'ACT_CASTING_SOLARIS'), false);
  assert.equal(visibleActivities.some((a) => a.id === 'ACT_LOCAL_AD'), false);

  // Top-level postMvp: true is also filtered out
  const sample = [
    { id: 'A', postMvp: false },
    { id: 'B', postMvp: true },
    { id: 'C', unlock: { postMvp: true } },
    { id: 'D' },
  ];
  assert.deepEqual(
    filterMvpVisible(sample).map((x) => x.id),
    ['A', 'D'],
  );
  assert.equal(isPostMvpEntry(sample[1]), true);
  assert.equal(isPostMvpEntry(sample[2]), true);
});

test('unlock.textOnly=true is always treated as locked', () => {
  assert.equal(isUnlockLockedByTextOnly({ textOnly: true, text: 'Luật chưa viết' }), true);
  assert.equal(isStaticallyLocked({ textOnly: true, text: 'Luật chưa viết' }), true);
  assert.equal(
    getStaticUnlockBlockReason({ textOnly: true, text: 'Luật chưa viết' }),
    'text_only',
  );
  assert.equal(isUnlockLockedByTextOnly({ careerRank: 2 }), false);
  assert.equal(isStaticallyLocked({ careerRank: 2 }), false);
  assert.equal(getStaticUnlockBlockReason({ postMvp: true }), 'post_mvp');
});

test('signed resource delta helpers follow _meta.note conventions', () => {
  // ap and cashCost are paid (negative delta)
  assert.equal(getSignedApDelta({ ap: 10 }), -10);
  assert.equal(getSignedCashDelta({ cashCost: 120 }), -120);

  // apReward and cashReward are received (positive delta)
  assert.equal(getSignedApDelta({ apReward: 2 }), 2);
  assert.equal(getSignedCashDelta({ cashReward: 220 }), 220);

  // cashDelta and stress are signed (negative reduces, positive increases)
  assert.equal(getSignedCashDelta({ cashDelta: -20 }), -20);
  assert.equal(getSignedCashDelta({ cashDelta: 20 }), 20);
  assert.equal(getSignedStressDelta({ stress: -18 }), -18);
  assert.equal(getSignedStressDelta({ stress: 10 }), 10);
  assert.equal(getSignedStressDelta({ baseStress: 12 }), 12);
});

test('startup validator reports exact filename and row label on missing field, wrong type, and duplicate id', () => {
  const broken = structuredClone(RAW_GAME_CONFIGS);

  // 1. Missing required field in config_training_venues.json
  const venues = (broken.trainingVenues as { venues: Array<Record<string, unknown>> }).venues;
  delete venues[2].cashCost;

  // 2. Wrong type in config_economy_gigs.json
  const jobs = (broken.economyGigs as { jobs: Array<Record<string, unknown>> }).jobs;
  jobs[0].ap = '8';

  // 3. Duplicate ID in config_leisure_flowers_6.json
  const flowers = (broken.leisureFlowers as { flowers: Array<Record<string, unknown>> }).flowers;
  flowers[1].id = flowers[0].id;

  // 4. Invalid fish reference in config_leisure_cooking_10.json
  const dishes = (broken.leisureCooking as { dishes: Array<Record<string, unknown>> }).dishes;
  dishes[2].fish = 'FISH_KHONG_TON_TAI';

  assert.throws(
    () => validateGameConfigBundle(broken),
    (err: unknown) => {
      assert.ok(err instanceof ConfigValidationError);
      const msg = err.message;
      assert.ok(msg.includes('config_training_venues.json') && msg.includes('TRAIN_STUDIO') && msg.includes('cashCost'));
      assert.ok(msg.includes('config_economy_gigs.json') && msg.includes('JOB_SAO_MAI') && msg.includes('ap'));
      assert.ok(msg.includes('config_leisure_flowers_6.json') && msg.includes('FLW_HOA_GIAY') && msg.includes('Trùng id'));
      assert.ok(msg.includes('config_leisure_cooking_10.json') && msg.includes('COOK_COM_NAM') && msg.includes('FISH_KHONG_TON_TAI'));
      return true;
    },
  );
});

test('count summary covers all 16 config files', () => {
  const summary = getConfigCountsSummary();
  assert.equal(summary.length, 16);
});
