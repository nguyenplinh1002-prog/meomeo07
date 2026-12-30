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
  evaluateUnlockCondition,
  INITIAL_PERSONALITY_VALUE,
  PROLOGUE_ACTIVITY_ID,
  SYNC_ACTIVITY_ID,
  toPublicPlayerState,
} from './actionRules.ts';
import type { ActionSuccessResponse, PlayerRecord } from './actionTypes.ts';
import { applyLazyCatchUp, createEmptyDailyCounts, getVietnamDateKey } from './timeRules.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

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

interface MockActivityLogRow {
  id: number;
  playerId: string;
  idempotencyKey: string;
  activityId: string;
  apDelta: number;
  cashDelta: number;
  stressDelta: number;
  resultSnapshot: ActionSuccessResponse;
}

interface MockFinanceLedgerRow {
  id: number;
  playerId: string;
  activityLogId: number;
  activityId: string;
  cashDelta: number;
  balanceBefore: number;
  balanceAfter: number;
}

/**
 * In-memory transactional store simulating Postgres BEGIN ... COMMIT,
 * INSERT ... ON CONFLICT DO NOTHING, SELECT ... FOR UPDATE row locking,
 * UNIQUE (player_id, idempotency_key), and rollback on thrown error.
 */
function createInMemoryTransactionalStore(seedPlayers: PlayerRecord[] = []) {
  const players = new Map<string, PlayerRecord>();
  for (const p of seedPlayers) {
    players.set(p.id, clonePlayer(p));
  }
  const activityLogs: MockActivityLogRow[] = [];
  const financeLedger: MockFinanceLedgerRow[] = [];
  const locks = new Map<string, Promise<void>>();
  let nextLogId = 1;
  let nextLedgerId = 1;

  const store: TransactionalActionStore = {
    async withLockedPlayer<T>(
      userId: string,
      initialRecord: PlayerRecord,
      fn: (tx: LockedPlayerTx) => Promise<T>,
    ): Promise<T> {
      // Per-player mutex queue simulating SELECT ... FOR UPDATE
      const prevLock = locks.get(userId) ?? Promise.resolve();
      let releaseLock!: () => void;
      const currentLock = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });
      locks.set(userId, prevLock.then(() => currentLock));
      await prevLock;

      try {
        // Snapshot state before transaction for rollback fidelity
        const existedBefore = players.has(userId);
        const beforePlayer = existedBefore ? clonePlayer(players.get(userId)!) : null;
        const logCountBefore = activityLogs.length;
        const ledgerCountBefore = financeLedger.length;

        // INSERT ... ON CONFLICT DO NOTHING
        if (!players.has(userId)) {
          players.set(userId, clonePlayer(initialRecord));
        }

        const workingPlayer = clonePlayer(players.get(userId)!);
        let stagedPlayer: PlayerRecord | null = null;
        const stagedLogs: MockActivityLogRow[] = [];
        const stagedLedger: MockFinanceLedgerRow[] = [];

        const tx: LockedPlayerTx = {
          player: workingPlayer,

          async findActivityLogSnapshot(idempotencyKey: string) {
            const match = activityLogs.find(
              (row) => row.playerId === userId && row.idempotencyKey === idempotencyKey,
            );
            return match ? structuredClone(match.resultSnapshot) : null;
          },

          async updatePlayer(nextPlayer: PlayerRecord) {
            stagedPlayer = clonePlayer(nextPlayer);
          },

          async insertActivityLog(params) {
            const duplicate =
              activityLogs.some(
                (r) => r.playerId === userId && r.idempotencyKey === params.idempotencyKey,
              ) ||
              stagedLogs.some(
                (r) => r.playerId === userId && r.idempotencyKey === params.idempotencyKey,
              );
            if (duplicate) {
              throw new Error('UNIQUE constraint violated: (player_id, idempotency_key)');
            }
            const id = nextLogId++;
            stagedLogs.push({
              id,
              playerId: userId,
              idempotencyKey: params.idempotencyKey,
              activityId: params.activityId,
              apDelta: params.apDelta,
              cashDelta: params.cashDelta,
              stressDelta: params.stressDelta,
              resultSnapshot: structuredClone(params.resultSnapshot),
            });
            return id;
          },

          async insertFinanceLedger(params) {
            stagedLedger.push({
              id: nextLedgerId++,
              playerId: userId,
              activityLogId: params.activityLogId,
              activityId: params.activityId,
              cashDelta: params.cashDelta,
              balanceBefore: params.balanceBefore,
              balanceAfter: params.balanceAfter,
            });
          },
        };

        try {
          const result = await fn(tx);
          // COMMIT
          if (stagedPlayer) {
            players.set(userId, stagedPlayer);
          }
          activityLogs.push(...stagedLogs);
          financeLedger.push(...stagedLedger);
          return result;
        } catch (err) {
          // ROLLBACK
          if (beforePlayer) {
            players.set(userId, beforePlayer);
          } else if (!existedBefore) {
            players.delete(userId);
          }
          activityLogs.length = logCountBefore;
          financeLedger.length = ledgerCountBefore;
          throw err;
        }
      } finally {
        releaseLock();
      }
    },
  };

  return { store, players, activityLogs, financeLedger };
}

