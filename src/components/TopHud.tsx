import type { HudSnapshot } from '../shared/rules/types';
import {
  formatAp,
  formatCash,
  formatStress,
  getApPercent,
  normalizeHudSnapshot,
} from '../shared/rules/hudRules';

interface TopHudProps {
  hud: HudSnapshot;
}

export function TopHud({ hud }: TopHudProps) {
  const safeHud = normalizeHudSnapshot(hud);
  const apPercent = getApPercent(safeHud.ap, safeHud.maxAp);
  const stressPercent = safeHud.stress;

  return (
    <header
      aria-label="Player HUD"
      data-testid="top-hud"
      className="shrink-0 w-full bg-cream border-b border-beige-border px-3 py-2.5 select-none"
    >
      <div className="grid grid-cols-3 divide-x divide-beige-border/80">
        {/* AP */}
        <div className="pr-2.5 min-w-0" data-testid="hud-ap">
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[11px] font-medium text-ink-soft whitespace-nowrap">
              AP
            </span>
            <span className="text-[14px] font-semibold text-ink tabular-nums whitespace-nowrap">
              {formatAp(safeHud.ap, safeHud.maxAp)}
            </span>
          </div>
          <div
            className="mt-1.5 h-1.5 w-full rounded-full bg-beige/90 overflow-hidden"
            role="progressbar"
            aria-label="Action points"
            aria-valuenow={safeHud.ap}
            aria-valuemin={0}
            aria-valuemax={safeHud.maxAp}
          >
            <div
              className="h-full rounded-full bg-sea transition-transform duration-200 origin-left"
              style={{ width: `${apPercent}%` }}
            />
          </div>
        </div>

        {/* Cash */}
        <div className="px-2.5 min-w-0 flex flex-col justify-center" data-testid="hud-cash">
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[11px] font-medium text-ink-soft whitespace-nowrap">
              Cash
            </span>
            <span className="text-[14px] font-semibold text-ink tabular-nums whitespace-nowrap">
              {formatCash(safeHud.cash)}
            </span>
          </div>
          <div className="mt-1.5 h-px w-full bg-beige-border/60" aria-hidden="true" />
        </div>

        {/* Stress */}
        <div className="pl-2.5 min-w-0" data-testid="hud-stress">
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[11px] font-medium text-ink-soft whitespace-nowrap">
              Stress
            </span>
            <span className="text-[14px] font-semibold text-ink tabular-nums whitespace-nowrap">
              {formatStress(safeHud.stress)}
            </span>
          </div>
          <div
            className="mt-1.5 h-1.5 w-full rounded-full bg-blush-soft overflow-hidden"
            role="progressbar"
            aria-label="Stress level"
            aria-valuenow={safeHud.stress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-blush-deep transition-transform duration-200 origin-left"
              style={{ width: `${stressPercent}%` }}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
