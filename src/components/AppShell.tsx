import type { ReactNode } from 'react';
import type { HudSnapshot, TabDefinition, TabId } from '../shared/rules/types';
import { TopHud } from './TopHud';
import { BottomTabBar } from './BottomTabBar';

interface AppShellProps {
  hud: HudSnapshot;
  tabs: readonly TabDefinition[];
  activeTab: TabId;
  onSelectTab: (tabId: TabId) => void;
  children: ReactNode;
}

export function AppShell({
  hud,
  tabs,
  activeTab,
  onSelectTab,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-dvh w-full bg-stage flex items-center justify-center min-[440px]:px-4 min-[440px]:py-4 overflow-x-hidden">
      <div
        data-testid="portrait-shell"
        className="w-full h-dvh min-[440px]:w-[390px] min-[440px]:h-[844px] min-[440px]:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden bg-pearl text-ink min-[440px]:rounded-[28px] min-[440px]:border min-[440px]:border-beige-border min-[440px]:shadow-[0_24px_64px_-24px_rgba(47,42,38,0.22)]"
      >
        <TopHud hud={hud} />
        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-pearl">
          {children}
        </main>
        <BottomTabBar
          tabs={tabs}
          activeTab={activeTab}
          onSelectTab={onSelectTab}
        />
      </div>
    </div>
  );
}
