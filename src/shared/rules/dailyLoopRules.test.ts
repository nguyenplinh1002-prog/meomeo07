import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  executeActionWithStore,
  type LockedPlayerTx,
  type TransactionalActionStore,
} from '../../../server/actionService.ts';
import {
  createInitialPlayerRecord,
  evaluateGameAction,
  PROLOGUE_ACTIVITY_ID,
  SYNC_ACTIVITY_ID,
  toPublicPlayerState,
} from './actionRules.ts';
import type { ActionSuccessResponse, PlayerRecord } from './actionTypes.ts';
import {
  CHAPTER_1_ACTIVITY_ID,
  CHAPTER_2_ACTIVITY_ID,
  DAILY_QUEST_CLAIM_ACTIVITY_ID,
  evaluateCareerSummary,
  evaluateDailyQuestStatuses,
  STATUS_POST_ACTIVITY_ID,
  TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID,
  TEST_QUALIFY_RANK_2_ACTIVITY_ID,
} from './dailyLoopRules.ts';
import { createEmptyDailyCounts } from './timeRules.ts';

const MINUTE_MS = 60_000;
const DAY_1_NOON_VN_MS = Date.parse('2026-06-15T05:00:00.000Z'); // 12:00 VN (2026-06-15)
const DAY_2_EARLY_VN_MS = Date.parse('2026-06-15T17:05:00.000Z'); // 00:05 VN (2026-06-16)

function clonePlayer(player: PlayerRecord): PlayerRecord {
  return {
    ...player,
    skills: { ...player.skills },
    careerProgress: { ...player.careerProgress },
    dailyCounts: {
      ...player.dailyCounts,
      activities: { ...player.dailyCounts.activities },
      skills: { ...player.dailyCounts.skills },
      dailyQuestsClaimed: [...player.dailyCounts.dailyQuestsClaimed],
    },
    personalities: { ...player.personalities },
  };
}

function createSoloPlayer(overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  const base = createInitialPlayerRecord('solo-player-1', DAY_1_NOON_VN_MS);
  return {
    ...base,
    branch: 'solo',
    prologueDone: true,
    chapterDone: 1,
    ap: 150,
    cash: 1000,
    ...overrides,
  };
}

interface MockFinanceLedgerRow {
  activityId: string;
  cashDelta: number;
  balanceBefore: number;
  balanceAfter: number;
}

function createStore(seed: PlayerRecord) {
  const players = new Map<string, PlayerRecord>([[seed.id, clonePlayer(seed)]]);
  const activityLogs: Array<{ id: number; idempotencyKey: string; snapshot: ActionSuccessResponse }> = [];
  const financeLedger: MockFinanceLedgerRow[] = [];
  let nextLogId = 1;

  const store: TransactionalActionStore = {
    async withLockedPlayer<T>(
      userId: string,
      initialRecord: PlayerRecord,
      fn: (tx: LockedPlayerTx) => Promise<T>,
    ): Promise<T> {
      if (!players.has(userId)) {
        players.set(userId, clonePlayer(initialRecord));
      }
      const working = clonePlayer(players.get(userId)!);
      let staged: PlayerRecord | null = null;
      const stagedLogs: typeof activityLogs = [];
      const stagedLedger: MockFinanceLedgerRow[] = [];

      const tx: LockedPlayerTx = {
        player: working,
        async findActivityLogSnapshot(idempotencyKey: string) {
          const hit = activityLogs.find((r) => r.idempotencyKey === idempotencyKey);
          return hit ? structuredClone(hit.snapshot) : null;
        },
        async updatePlayer(nextPlayer: PlayerRecord) {
          staged = clonePlayer(nextPlayer);
        },
        async insertActivityLog(params) {
          const id = nextLogId++;
          stagedLogs.push({
            id,
            idempotencyKey: params.idempotencyKey,
            snapshot: structuredClone(params.resultSnapshot),
          });
          return id;
        },
        async insertFinanceLedger(params) {
          stagedLedger.push({
            activityId: params.activityId,
            cashDelta: params.cashDelta,
            balanceBefore: params.balanceBefore,
            balanceAfter: params.balanceAfter,
          });
        },
      };

      const result = await fn(tx);
      if (staged) players.set(userId, staged);
      activityLogs.push(...stagedLogs);
      financeLedger.push(...stagedLedger);
      return result;
    },
  };

  return { store, players, activityLogs, financeLedger };
}

