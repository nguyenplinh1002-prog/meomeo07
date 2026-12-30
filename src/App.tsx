import { useState } from 'react';
import { AppShell } from './components/AppShell';
import { MOCK_PLAYER_HUD } from './data/mockPlayerState';
import { APP_TABS } from './data/tabs';
import {
  ActivitiesScreen,
  CareerScreen,
  HomeScreen,
  SocialScreen,
  StoryScreen,
} from './screens';
import { DEFAULT_TAB } from './shared/rules/navigationRules';
import type { TabId } from './shared/rules/types';

function renderScreen(activeTab: TabId) {
  switch (activeTab) {
    case 'home':
      return <HomeScreen />;
    case 'activities':
      return <ActivitiesScreen />;
    case 'career':
      return <CareerScreen />;
    case 'social':
      return <SocialScreen />;
    case 'story':
      return <StoryScreen />;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>(DEFAULT_TAB);

  return (
    <AppShell
      hud={MOCK_PLAYER_HUD}
      tabs={APP_TABS}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
    >
      {renderScreen(activeTab)}
    </AppShell>
  );
}
