export type TabId = 'home' | 'activities' | 'career' | 'social' | 'story';

export interface HudSnapshot {
  ap: number;
  maxAp: number;
  cash: number;
  stress: number;
}

export interface TabDefinition {
  id: TabId;
  label: string;
  screenTitle: string;
}