describe('SPOTLIGHT lazy catch-up (single ap_updated_at & 00:00 Asia/Ho_Chi_Minh)', () => {
  it('AP 60 + 45 phút rồi + 15 phút = 62 (giữ phần phút lẻ bằng một mốc ap_updated_at)', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z'); // 10:00 VN
    const player = createInitialPlayerRecord('player-1', t0);
    assert.equal(player.ap, 60);

    // Sau 45 phút: +1 AP (còn 15 phút lẻ nhờ apUpdatedAtMs chỉ tăng +30 phút)
    const after45 = applyLazyCatchUp(player, t0 + 45 * MINUTE_MS);
    assert.equal(after45.player.ap, 61);
    assert.equal(after45.player.apUpdatedAtMs, t0 + 30 * MINUTE_MS);

    // Thêm 15 phút nữa (tổng 60 phút từ t0): +1 AP nữa => 62
    const after60 = applyLazyCatchUp(after45.player, t0 + 60 * MINUTE_MS);
    assert.equal(after60.player.ap, 62);
    assert.equal(after60.player.apUpdatedAtMs, t0 + 60 * MINUTE_MS);
  });

  it('AP đầy 180 rồi trừ 6 thì không cộng bù phút dư từ trước', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const fullPlayer: PlayerRecord = {
      ...createInitialPlayerRecord('player-1', t0),
      branch: 'solo',
      prologueDone: true,
      ap: 180,
      apUpdatedAtMs: t0,
    };

    // 2 giờ sau, AP vẫn là 180 và mốc ap_updated_at được kéo về giờ server (t0 + 2h)
    // Khi trừ 6 AP ở TRAIN_HOME_402 => còn 174 AP
    const tAction = t0 + 2 * HOUR_MS;
    const trainRes = evaluateGameAction(
      fullPlayer,
      {
        activityId: 'TRAIN_HOME_402',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'full-ap-spend-1',
      },
      tAction,
    );
    assert.equal(trainRes.ok, true);
    if (!trainRes.ok) return;

    assert.equal(trainRes.nextPlayer.ap, 174);
    assert.equal(trainRes.nextPlayer.apUpdatedAtMs, tAction);

    // 5 phút sau SYNC lại: tuyệt đối KHÔNG cộng bù AP từ 2 giờ trước
    const syncLater = applyLazyCatchUp(trainRes.nextPlayer, tAction + 5 * MINUTE_MS);
    assert.equal(syncLater.player.ap, 174);
    assert.equal(syncLater.apGained, 0);
  });

  it('Đổi đồng hồ máy khách không làm tăng AP (chỉ dùng giờ server nowMs)', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const player = createInitialPlayerRecord('player-1', t0);

    // Giả lập request có timestamp cũ hơn hoặc gửi thêm trường giả
    const syncBackward = evaluateGameAction(
      player,
      {
        activityId: SYNC_ACTIVITY_ID,
        clientTime: t0 + 24 * HOUR_MS, // trường thừa từ client bị bỏ qua
      },
      t0 - 10 * MINUTE_MS,
    );
    assert.equal(syncBackward.ok, true);
    if (!syncBackward.ok) return;
    assert.equal(syncBackward.nextPlayer.ap, 60);
  });

  it('Bù nhiều ngày nghỉ theo mốc 00:00 Asia/Ho_Chi_Minh: giảm Stress -10/ngày và reset daily_counts', () => {
    // 2026-06-15 23:30 VN = 2026-06-15T16:30:00Z
    const tDay1 = Date.parse('2026-06-15T16:30:00.000Z');
    assert.equal(getVietnamDateKey(tDay1), '2026-06-15');

    const player: PlayerRecord = {
      ...createInitialPlayerRecord('player-1', tDay1),
      stress: 35,
      dailyDate: '2026-06-15',
      dailyCounts: {
        ...createEmptyDailyCounts(),
        activities: { TRAIN_HOME_402: 4, LEISURE_REST: 2 },
        skills: { skill_vocal: 4 },
      },
    };

    // 3 ngày sau ở VN: 2026-06-18 00:05 VN = 2026-06-17T17:05:00Z
    const tDay4 = Date.parse('2026-06-17T17:05:00.000Z');
    assert.equal(getVietnamDateKey(tDay4), '2026-06-18');

    const caughtUp = applyLazyCatchUp(player, tDay4);
    assert.equal(caughtUp.elapsedDays, 3);
    assert.equal(caughtUp.player.stress, 5); // 35 - 30 = 5
    assert.equal(caughtUp.player.dailyDate, '2026-06-18');
    assert.deepEqual(caughtUp.player.dailyCounts, createEmptyDailyCounts());

    // Nếu nghỉ thêm 5 ngày nữa, Stress dừng ở 0 (không âm)
    const tDay9 = tDay4 + 5 * 24 * HOUR_MS;
    const clamped = applyLazyCatchUp(caughtUp.player, tDay9);
    assert.equal(clamped.player.stress, 0);
  });
});

