import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAdr,
  calculateApRegen,
  calculateApRegenFromTimestamps,
  calculateSkillGain,
  getDiminishingFactorD,
  getExecutionFactorE,
  getExecutionRank,
  getRepeatFactorR,
  getStressFactorC,
} from './progressionRules';

const SOLO_ALL_FIVE = {
  skill_prof: 5,
  skill_charisma: 5,
  skill_vocal: 5,
  skill_dance: 5,
  skill_stage: 5,
  skill_artistry: 5,
};

const ACTOR_ALL_FIVE = {
  skill_prof: 5,
  skill_charisma: 5,
  skill_acting: 5,
  skill_expr: 5,
  skill_diction: 5,
  skill_improv: 5,
};

/* ---------- Required ADR tests ---------- */

test('ADR khi cả 6 kỹ năng = 5: 179.2', () => {
  assert.equal(calculateAdr('solo', SOLO_ALL_FIVE), 179.2);
  assert.equal(calculateAdr('actor', ACTOR_ALL_FIVE), 179.2);
});

test('ADR khi Vocal = 7, còn lại 5: 186.4', () => {
  assert.equal(calculateAdr('solo', { ...SOLO_ALL_FIVE, skill_vocal: 7 }), 186.4);
});

test('ADR khi Vocal = 12, còn lại 5: 198.5', () => {
  assert.equal(calculateAdr('solo', { ...SOLO_ALL_FIVE, skill_vocal: 12 }), 198.5);
});

test('ADR nhánh Actor đối xứng trọng số với nhánh Solo', () => {
  assert.equal(calculateAdr('actor', { ...ACTOR_ALL_FIVE, skill_acting: 7 }), 186.4);
  assert.equal(calculateAdr('actor', { ...ACTOR_ALL_FIVE, skill_acting: 12 }), 198.5);
});

/* ---------- Required Skill Gain tests ---------- */

test('Vocal 10, Stress 25, Base 3.2, Q 1, buổi 1, P = 90: tăng 4.0', () => {
  const res = calculateSkillGain({
    currentSkill: 10,
    stress: 25,
    baseGain: 3.2,
    Q: 1,
    sessionInDay: 1,
    scoreP: 90,
  });
  assert.equal(res.gain, 4.0);
  assert.equal(res.rank, 'S');
});

test('Vocal 5, Stress 0, Base 2, Q 0.85, buổi 1, P = 50: tăng 1.7', () => {
  const res = calculateSkillGain({
    currentSkill: 5,
    stress: 0,
    baseGain: 2,
    Q: 0.85,
    sessionInDay: 1,
    scoreP: 50,
  });
  assert.equal(res.gain, 1.7);
  assert.equal(res.rank, 'B');
});

test('Vocal 5, Stress 40, Base 2, Q 0.85, buổi 1, P = 50: tăng 1.4', () => {
  const res = calculateSkillGain({
    currentSkill: 5,
    stress: 40,
    baseGain: 2,
    Q: 0.85,
    sessionInDay: 1,
    scoreP: 50,
  });
  assert.equal(res.gain, 1.4);
  assert.equal(res.rank, 'B');
});