describe('SPOTLIGHT daily loop: limits, 00:00 VN reset, Stress lock & FinanceLedger', () => {
  it('Từ chối khi vượt trần lượt trong ngày (JOB_SAO_MAI 3/ngày, LEISURE_REST 1/ngày, STATUS_POST 2/ngày) và mở lại sau 00:00 VN', () => {
    let player = createSoloPlayer({ stress: 40 });

    // JOB_SAO_MAI: dailyLimit = 3
    for (let i = 1; i <= 3; i += 1) {
      const res = evaluateGameAction(
        player,
        { activityId: 'JOB_SAO_MAI', idempotencyKey: `saomai-${i}` },
        DAY_1_NOON_VN_MS + i * MINUTE_MS,
      );
      assert.equal(res.ok, true);
      if (!res.ok) return;
      player = res.nextPlayer;
    }
    const job4th = evaluateGameAction(
      player,
      { activityId: 'JOB_SAO_MAI', idempotencyKey: 'saomai-4' },
      DAY_1_NOON_VN_MS + 4 * MINUTE_MS,
    );
    assert.equal(job4th.ok, false);
    if (!job4th.ok) assert.equal(job4th.status, 403);

    // LEISURE_REST: dailyLimit = 1
    const rest1 = evaluateGameAction(
      player,
      { activityId: 'LEISURE_REST', idempotencyKey: 'rest-1' },
      DAY_1_NOON_VN_MS + 5 * MINUTE_MS,
    );
    assert.equal(rest1.ok, true);
    if (!rest1.ok) return;
    player = rest1.nextPlayer;

    const rest2 = evaluateGameAction(
      player,
      { activityId: 'LEISURE_REST', idempotencyKey: 'rest-2' },
      DAY_1_NOON_VN_MS + 6 * MINUTE_MS,
    );
    assert.equal(rest2.ok, false);
    if (!rest2.ok) assert.equal(rest2.status, 403);

    // LEISURE_STATUS_POST: dailyLimit = 2
    for (let i = 1; i <= 2; i += 1) {
      const post = evaluateGameAction(
        player,
        {
          activityId: STATUS_POST_ACTIVITY_ID,
          choiceId: 'POST_PRACTICE',
          idempotencyKey: `post-${i}`,
        },
        DAY_1_NOON_VN_MS + (6 + i) * MINUTE_MS,
        { rng: () => 0.5 },
      );
      assert.equal(post.ok, true);
      if (!post.ok) return;
      player = post.nextPlayer;
    }
    const post3 = evaluateGameAction(
      player,
      {
        activityId: STATUS_POST_ACTIVITY_ID,
        choiceId: 'POST_PRACTICE',
        idempotencyKey: 'post-3',
      },
      DAY_1_NOON_VN_MS + 9 * MINUTE_MS,
    );
    assert.equal(post3.ok, false);
    if (!post3.ok) assert.equal(post3.status, 403);

    // Sau 00:00 giờ Việt Nam (ngày mới): mọi trần ngày reset => làm lại được
    const nextDayJob = evaluateGameAction(
      player,
      { activityId: 'JOB_SAO_MAI', idempotencyKey: 'saomai-day2-1' },
      DAY_2_EARLY_VN_MS,
    );
    assert.equal(nextDayJob.ok, true);
    if (!nextDayJob.ok) return;
    assert.equal(nextDayJob.nextPlayer.dailyDate, '2026-06-16');
    assert.equal(nextDayJob.nextPlayer.dailyCounts.activities.JOB_SAO_MAI, 1);

    const nextDayRest = evaluateGameAction(
      nextDayJob.nextPlayer,
      { activityId: 'LEISURE_REST', idempotencyKey: 'rest-day2-1' },
      DAY_2_EARLY_VN_MS + MINUTE_MS,
    );
    assert.equal(nextDayRest.ok, true);
  });

  it('Stress >= 90 khóa làm thêm và gig, nhưng Nghỉ ngơi và Tưới cây vẫn mở', () => {
    const highStressRank2 = createSoloPlayer({
      careerRank: 2,
      stress: 90,
      skills: {
        ...createInitialPlayerRecord('solo-player-1', DAY_1_NOON_VN_MS).skills,
        skill_vocal: 20,
      },
    });

    const jobBlocked = evaluateGameAction(
      highStressRank2,
      { activityId: 'JOB_SAO_MAI', idempotencyKey: 'job-s90' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(jobBlocked.ok, false);
    if (!jobBlocked.ok) {
      assert.equal(jobBlocked.status, 403);
      assert.match(jobBlocked.reason, /90/);
    }

    const gigBlocked = evaluateGameAction(
      highStressRank2,
      { activityId: 'GIG_LOUNGE', idempotencyKey: 'gig-s90' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(gigBlocked.ok, false);
    if (!gigBlocked.ok) {
      assert.equal(gigBlocked.status, 403);
      assert.match(gigBlocked.reason, /90/);
    }

    const restOk = evaluateGameAction(
      highStressRank2,
      { activityId: 'LEISURE_REST', idempotencyKey: 'rest-s90' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(restOk.ok, true);
    if (restOk.ok) {
      assert.equal(restOk.nextPlayer.stress, 72);
    }

    const waterOk = evaluateGameAction(
      highStressRank2,
      { activityId: 'LEISURE_WATER_PLANTS', idempotencyKey: 'water-s90' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(waterOk.ok, true);
    if (waterOk.ok) {
      assert.equal(waterOk.nextPlayer.stress, 88);
    }
  });

  it('Ghi FinanceLedger cho việc làm thêm, gig, và hồi Stress mất Cash (Gym / Ăn mì), đồng thời khóa gig sai nhánh', async () => {
    const seed = createSoloPlayer({
      careerRank: 2,
      cash: 500,
      stress: 30,
      skills: {
        ...createInitialPlayerRecord('solo-player-1', DAY_1_NOON_VN_MS).skills,
        skill_vocal: 20, // GIG_LOUNGE bonus = floor(20 * 1.5) = 30 => 220 + 30 = 250 Cash
      },
    });
    const { store, players, financeLedger } = createStore(seed);

    // Gig sai nhánh (GIG_EXTRA của Actor) bị từ chối
    const wrongBranch = await executeActionWithStore(
      store,
      seed.id,
      { activityId: 'GIG_EXTRA', idempotencyKey: 'wrong-branch-gig' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(wrongBranch.status, 403);
    assert.equal(financeLedger.length, 0);

    // GIG_LOUNGE (Solo): +250 Cash, +5 PNP, Vocal +0.6, Stage +0.6
    const gigRes = await executeActionWithStore(
      store,
      seed.id,
      { activityId: 'GIG_LOUNGE', idempotencyKey: 'solo-gig-1' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
    );
    assert.equal(gigRes.status, 200);
    assert.equal(players.get(seed.id)?.cash, 750);
    assert.equal(players.get(seed.id)?.pnp, 5);
    assert.equal(financeLedger.length, 1);
    assert.equal(financeLedger[0].cashDelta, 250);
    assert.equal(financeLedger[0].balanceBefore, 500);
    assert.equal(financeLedger[0].balanceAfter, 750);

    // LEISURE_GYM: -20 Cash, -4 Stress
    const gymRes = await executeActionWithStore(
      store,
      seed.id,
      { activityId: 'LEISURE_GYM', idempotencyKey: 'gym-1' },
      DAY_1_NOON_VN_MS + 2 * MINUTE_MS,
    );
    assert.equal(gymRes.status, 200);
    assert.equal(players.get(seed.id)?.cash, 730);
    assert.equal(financeLedger.length, 2);
    assert.equal(financeLedger[1].cashDelta, -20);

    // LEISURE_EATOUT: -30 Cash, -8 Stress
    const eatRes = await executeActionWithStore(
      store,
      seed.id,
      { activityId: 'LEISURE_EATOUT', idempotencyKey: 'eat-1' },
      DAY_1_NOON_VN_MS + 3 * MINUTE_MS,
    );
    assert.equal(eatRes.status, 200);
    assert.equal(players.get(seed.id)?.cash, 700);
    assert.equal(financeLedger.length, 3);
    assert.equal(financeLedger[2].cashDelta, -30);
  });

  it('PNP từ việc lặp bị chặn ở trần 25/ngày và reset sau 00:00 VN', () => {
    const rank2Solo = createSoloPlayer({
      careerRank: 2,
      pnp: 10,
      skills: {
        ...createInitialPlayerRecord('solo-player-1', DAY_1_NOON_VN_MS).skills,
        skill_vocal: 20,
        skill_stage: 15,
      },
      dailyCounts: {
        ...createEmptyDailyCounts(),
        repeatPnpEarned: 22, // chỉ còn lại 3 PNP cho hôm nay
      },
    });

    // GIG_LOUNGE vốn thưởng 5 PNP, nhưng bị kẹp ở trần 25 => chỉ cộng +3 PNP
    const res = evaluateGameAction(
      rank2Solo,
      { activityId: 'GIG_LOUNGE', idempotencyKey: 'pnp-cap-1' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.outcome.pnpDelta, 3);
    assert.equal(res.nextPlayer.pnp, 13);
    assert.equal(res.nextPlayer.dailyCounts.repeatPnpEarned, 25);

    // GIG_INDIE_COVER cùng ngày: đã chạm trần 25 => cộng 0 PNP
    const res2 = evaluateGameAction(
      res.nextPlayer,
      { activityId: 'GIG_INDIE_COVER', idempotencyKey: 'pnp-cap-2' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
    );
    assert.equal(res2.ok, true);
    if (!res2.ok) return;
    assert.equal(res2.outcome.pnpDelta, undefined);
    assert.equal(res2.nextPlayer.pnp, 13);
  });
});

describe('SPOTLIGHT user refinements 1, 2, 3, 5, 6 & Daily Quests', () => {
  it('Bổ sung 1: RQ_JOB_3 chỉ đếm JOB_SAO_MAI và JOB_NOODLE (KHÔNG đếm gig); gig chỉ đếm gigsDone; DQ_ECON_1 đếm cả hai', () => {
    let player = createSoloPlayer({
      careerRank: 2,
      skills: {
        ...createInitialPlayerRecord('solo-player-1', DAY_1_NOON_VN_MS).skills,
        skill_vocal: 20,
        skill_stage: 15,
      },
    });

    // Chạy 1 gig (GIG_LOUNGE)
    const gig = evaluateGameAction(
      player,
      { activityId: 'GIG_LOUNGE', idempotencyKey: 'ref1-gig' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(gig.ok, true);
    if (!gig.ok) return;
    player = gig.nextPlayer;

    assert.equal(player.careerProgress.rqJobCount, 0, 'Gig không được cộng vào RQ_JOB_3');
    assert.equal(player.careerProgress.gigsDone, 1, 'Gig phải cộng vào gigsDone');
    assert.equal(player.dailyCounts.dailyEconCount, 1, 'DQ_ECON_1 phải đếm gig');

    // Chạy 1 ca JOB_SAO_MAI và 1 ca JOB_NOODLE
    const saoMai = evaluateGameAction(
      player,
      { activityId: 'JOB_SAO_MAI', idempotencyKey: 'ref1-saomai' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
    );
    assert.equal(saoMai.ok, true);
    if (!saoMai.ok) return;

    const noodle = evaluateGameAction(
      saoMai.nextPlayer,
      { activityId: 'JOB_NOODLE', idempotencyKey: 'ref1-noodle' },
      DAY_1_NOON_VN_MS + 2 * MINUTE_MS,
    );
    assert.equal(noodle.ok, true);
    if (!noodle.ok) return;

    assert.equal(noodle.nextPlayer.careerProgress.rqJobCount, 2, 'JOB_SAO_MAI và JOB_NOODLE phải cộng vào RQ_JOB_3');
    assert.equal(noodle.nextPlayer.careerProgress.gigsDone, 1, 'Việc làm thêm không cộng vào gigsDone');
    assert.equal(noodle.nextPlayer.dailyCounts.dailyEconCount, 3, 'DQ_ECON_1 đếm tổng cả việc làm thêm lẫn gig');
  });

  it('Bổ sung 2: TRAIN_MENTOR vẫn khóa ngay cả khi pnp >= 80, careerRank >= 3, adr >= 350 (vì thiếu patronMilestone / professionalRespect)', () => {
    const highPnpPlayer = createSoloPlayer({
      careerRank: 4,
      adr: 400,
      pnp: 120,
      cash: 5000,
    });

    const mentorAttempt = evaluateGameAction(
      highPnpPlayer,
      {
        activityId: 'TRAIN_MENTOR',
        skillId: 'skill_vocal',
        scorePercent: 80,
        idempotencyKey: 'ref2-mentor-locked',
      },
      DAY_1_NOON_VN_MS,
    );

    assert.equal(mentorAttempt.ok, false);
    if (!mentorAttempt.ok) {
      assert.equal(mentorAttempt.status, 403);
    }
  });

  it('Bổ sung 3: Bài đăng cộng Popularity số thập phân (0.2 đến 0.8) và giữ khóa POST_RARE_FISH', () => {
    let player = createSoloPlayer({ stress: 20, followers: 0, popularity: 0 });

    // POST_PRACTICE: followers 3..7. Với rng = 0.5 => 3 + floor(0.5 * 5) = 5 followers => +0.5 Popularity
    const post1 = evaluateGameAction(
      player,
      {
        activityId: STATUS_POST_ACTIVITY_ID,
        choiceId: 'POST_PRACTICE',
        idempotencyKey: 'ref3-post-1',
      },
      DAY_1_NOON_VN_MS,
      { rng: () => 0.5 },
    );
    assert.equal(post1.ok, true);
    if (!post1.ok) return;
    assert.equal(post1.outcome.followersDelta, 5);
    assert.equal(post1.outcome.popularityDelta, 0.5);
    assert.equal(post1.nextPlayer.popularity, 0.5);
    assert.equal(post1.nextPlayer.careerProgress.rqPostPracticeCount, 1);

    // POST_FLOWER: followers 2..5. Với rng = 0.0 => 2 followers => +0.2 Popularity => tổng 0.7
    const post2 = evaluateGameAction(
      post1.nextPlayer,
      {
        activityId: STATUS_POST_ACTIVITY_ID,
        choiceId: 'POST_FLOWER',
        idempotencyKey: 'ref3-post-2',
      },
      DAY_1_NOON_VN_MS + MINUTE_MS,
      { rng: () => 0.0 },
    );
    assert.equal(post2.ok, true);
    if (!post2.ok) return;
    assert.equal(post2.outcome.followersDelta, 2);
    assert.equal(post2.outcome.popularityDelta, 0.2);
    assert.equal(post2.nextPlayer.popularity, 0.7);
    assert.equal(post2.nextPlayer.careerProgress.rqPostPracticeCount, 1, 'POST_FLOWER không cộng vào RQ_POST_3');

    // POST_RARE_FISH vẫn bị khóa vì chưa có hệ thống câu cá
    const rarePost = evaluateGameAction(
      createSoloPlayer(),
      {
        activityId: STATUS_POST_ACTIVITY_ID,
        choiceId: 'POST_RARE_FISH',
        idempotencyKey: 'ref3-rare-locked',
      },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(rarePost.ok, false);
    if (!rarePost.ok) assert.equal(rarePost.status, 403);
  });

  it('Bổ sung 5 & Nhiệm vụ ngày: giữ cố định roll 50/50 trong ngày, chặn nhận 2 lần, giới hạn 6 AP/ngày & AP <= 180, ghi chú DQ_LEISURE_1 ở Rank 1', () => {
    const startPlayer = createSoloPlayer({ careerRank: 1, ap: 179 });

    // SYNC lần 1 trong ngày với rng = 0.8 => chọn DQ_RANK_A
    const sync1 = evaluateGameAction(
      startPlayer,
      { activityId: SYNC_ACTIVITY_ID },
      DAY_1_NOON_VN_MS,
      { rng: () => 0.8 },
    );
    assert.equal(sync1.ok, true);
    if (!sync1.ok) return;
    assert.equal(sync1.nextPlayer.dailyCounts.dailyQuestChoiceId, 'DQ_RANK_A');

    // SYNC lần 2 cùng ngày VN dù rng = 0.1 cũng KHÔNG được đổi nhiệm vụ
    const sync2 = evaluateGameAction(
      sync1.nextPlayer,
      { activityId: SYNC_ACTIVITY_ID },
      DAY_1_NOON_VN_MS + 30 * MINUTE_MS,
      { rng: () => 0.1 },
    );
    assert.equal(sync2.ok, true);
    if (!sync2.ok) return;
    assert.equal(sync2.nextPlayer.dailyCounts.dailyQuestChoiceId, 'DQ_RANK_A');

    // Rank 1: DQ_LEISURE_1 phải hiện "Chưa làm được ở bản thử này"
    const statusesRank1 = evaluateDailyQuestStatuses(toPublicPlayerState(sync2.nextPlayer));
    const leisureRank1 = statusesRank1.find((s) => s.quest.id === 'DQ_LEISURE_1');
    assert.equal(leisureRank1?.unavailableNote, 'Chưa làm được ở bản thử này');

    // Hoàn thành DQ_ECON_1 bằng 1 ca JOB_SAO_MAI, nhưng đặt AP = 179 để kiểm tra trần AP 180
    const jobDone = evaluateGameAction(
      sync2.nextPlayer,
      { activityId: 'JOB_SAO_MAI', idempotencyKey: 'dq-job-1' },
      DAY_1_NOON_VN_MS + 31 * MINUTE_MS,
    );
    assert.equal(jobDone.ok, true);
    if (!jobDone.ok) return;

    const claimTime = DAY_1_NOON_VN_MS + 32 * MINUTE_MS;
    const nearCapPlayer: PlayerRecord = {
      ...jobDone.nextPlayer,
      ap: 179,
      apUpdatedAtMs: claimTime - 5 * MINUTE_MS,
    };
    const claim1 = evaluateGameAction(
      nearCapPlayer,
      {
        activityId: DAILY_QUEST_CLAIM_ACTIVITY_ID,
        choiceId: 'DQ_ECON_1',
        idempotencyKey: 'dq-claim-1',
      },
      claimTime,
    );
    assert.equal(claim1.ok, true);
    if (!claim1.ok) return;
    // DQ_ECON_1 thưởng 2 AP, nhưng AP đang 179 => chỉ tăng lên 180 (+1 AP) và kéo apUpdatedAtMs về giờ server
    assert.equal(claim1.nextPlayer.ap, 180);
    assert.equal(claim1.apDelta, 1);
    assert.equal(claim1.nextPlayer.apUpdatedAtMs, claimTime);
    assert.equal(claim1.cashDelta, 30);
    assert.equal(claim1.outcome.pnpDelta, 2);

    // Nhận lại DQ_ECON_1 lần 2 trong cùng ngày với key khác => 409
    const claimTwice = evaluateGameAction(
      claim1.nextPlayer,
      {
        activityId: DAILY_QUEST_CLAIM_ACTIVITY_ID,
        choiceId: 'DQ_ECON_1',
        idempotencyKey: 'dq-claim-2-dup',
      },
      claimTime + MINUTE_MS,
    );
    assert.equal(claimTwice.ok, false);
    if (!claimTwice.ok) assert.equal(claimTwice.status, 409);

    // Kiểm tra tổng trần 6 AP/ngày từ nhiệm vụ ngày
    const capPlayer: PlayerRecord = {
      ...createSoloPlayer({ careerRank: 2, ap: 50 }),
      dailyCounts: {
        ...createEmptyDailyCounts(),
        dailyQuestChoiceId: 'DQ_TRAIN_2',
        dailyQuestApClaimed: 5, // đã nhận 5/6 AP hôm nay
        dailyTrainingCount: 2,
      },
    };
    const cappedClaim = evaluateGameAction(
      capPlayer,
      {
        activityId: DAILY_QUEST_CLAIM_ACTIVITY_ID,
        choiceId: 'DQ_TRAIN_2', // vốn thưởng 2 AP, nhưng chỉ còn 1 AP trong trần 6/ngày
        idempotencyKey: 'dq-cap-6-ap',
      },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(cappedClaim.ok, true);
    if (!cappedClaim.ok) return;
    assert.equal(cappedClaim.apDelta, 1);
    assert.equal(cappedClaim.nextPlayer.ap, 51);
    assert.equal(cappedClaim.nextPlayer.dailyCounts.dailyQuestApClaimed, 6);

    // Rank 2: DQ_LEISURE_1 hết dòng "Chưa làm được ở bản thử này" và làm được qua LEISURE_LIGHTHOUSE
    const rank2Statuses = evaluateDailyQuestStatuses(toPublicPlayerState(capPlayer));
    assert.equal(
      rank2Statuses.find((s) => s.quest.id === 'DQ_LEISURE_1')?.unavailableNote,
      null,
    );
    const lighthouse = evaluateGameAction(
      capPlayer,
      { activityId: 'LEISURE_LIGHTHOUSE', idempotencyKey: 'dq-lighthouse' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
    );
    assert.equal(lighthouse.ok, true);
    if (!lighthouse.ok) return;
    assert.equal(lighthouse.nextPlayer.dailyCounts.dailyLeisureQuestCount, 1);
  });

  it('Bổ sung 6 & TEST_MODE: từ chối khi TEST_MODE tắt, từ chối TEST_QUALIFY_RANK_2 khi chưa xong Prologue, và kiểm tra Portfolio / Rank 2 đúng luật', () => {
    const prePrologue = createInitialPlayerRecord('new-player', DAY_1_NOON_VN_MS);

    // TEST_MODE tắt (mặc định): cả 2 nút đều bị từ chối (403)
    const portfolioOff = evaluateGameAction(
      prePrologue,
      { activityId: TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID, idempotencyKey: 'tm-off-1' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(portfolioOff.ok, false);
    if (!portfolioOff.ok) assert.equal(portfolioOff.status, 403);

    const qualifyOff = evaluateGameAction(
      prePrologue,
      { activityId: TEST_QUALIFY_RANK_2_ACTIVITY_ID, idempotencyKey: 'tm-off-2' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(qualifyOff.ok, false);
    if (!qualifyOff.ok) assert.equal(qualifyOff.status, 403);

    // Bổ sung 6: TEST_MODE=true nhưng CHƯA xong Prologue => TEST_QUALIFY_RANK_2 bị từ chối (400)
    const qualifyBeforePrologue = evaluateGameAction(
      prePrologue,
      { activityId: TEST_QUALIFY_RANK_2_ACTIVITY_ID, idempotencyKey: 'tm-pre-pro' },
      DAY_1_NOON_VN_MS,
      { testModeEnabled: true },
    );
    assert.equal(qualifyBeforePrologue.ok, false);
    if (!qualifyBeforePrologue.ok) assert.equal(qualifyBeforePrologue.status, 400);

    // Xong Prologue (Solo + Vocal = 7)
    const proDone = evaluateGameAction(
      prePrologue,
      {
        activityId: PROLOGUE_ACTIVITY_ID,
        choiceId: 'solo',
        skillId: 'skill_vocal',
        idempotencyKey: 'tm-pro-done',
      },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(proDone.ok, true);
    if (!proDone.ok) return;

    // TEST_COMPLETE_PORTFOLIO: chỉ đánh dấu portfolioDone = true, KHÔNG cộng kỹ năng/AP/Cash, CHƯA lên Rank 2 vì thiếu kỹ năng & Route Quest
    const onlyPortfolio = evaluateGameAction(
      proDone.nextPlayer,
      { activityId: TEST_COMPLETE_PORTFOLIO_ACTIVITY_ID, idempotencyKey: 'tm-port-only' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
      { testModeEnabled: true },
    );
    assert.equal(onlyPortfolio.ok, true);
    if (!onlyPortfolio.ok) return;
    assert.equal(onlyPortfolio.nextPlayer.portfolioDone, true);
    assert.equal(onlyPortfolio.nextPlayer.careerRank, 1, 'Chưa đủ kỹ năng/Route Quest nên không được lên Rank 2');
    assert.equal(onlyPortfolio.nextPlayer.skills.skill_vocal, 7);
    assert.equal(onlyPortfolio.apDelta, 0);
    assert.equal(onlyPortfolio.cashDelta, 0);

    // TEST_QUALIFY_RANK_2 khi Vocal đã là 18 (phải giữ 18, nâng 5 kỹ năng còn lại lên 15) => tự lên Rank 2
    const withVocal18: PlayerRecord = {
      ...proDone.nextPlayer,
      skills: {
        ...proDone.nextPlayer.skills,
        skill_vocal: 18,
      },
    };
    const qualified = evaluateGameAction(
      withVocal18,
      { activityId: TEST_QUALIFY_RANK_2_ACTIVITY_ID, idempotencyKey: 'tm-qualify-r2' },
      DAY_1_NOON_VN_MS + 2 * MINUTE_MS,
      { testModeEnabled: true },
    );
    assert.equal(qualified.ok, true);
    if (!qualified.ok) return;
    assert.equal(qualified.nextPlayer.careerRank, 2);
    assert.equal(qualified.nextPlayer.chapterDone, 2);
    assert.equal(qualified.nextPlayer.portfolioDone, true);
    assert.equal(qualified.nextPlayer.skills.skill_vocal, 18, 'Kỹ năng đã > 15 phải giữ nguyên');
    assert.equal(qualified.nextPlayer.skills.skill_dance, 15);
    assert.equal(qualified.nextPlayer.skills.skill_stage, 15);
    assert.equal(qualified.nextPlayer.skills.skill_artistry, 15);
    assert.equal(qualified.nextPlayer.skills.skill_prof, 15);
    assert.equal(qualified.nextPlayer.skills.skill_charisma, 15);
    assert.equal(qualified.nextPlayer.skills.skill_acting, 5, 'Kỹ năng nhánh khác không bị sửa');
    assert.equal(qualified.nextPlayer.careerProgress.rqTrainCount, 10);
    assert.equal(qualified.nextPlayer.careerProgress.rqJobCount, 3);
    assert.equal(qualified.nextPlayer.careerProgress.rqPostPracticeCount, 3);
    assert.equal(qualified.outcome.promotedToRank, 2);

    // Career summary ở Rank 2 hiển thị điều kiện lên Rank 3
    const summary = evaluateCareerSummary(toPublicPlayerState(qualified.nextPlayer));
    assert.equal(summary.currentRankEntry.rank, 2);
    assert.equal(summary.nextRankEntry?.rank, 3);
    assert.equal(summary.skillSum, 93); // 18 + 15*5
    assert.equal(summary.openingRouteQuestDone, true);
  });

  it('Story tạm Chương 1 & Chương 2 mở khóa tuần tự việc làm thêm, Ăn mì và Xưởng Sóng', () => {
    const afterPrologue = createSoloPlayer({ chapterDone: 0 });

    // Chương 2 bị chặn nếu chưa xong Chương 1
    const ch2Early = evaluateGameAction(
      afterPrologue,
      { activityId: CHAPTER_2_ACTIVITY_ID, idempotencyKey: 'ch2-early' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(ch2Early.ok, false);
    if (!ch2Early.ok) assert.equal(ch2Early.status, 403);

    // Hoàn thành Chương 1 => mở khóa JOB_SAO_MAI và LEISURE_EATOUT
    const ch1 = evaluateGameAction(
      afterPrologue,
      { activityId: CHAPTER_1_ACTIVITY_ID, idempotencyKey: 'ch1-ok' },
      DAY_1_NOON_VN_MS,
    );
    assert.equal(ch1.ok, true);
    if (!ch1.ok) return;
    assert.equal(ch1.nextPlayer.chapterDone, 1);

    // Hoàn thành Chương 2 => mở khóa TRAIN_STUDIO
    const ch2 = evaluateGameAction(
      ch1.nextPlayer,
      { activityId: CHAPTER_2_ACTIVITY_ID, idempotencyKey: 'ch2-ok' },
      DAY_1_NOON_VN_MS + MINUTE_MS,
    );
    assert.equal(ch2.ok, true);
    if (!ch2.ok) return;
    assert.equal(ch2.nextPlayer.chapterDone, 2);
  });
});
