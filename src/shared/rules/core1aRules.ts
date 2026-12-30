import type { Core1AMotionTuning, Core1ARuntimeSpec } from '../../data/core1aTuning';
import type { ExecutionRank } from './configTypes';
import { getExecutionRank, roundToStep } from './progressionRules';

/**
 * Pure simulation rules for Core 1A "Giữ hơi" (skill_vocal).
 * - Driven strictly by real elapsed deltaSeconds (never frame counts).
 * - Fixed micro-substep integration keeps fast and slow devices at the exact same difficulty.
 * - No system clock reads, no network calls (docs/RULES.md).
 */

export interface Core1AState {
  /** Elapsed active gameplay time in seconds [0, durationSeconds]. */
  elapsedSeconds: number;
  /** Accumulated time where cursor is inside the bright target zone [0, durationSeconds]. */
  inZoneSeconds: number;
  /** Normalized vertical cursor position [0 = bottom, 1 = top]. */
  cursorY: number;
  /** Normalized vertical cursor velocity (units/sec). */
  cursorVelocity: number;
  /** Current bright target zone center [0, 1]. */
  zoneCenter: number;
  /** Current bright target zone lower edge [0, 1]. */
  zoneMin: number;
  /** Current bright target zone upper edge [0, 1]. */
  zoneMax: number;
  /** Whether the cursor is currently inside [zoneMin, zoneMax]. */
  inZone: boolean;
  /** Starting phase offset (radians) for the melody wave. */
  phaseOffset: number;
  /** Whether elapsedSeconds has reached durationSeconds. */
  finished: boolean;
}

