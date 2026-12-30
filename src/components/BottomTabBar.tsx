import type { ComponentType } from 'react';
import { BookOpen, Briefcase, Compass, Home, Users } from 'lucide-react';
import type { TabDefinition, TabId } from '../shared/rules/types';

interface BottomTabBarProps {
  tabs: readonly TabDefinition[];
  activeTab: TabId;
  onSelectTab: (tabId: TabId) => void;
}

const TAB_ICONS: Record<TabId, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  home: Home,
  activities: Compass,
  career: Briefcase,
  social: Users,
  story: BookOpen,
};

export function BottomTabBar({ tabs, activeTab, onSelectTab }: BottomTabBarProps) {
  return (
    <nav
      aria-label="Main navigation"
      data-testid="bottom-tab-bar"
      className="shrink-0 w-full bg-cream border-t border-beige-border pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div role="tablist" aria-label="Game sections" className="grid grid-cols-5 w-full">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          const Icon = TAB_ICONS[tab.id];

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`panel-${tab.id}`}
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[60px] px-1 pt-2 pb-2 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-sea-deep ${
                isActive
                  ? 'bg-sea-soft/60 text-sea-deep'
                  : 'text-ink-soft hover:text-ink hover:bg-beige/35'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-sea-deep"
                />
              )}
              <Icon
                className="w-[19px] h-[19px] shrink-0"
                strokeWidth={isActive ? 2.2 : 1.75}
              />
              <span
                className={`text-[11px] leading-none whitespace-nowrap shrink-0 ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
