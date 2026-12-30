import type { HudSnapshot } from './types';

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function getApPercent(ap: number, maxAp: number): number {
  if (!Number.isFinite(maxAp) || maxAp <= 0) {
    return 0;
  }
  const safeAp = clampNumber(ap, 0, maxAp);
  return Math.round((safeAp / maxAp) * 100);
}

export function formatAp(ap: number, maxAp: number): string {
  const safeMax = Math.max(0, Math.round(Number.isFinite(maxAp) ? maxAp : 0));
  const safeAp = Math.round(clampNumber(ap, 0, safeMax));
  return `${safeAp}/${safeMax}`;
}

export function formatCash(cash: number): string {
  const safeCash = Math.round(Number.isFinite(cash) ? cash : 0);
  return String(safeCash);
}

export function formatStress(stress: number): string {
  const safeStress = Math.round(clampNumber(stress, 0, 100));
  return String(safeStress);
}

export function normalizeHudSnapshot(snapshot: HudSnapshot): HudSnapshot {
  const maxAp = Math.max(1, Math.round(Number.isFinite(snapshot.maxAp) ? snapshot.maxAp : 180));
  return {
    ap: Math.round(clampNumber(snapshot.ap, 0, maxAp)),
    maxAp,
    cash: Math.round(Number.isFinite(snapshot.cash) ? snapshot.cash : 0),
    stress: Math.round(clampNumber(snapshot.stress, 0, 100)),
  };
}