test('Các hệ số C, D, R, E khớp mọi ngưỡng biên', () => {
  // C theo Stress
  assert.equal(getStressFactorC(0), 1);
  assert.equal(getStressFactorC(39), 1);
  assert.equal(getStressFactorC(40), 0.85);
  assert.equal(getStressFactorC(69), 0.85);
  assert.equal(getStressFactorC(70), 0.65);
  assert.equal(getStressFactorC(89), 0.65);
  assert.equal(getStressFactorC(90), 0.4);
  assert.equal(getStressFactorC(100), 0.4);

  // D = 300 / (300 + skill)
  assert.equal(getDiminishingFactorD(0), 1);
  assert.equal(getDiminishingFactorD(100), 0.75);
  assert.equal(getDiminishingFactorD(300), 0.5);
  assert.equal(getDiminishingFactorD(900), 0.25);

  // R theo số buổi cùng kỹ năng trong ngày
  assert.equal(getRepeatFactorR(1), 1);
  assert.equal(getRepeatFactorR(2), 1);
  assert.equal(getRepeatFactorR(3), 0.7);
  assert.equal(getRepeatFactorR(4), 0.7);
  assert.equal(getRepeatFactorR(5), 0.4);
  assert.equal(getRepeatFactorR(6), 0.4);
  assert.equal(getRepeatFactorR(7), 0.2);
  assert.equal(getRepeatFactorR(12), 0.2);

  // E theo điểm P
  assert.equal(getExecutionFactorE(0), 0.85);
  assert.equal(getExecutionFactorE(49.9), 0.85);
  assert.equal(getExecutionRank(49.9), 'C');
  assert.equal(getExecutionFactorE(50), 1);
  assert.equal(getExecutionRank(50), 'B');
  assert.equal(getExecutionFactorE(74.9), 1);
  assert.equal(getExecutionFactorE(75), 1.15);
  assert.equal(getExecutionRank(75), 'A');
  assert.equal(getExecutionFactorE(89.9), 1.15);
  assert.equal(getExecutionFactorE(90), 1.3);
  assert.equal(getExecutionRank(90), 'S');
  assert.equal(getExecutionFactorE(100), 1.3);
});

/* ---------- Required AP Regeneration tests ---------- */

test('AP 60, sau 6 giờ: 72', () => {
  const res = calculateApRegen({ currentAp: 60, elapsedMinutes: 6 * 60 });
  assert.equal(res.ap, 72);
  assert.equal(res.gained, 12);
  assert.equal(res.remainderMinutes, 0);
  assert.equal(res.capped, false);
});

test('AP 179, sau 2 giờ: 180', () => {
  const res = calculateApRegen({ currentAp: 179, elapsedMinutes: 2 * 60 });
  assert.equal(res.ap, 180);
  assert.equal(res.gained, 1);
  assert.equal(res.remainderMinutes, 0);
  assert.equal(res.capped, true);
});

test('AP giữ phần phút lẻ và tính đúng khi ngoại tuyến (timestamp)', () => {
  // 45 phút -> +1 AP, dư 15 phút
  const step1 = calculateApRegen({ currentAp: 60, elapsedMinutes: 45, remainderMinutes: 0 });
  assert.equal(step1.ap, 61);
  assert.equal(step1.gained, 1);
  assert.equal(step1.remainderMinutes, 15);

  // Thêm 15 phút nữa -> đủ 30 phút -> +1 AP, dư 0 phút
  const step2 = calculateApRegen({
    currentAp: step1.ap,
    elapsedMinutes: 15,
    remainderMinutes: step1.remainderMinutes,
  });
  assert.equal(step2.ap, 62);
  assert.equal(step2.gained, 1);
  assert.equal(step2.remainderMinutes, 0);

  // Offline bằng timestamp: 00:00 -> 00:45 -> 01:00
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
  const t1 = t0 + 45 * 60_000;
  const t2 = t0 + 60 * 60_000;

  const ts1 = calculateApRegenFromTimestamps({ currentAp: 60, lastRegenAtMs: t0, nowMs: t1 });
  assert.equal(ts1.ap, 61);
  assert.equal(ts1.remainderMinutes, 15);
  assert.equal(ts1.lastRegenAtMs, t0 + 30 * 60_000);

  const ts2 = calculateApRegenFromTimestamps({
    currentAp: ts1.ap,
    lastRegenAtMs: ts1.lastRegenAtMs,
    nowMs: t2,
  });
  assert.equal(ts2.ap, 62);
  assert.equal(ts2.remainderMinutes, 0);
  assert.equal(ts2.lastRegenAtMs, t2);
});
