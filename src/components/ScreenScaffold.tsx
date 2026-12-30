import type { ReactNode } from 'react';
import type { TabId } from '../shared/rules/types';

interface ScreenScaffoldProps {
  tabId: TabId;
  title: string;
  children?: ReactNode;
}

export function ScreenScaffold({ tabId, title, children }: ScreenScaffoldProps) {
  return (
    <section
      role="tabpanel"
      id={`panel-${tabId}`}
      aria-labelledby={`tab-${tabId}`}
      data-testid={`screen-${tabId}`}
      className="min-h-full w-full px-5 pt-6 pb-8 flex flex-col bg-pearl"
    >
      <div className="shrink-0">
        <p className="text-[11px] font-medium tracking-[0.14em] text-ink-muted select-none">
          SPOTLIGHT
        </p>
        <h1 className="mt-1 font-display text-[28px] leading-tight font-medium tracking-tight text-ink">
          {title}
        </h1>
        <div className="mt-4 flex items-center gap-2" aria-hidden="true">
          <span className="h-[2px] w-7 rounded-full bg-blush" />
          <span className="h-px flex-1 bg-beige-border/75" />
        </div>
      </div>

      {children ? <div className="mt-6 flex-1">{children}</div> : null}
    </section>
  );
}
