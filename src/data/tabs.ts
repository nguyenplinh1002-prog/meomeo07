import type { TabDefinition } from '../shared/rules/types';

export const APP_TABS: readonly TabDefinition[] = [
  { id: 'home', label: 'Home', screenTitle: 'Home' },
  { id: 'activities', label: 'Activities', screenTitle: 'Activities' },
  { id: 'career', label: 'Career', screenTitle: 'Career' },
  { id: 'social', label: 'Social', screenTitle: 'Social' },
  { id: 'story', label: 'Story', screenTitle: 'Story' },
] as const;
