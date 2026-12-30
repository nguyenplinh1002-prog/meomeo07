interface VisualPlaceholderBoxProps {
  /** Vietnamese label naming what image/art will replace this placeholder later. */
  label: string;
  /** Stable slot identifier for future asset mapping (keeps art swaps decoupled from game rules). */
  slotId: string;
  size?: 'sm' | 'md';
}

/**
 * Pure presentation placeholder frame (grey labeled box, zero game logic).
 * Replace internals later with Supabase Storage images without touching src/shared/rules.
 */
export function VisualPlaceholderBox({
  label,
  slotId,
  size = 'sm',
}: VisualPlaceholderBoxProps) {
  const sizeClass =
    size === 'md'
      ? 'h-16 px-3 text-[11px]'
      : 'h-12 px-2.5 text-[11px]';

  return (
    <div
      data-visual-slot={slotId}
      className={`w-full rounded-xl border border-dashed border-[#b8b2a8] bg-[#e6e3de] text-[#59534c] flex items-center justify-center text-center leading-tight select-none ${sizeClass}`}
    >
      <span className="truncate font-medium">{label}</span>
    </div>
  );
}
