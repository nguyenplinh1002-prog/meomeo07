import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getCore1ARuntimeSpec, getCore1ATuningFile } from '../../data/core1aTuning';
import {
  advanceCore1AState,
  calculateCore1AScore,
  createInitialCore1AState,
  type Core1AState,
} from './core1aRules';

function simulatePattern(
  fps: number,
  decideHold: (state: Core1AState) => boolean,
  phaseOffset = 0,
) {
  const spec = getCore1ARuntimeSpec();
  const dt = 1 / fps;
  let state = createInitialCore1AState(spec, phaseOffset);
  let steps = 0;
  while (!state.finished && steps < fps * 30) {
    state = advanceCore1AState(state, dt, decideHold(state), spec);
    steps += 1;
  }
  return {
    state,
    summary: calculateCore1AScore(state, spec.durationSeconds),
  };
}

describe('Core 1A "Giữ hơi" (skill_vocal) rules', () => {
  it('reads authoritative 15s and 28% from config_interactive_cores.json and status="tam" tuning from JSON', () => {
    const spec = getCore1ARuntimeSpec();
    const tuningFile = getCore1ATuningFile();

    assert.equal(spec.id, 'CORE_1A');
    assert.equal(spec.skill, 'skill_vocal');
    assert.equal(spec.durationSeconds, 15);
    assert.equal(spec.zoneWidthPct, 0.28);
    assert.equal(tuningFile.status, 'tam');
    assert.equal(tuningFile.motion.status, 'tam');
  });

  it('cannot achieve Rank S (stays Rank C) when the player never touches the button across any wave phase', () => {
    const phases = [0, 0.75, 1.5, 2.4, 3.8, 5.1];
    for (const phase of phases) {
      const { state, summary } = simulatePattern(60, () => false, phase);
      assert.equal(state.finished, true);
      assert.equal(state.elapsedSeconds, 15);
      assert.ok(
        summary.scorePercent < 50,
        `No-touch score at phase ${phase} was ${summary.scorePercent}%, expected < 50%`,
      );
      assert.equal(summary.rank, 'C');
    }
  });

  it('cannot cheese Rank S (stays Rank C) by holding continuously for all 15 seconds', () => {
    const phases = [0, 1.2, 2.7, 4.3];
    for (const phase of phases) {
      const { summary } = simulatePattern(60, () => true, phase);
      assert.ok(
        summary.scorePercent < 50,
        `Always-hold score at phase ${phase} was ${summary.scorePercent}%, expected < 50%`,
      );
      assert.equal(summary.rank, 'C');
    }
  });

  it('achieves Rank S (>= 90%) with active hold/release pitch tracking', () => {
    const { state, summary } = simulatePattern(
      60,
      (s) => s.cursorY < s.zoneCenter,
      0.5,
    );
    assert.equal(state.finished, true);
    assert.ok(
      summary.scorePercent >= 90,
      `Active tracking score was ${summary.scorePercent}%, expected >= 90%`,
    );
    assert.equal(summary.rank, 'S');
  });

  it('produces virtually identical scores across 15 FPS, 60 FPS, and 120 FPS (time-based, frame-rate independent)', () => {
    // Fixed real-time hold schedule with 1.0s transitions aligned cleanly across 15/60/120 FPS
    const schedule = (s: Core1AState) => {
      const cycle = Math.floor(s.elapsedSeconds + 1e-6) % 2;
      return cycle === 0;
    };

    const run15 = simulatePattern(15, schedule, 0.3);
    const run60 = simulatePattern(60, schedule, 0.3);
    const run120 = simulatePattern(120, schedule, 0.3);

    assert.ok(
      Math.abs(run15.summary.scorePercent - run60.summary.scorePercent) <= 0.2,
      `15 FPS (${run15.summary.scorePercent}%) diverged from 60 FPS (${run60.summary.scorePercent}%)`,
    );
    assert.ok(
      Math.abs(run60.summary.scorePercent - run120.summary.scorePercent) <= 0.2,
      `60 FPS (${run60.summary.scorePercent}%) diverged from 120 FPS (${run120.summary.scorePercent}%)`,
    );
  });

  it('does not advance elapsed time or score when paused (deltaSeconds = 0)', () => {
    const spec = getCore1ARuntimeSpec();
    let state = createInitialCore1AState(spec, 0);
    state = advanceCore1AState(state, 0.05, true, spec);
    const paused = advanceCore1AState(state, 0, false, spec);

    assert.deepEqual(paused, state);
  });

  it('maps P = (inZoneSeconds / 15) * 100 to exact C / B / A / S rank thresholds', () => {
    assert.equal(calculateCore1AScore({ inZoneSeconds: 7.48 }, 15).rank, 'C'); // 49.9%
    assert.equal(calculateCore1AScore({ inZoneSeconds: 7.5 }, 15).rank, 'B');  // 50.0%
    assert.equal(calculateCore1AScore({ inZoneSeconds: 11.23 }, 15).rank, 'B'); // 74.9%
    assert.equal(calculateCore1AScore({ inZoneSeconds: 11.25 }, 15).rank, 'A'); // 75.0%
    assert.equal(calculateCore1AScore({ inZoneSeconds: 13.48 }, 15).rank, 'A'); // 89.9%
    assert.equal(calculateCore1AScore({ inZoneSeconds: 13.5 }, 15).rank, 'S');  // 90.0%
  });
});