export interface Core1AScoreSummary {
  scorePercent: number;
  rank: ExecutionRank;
  inZoneSeconds: number;
  durationSeconds: number;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Smooth multi-harmonic vocal melody wave returning target zone center in [0, 1].
 * Clamped so the entire zoneWidthPct band stays inside [0, 1] and never touches 0.0 or 1.0 edges.
 */
export function evaluateCore1AZoneCenter(
  elapsedSeconds: number,
  zoneWidthPct: number,
  motion: Core1AMotionTuning,
  phaseOffset = 0,
): number {
  const t = Math.max(0, elapsedSeconds);
  const weightSum = motion.wavePrimaryWeight + motion.waveSecondaryWeight || 1;
  const normalizedWave =
    (motion.wavePrimaryWeight *
      Math.sin(2 * Math.PI * motion.wavePrimaryHz * t + phaseOffset) +
      motion.waveSecondaryWeight *
        Math.sin(2 * Math.PI * motion.waveSecondaryHz * t + phaseOffset * 1.6 + 0.85)) /
    weightSum;

  const rawCenter = motion.waveCenterBase + normalizedWave * motion.waveAmplitude;
  const halfZone = zoneWidthPct / 2;
  // Keep a small margin above 0 and below 1 so never-touching (y=0) or always-holding (y=1) exits the zone.
  const minCenter = halfZone + 0.06;
  const maxCenter = 1 - halfZone - 0.06;
  return Math.min(maxCenter, Math.max(minCenter, rawCenter));
}

export function getCore1AZoneBounds(
  zoneCenter: number,
  zoneWidthPct: number,
): { min: number; max: number } {
  const half = zoneWidthPct / 2;
  return {
    min: clampUnit(zoneCenter - half),
    max: clampUnit(zoneCenter + half),
  };
}

export function createInitialCore1AState(
  spec: Core1ARuntimeSpec,
  phaseOffset = 0,
): Core1AState {
  const zoneCenter = evaluateCore1AZoneCenter(
    0,
    spec.zoneWidthPct,
    spec.motion,
    phaseOffset,
  );
  const bounds = getCore1AZoneBounds(zoneCenter, spec.zoneWidthPct);
  const cursorY = clampUnit(spec.motion.cursorInitialPosition);
  const inZone = cursorY >= bounds.min && cursorY <= bounds.max;

  return {
    elapsedSeconds: 0,
    inZoneSeconds: 0,
    cursorY,
    cursorVelocity: 0,
    zoneCenter,
    zoneMin: bounds.min,
    zoneMax: bounds.max,
    inZone,
    phaseOffset,
    finished: false,
  };
}

/**
 * Advances Core 1A physics by `rawDeltaSeconds` using fixed micro-substeps
 * so 15 FPS, 60 FPS, and 144 FPS devices produce virtually identical trajectories and scores.
 */
export function advanceCore1AState(
  prev: Core1AState,
  rawDeltaSeconds: number,
  isHolding: boolean,
  spec: Core1ARuntimeSpec,
): Core1AState {
  if (prev.finished || !Number.isFinite(rawDeltaSeconds) || rawDeltaSeconds <= 0) {
    return prev;
  }

  const { motion, durationSeconds, zoneWidthPct } = spec;
  const clampedDelta = Math.min(rawDeltaSeconds, motion.maxFrameDeltaSeconds);
  const remaining = Math.max(0, durationSeconds - prev.elapsedSeconds);
  const stepTotal = Math.min(clampedDelta, remaining);

  if (stepTotal <= 0) {
    return { ...prev, elapsedSeconds: durationSeconds, finished: true };
  }

  const substepSize = Math.max(0.001, motion.physicsSubstepSeconds);
  let timeLeft = stepTotal;
  let elapsed = prev.elapsedSeconds;
  let inZoneSeconds = prev.inZoneSeconds;
  let cursorY = prev.cursorY;
  let velocity = prev.cursorVelocity;
  let zoneCenter = prev.zoneCenter;
  let zoneMin = prev.zoneMin;
  let zoneMax = prev.zoneMax;
  let inZone = prev.inZone;

  while (timeLeft > 1e-9) {
    const dt = Math.min(substepSize, timeLeft);
    timeLeft -= dt;

    // 1. Update velocity with smooth acceleration & damping (hold -> up, release -> down)
    const accel = isHolding ? motion.cursorRiseAccel : -motion.cursorFallAccel;
    velocity += (accel - motion.cursorDamping * velocity) * dt;
    velocity = Math.min(
      motion.cursorMaxRiseSpeed,
      Math.max(-motion.cursorMaxFallSpeed, velocity),
    );

    // 2. Integrate position & stop cleanly at [0, 1] bounds
    cursorY += velocity * dt;
    if (cursorY <= 0) {
      cursorY = 0;
      if (velocity < 0) velocity = 0;
    } else if (cursorY >= 1) {
      cursorY = 1;
      if (velocity > 0) velocity = 0;
    }

    // 3. Evaluate wave at midpoint of substep for unbiased overlap accumulation
    const midTime = elapsed + dt * 0.5;
    zoneCenter = evaluateCore1AZoneCenter(
      midTime,
      zoneWidthPct,
      motion,
      prev.phaseOffset,
    );
    const bounds = getCore1AZoneBounds(zoneCenter, zoneWidthPct);
    zoneMin = bounds.min;
    zoneMax = bounds.max;
    inZone = cursorY >= zoneMin && cursorY <= zoneMax;
    if (inZone) {
      inZoneSeconds += dt;
    }

    elapsed += dt;
  }

  const finished = elapsed >= durationSeconds - 1e-6;
  const finalElapsed = finished ? durationSeconds : elapsed;
  const finalCenter = evaluateCore1AZoneCenter(
    finalElapsed,
    zoneWidthPct,
    motion,
    prev.phaseOffset,
  );
  const finalBounds = getCore1AZoneBounds(finalCenter, zoneWidthPct);
  const finalInZone = cursorY >= finalBounds.min && cursorY <= finalBounds.max;

  return {
    elapsedSeconds: finalElapsed,
    inZoneSeconds: Math.min(durationSeconds, inZoneSeconds),
    cursorY,
    cursorVelocity: velocity,
    zoneCenter: finalCenter,
    zoneMin: finalBounds.min,
    zoneMax: finalBounds.max,
    inZone: finalInZone,
    phaseOffset: prev.phaseOffset,
    finished,
  };
}

/**
 * Computes P = (inZoneSeconds / durationSeconds) * 100 rounded to 0.1
 * and resolves Rank strictly from config_balance_factors.json (C < 50, B >= 50, A >= 75, S >= 90).
 */
export function calculateCore1AScore(
  state: Pick<Core1AState, 'inZoneSeconds'>,
  durationSeconds: number,
): Core1AScoreSummary {
  const safeDuration = durationSeconds > 0 ? durationSeconds : 15;
  const ratio = Math.min(1, Math.max(0, state.inZoneSeconds / safeDuration));
  const scorePercent = Math.min(100, Math.max(0, roundToStep(ratio * 100, 0.1)));
  const rank = getExecutionRank(scorePercent);

  return {
    scorePercent,
    rank,
    inZoneSeconds: roundToStep(state.inZoneSeconds, 0.1),
    durationSeconds: safeDuration,
  };
}