describe('SPOTLIGHT Prologue, Training Repeat R, Unlock & Stress Locks', () => {
  it('Prologue cộng +2 Sở trường đúng nhánh, tính lại ADR, và từ chối làm lần 2', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const initial = createInitialPlayerRecord('player-1', t0);
    assert.equal(initial.prologueDone, false);
    assert.equal(initial.branch, null);

    // Chọn kỹ năng không thuộc nhánh Solo phải bị từ chối
    const wrongSkill = evaluateGameAction(
      initial,
      {
        activityId: PROLOGUE_ACTIVITY_ID,
        choiceId: 'solo',
        skillId: 'skill_acting',
        idempotencyKey: 'pro-bad',
      },
      t0,
    );
    assert.equal(wrongSkill.ok, false);
    if (!wrongSkill.ok) {
      assert.equal(wrongSkill.status, 400);
    }

    // Chọn Solo + Thanh nhạc (skill_vocal): 5 + 2 = 7, ADR = 186.4
    const first = evaluateGameAction(
      initial,
      {
        activityId: PROLOGUE_ACTIVITY_ID,
        choiceId: 'solo',
        skillId: 'skill_vocal',
        idempotencyKey: 'pro-1',
      },
      t0,
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.nextPlayer.prologueDone, true);
    assert.equal(first.nextPlayer.branch, 'solo');
    assert.equal(first.nextPlayer.skills.skill_vocal, 7);
    assert.equal(first.nextPlayer.adr, 186.4);

    // Làm Prologue lần 2 với key khác: server từ chối (409)
    const second = evaluateGameAction(
      first.nextPlayer,
      {
        activityId: PROLOGUE_ACTIVITY_ID,
        choiceId: 'actor',
        skillId: 'skill_acting',
        idempotencyKey: 'pro-2',
      },
      t0 + MINUTE_MS,
    );
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.status, 409);
    }
  });

  it('Luyện 3 buổi cùng kỹ năng trong ngày => buổi 3 có hệ số lặp R = 0.70', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    let current: PlayerRecord = {
      ...createInitialPlayerRecord('player-1', t0),
      branch: 'solo',
      prologueDone: true,
    };

    const sessionFactors: number[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const res = evaluateGameAction(
        current,
        {
          activityId: 'TRAIN_HOME_402',
          skillId: 'skill_vocal',
          scorePercent: 50,
          idempotencyKey: `train-vocal-${i}`,
        },
        t0 + i * MINUTE_MS,
      );
      assert.equal(res.ok, true);
      if (!res.ok) return;
      assert.equal(res.outcome.sessionInDay, i);
      sessionFactors.push(res.outcome.repeatFactorR ?? -1);
      current = res.nextPlayer;
    }

    assert.deepEqual(sessionFactors, [1, 1, 0.7]);
    assert.equal(current.dailyCounts.skills.skill_vocal, 3);
    assert.equal(current.dailyCounts.activities.TRAIN_HOME_402, 3);
    assert.equal(current.ap, 60 - 6 * 3);
  });

  it('Khóa Stress đọc từ lockStressAtLeast trong JSON (70 / 80 / 90) và Nghỉ ngơi vẫn mở ở Stress 95', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const unlockedPlayer: PlayerRecord = {
      ...createInitialPlayerRecord('player-1', t0),
      branch: 'solo',
      prologueDone: true,
      careerRank: 3,
      adr: 350,
      cash: 2000,
    };

    // Stress 70: khóa Học viện (lockStressAtLeast = 70), vẫn mở Phòng 402 (90)
    const at70 = { ...unlockedPlayer, stress: 70 };
    const academyAt70 = evaluateGameAction(
      at70,
      {
        activityId: 'TRAIN_ACADEMY',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'stress-70-academy',
      },
      t0,
    );
    assert.equal(academyAt70.ok, false);
    if (!academyAt70.ok) {
      assert.equal(academyAt70.status, 403);
      assert.match(academyAt70.reason, /70/);
    }

    const homeAt70 = evaluateGameAction(
      at70,
      {
        activityId: 'TRAIN_HOME_402',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'stress-70-home',
      },
      t0,
    );
    assert.equal(homeAt70.ok, true);

    // Stress 80: khóa Portfolio / Casting / Debut (lockStressAtLeast = 80)
    const at80 = { ...unlockedPlayer, stress: 80 };
    for (const actId of ['ACT_PORTFOLIO_SOLO', 'ACT_CASTING_HAI_AU', 'ACT_DEBUT']) {
      const blocked = evaluateGameAction(
        at80,
        { activityId: actId, idempotencyKey: `stress-80-${actId}` },
        t0,
      );
      assert.equal(blocked.ok, false);
      if (!blocked.ok) {
        assert.equal(blocked.status, 403);
        assert.match(blocked.reason, /80/);
      }
    }

    // Stress 90: khóa Phòng 402 (90) và Việc làm (90), nhưng Nghỉ ngơi vẫn cho phép (-18 Stress)
    const at90 = { ...unlockedPlayer, stress: 90 };
    const homeAt90 = evaluateGameAction(
      at90,
      {
        activityId: 'TRAIN_HOME_402',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'stress-90-home',
      },
      t0,
    );
    assert.equal(homeAt90.ok, false);

    const jobAt90 = evaluateGameAction(
      at90,
      {
        activityId: 'JOB_SAO_MAI',
        idempotencyKey: 'stress-90-job',
      },
      t0,
    );
    assert.equal(jobAt90.ok, false);

    const restAt90 = evaluateGameAction(
      at90,
      {
        activityId: 'LEISURE_REST',
        idempotencyKey: 'stress-90-rest',
      },
      t0,
    );
    assert.equal(restAt90.ok, true);
    if (restAt90.ok) {
      assert.equal(restAt90.nextPlayer.stress, 72); // 90 - 18
      assert.equal(restAt90.apDelta, -4); // LEISURE_REST.ap = 4 trong JSON
    }
  });

  it('Điều kiện mở khóa chưa có dữ liệu trên server hoặc textOnly=true luôn coi là ĐANG KHÓA', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const maxedPlayer: PlayerRecord = {
      ...createInitialPlayerRecord('player-1', t0),
      branch: 'solo',
      prologueDone: true,
      careerRank: 5,
      adr: 500,
      cash: 99999,
    };

    // TRAIN_HOME_SILVER cần movedHome (chưa có dữ liệu) => khóa
    const silverRes = evaluateGameAction(
      maxedPlayer,
      {
        activityId: 'TRAIN_HOME_SILVER',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'unlock-silver',
      },
      t0,
    );
    assert.equal(silverRes.ok, false);

    // TRAIN_MENTOR cần pnp / professionalRespect (chưa có dữ liệu) => khóa
    const mentorRes = evaluateGameAction(
      maxedPlayer,
      {
        activityId: 'TRAIN_MENTOR',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'unlock-mentor',
      },
      t0,
    );
    assert.equal(mentorRes.ok, false);

    // TRAIN_CAMP là postMvp: true => từ chối
    const campRes = evaluateGameAction(
      maxedPlayer,
      {
        activityId: 'TRAIN_CAMP',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'post-mvp-camp',
      },
      t0,
    );
    assert.equal(campRes.ok, false);

    // textOnly = true => khóa
    const textOnlyCheck = evaluateUnlockCondition(
      { textOnly: true, text: 'Luật tương lai' },
      maxedPlayer,
    );
    assert.equal(textOnlyCheck.unlocked, false);
  });

  it('Từ chối scorePercent=999, activityId không tồn tại, thiếu idempotencyKey và không lộ điểm tính cách ẩn', () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const player = createInitialPlayerRecord('player-1', t0);

    // 7 tính cách ẩn khởi tạo = 20
    const personalityValues = Object.values(player.personalities);
    assert.equal(personalityValues.length, 7);
    assert.ok(personalityValues.every((v) => v === INITIAL_PERSONALITY_VALUE));

    // toPublicPlayerState tuyệt đối không có khóa personalities hay số 20 của tính cách
    const pub = toPublicPlayerState(player);
    assert.equal('personalities' in pub, false);
    assert.deepEqual(pub.visiblePersonalities, []);

    // scorePercent = 999 bị từ chối
    const badScore = evaluateGameAction(
      player,
      {
        activityId: 'TRAIN_HOME_402',
        skillId: 'skill_vocal',
        scorePercent: 999,
        idempotencyKey: 'bad-score-999',
      },
      t0,
    );
    assert.equal(badScore.ok, false);
    if (!badScore.ok) {
      assert.equal(badScore.status, 400);
    }

    // activityId không tồn tại bị từ chối
    const badAct = evaluateGameAction(
      player,
      {
        activityId: 'CHEAT_ADD_CASH',
        idempotencyKey: 'bad-act',
      },
      t0,
    );
    assert.equal(badAct.ok, false);
    if (!badAct.ok) {
      assert.equal(badAct.status, 400);
    }

    // Thiếu idempotencyKey cho hành động không phải SYNC bị từ chối
    const missingKey = evaluateGameAction(
      player,
      {
        activityId: 'LEISURE_REST',
      },
      t0,
    );
    assert.equal(missingKey.ok, false);
    if (!missingKey.ok) {
      assert.equal(missingKey.status, 400);
    }
  });
});

describe('SPOTLIGHT POST /api/action transactional gateway (concurrency, idempotency, ledger)', () => {
  it('Bấm nhanh 5 lần cùng idempotencyKey chỉ trừ AP đúng 1 lần và ghi 1 dòng ActivityLog', async () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const seed: PlayerRecord = {
      ...createInitialPlayerRecord('user-uuid-1', t0),
      branch: 'solo',
      prologueDone: true,
    };
    const { store, players, activityLogs, financeLedger } = createInMemoryTransactionalStore([seed]);

    const payload = {
      activityId: 'TRAIN_HOME_402',
      skillId: 'skill_vocal',
      scorePercent: 50,
      idempotencyKey: 'rapid-click-key-1',
    };

    // Gửi đồng thời 5 request y hệt nhau
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        executeActionWithStore(store, 'user-uuid-1', payload, t0 + 1000),
      ),
    );

    assert.equal(responses.every((r) => r.status === 200 && r.body.ok === true), true);
    assert.equal(players.get('user-uuid-1')?.ap, 54); // 60 - 6 đúng 1 lần!
    assert.equal(activityLogs.length, 1);
    assert.equal(financeLedger.length, 0); // TRAIN_HOME_402 cashCost = 0 => không ghi finance_ledger

    // 4 phản hồi sau đều có replayed = true và không chứa số tính cách ẩn
    const replayedCount = responses.filter(
      (r) => r.body.ok && r.body.outcome.replayed === true,
    ).length;
    assert.equal(replayedCount, 4);

    const snapshotJson = JSON.stringify(activityLogs[0].resultSnapshot);
    assert.equal(snapshotJson.includes('"personalities"'), false);
  });

  it('SYNC khi đăng nhập 2 tab cùng lúc không lỗi và không ghi ActivityLog', async () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const { store, players, activityLogs } = createInMemoryTransactionalStore();

    const [tab1, tab2] = await Promise.all([
      executeActionWithStore(store, 'new-user-uuid', { activityId: SYNC_ACTIVITY_ID }, t0),
      executeActionWithStore(store, 'new-user-uuid', { activityId: SYNC_ACTIVITY_ID }, t0),
    ]);

    assert.equal(tab1.status, 200);
    assert.equal(tab2.status, 200);
    assert.equal(players.has('new-user-uuid'), true);
    assert.equal(players.get('new-user-uuid')?.prologueDone, false);
    assert.equal(activityLogs.length, 0);
  });

  it('Ghi FinanceLedger đúng khi Cash thay đổi (TRAIN_STUDIO tốn 120 Cash) và rollback nếu thất bại', async () => {
    const t0 = Date.parse('2026-06-15T03:00:00.000Z');
    const seed: PlayerRecord = {
      ...createInitialPlayerRecord('user-studio', t0),
      branch: 'solo',
      prologueDone: true,
      chapterDone: 2, // TRAIN_STUDIO mở khóa khi chapterDone >= 2 trong JSON
      cash: 500,
    };
    const { store, players, activityLogs, financeLedger } = createInMemoryTransactionalStore([seed]);

    // Thành công: trừ 10 AP, 120 Cash => ghi 1 dòng FinanceLedger
    const okRes = await executeActionWithStore(
      store,
      'user-studio',
      {
        activityId: 'TRAIN_STUDIO',
        skillId: 'skill_vocal',
        scorePercent: 50,
        idempotencyKey: 'studio-1',
      },
      t0,
    );
    assert.equal(okRes.status, 200);
    assert.equal(players.get('user-studio')?.cash, 380);
    assert.equal(players.get('user-studio')?.ap, 50); // 60 - 10
    assert.equal(activityLogs.length, 1);
    assert.equal(financeLedger.length, 1);
    assert.equal(financeLedger[0].cashDelta, -120);
    assert.equal(financeLedger[0].balanceBefore, 500);
    assert.equal(financeLedger[0].balanceAfter, 380);

    // Thất bại (scorePercent = 999): rollback, không trừ AP/Cash, không thêm log
    const failRes = await executeActionWithStore(
      store,
      'user-studio',
      {
        activityId: 'TRAIN_STUDIO',
        skillId: 'skill_vocal',
        scorePercent: 999,
        idempotencyKey: 'studio-bad-score',
      },
      t0 + MINUTE_MS,
    );
    assert.equal(failRes.status, 400);
    assert.equal(failRes.body.ok, false);
    assert.equal(players.get('user-studio')?.cash, 380);
    assert.equal(players.get('user-studio')?.ap, 50);
    assert.equal(activityLogs.length, 1);
    assert.equal(financeLedger.length, 1);
  });
});
