import type { TabId } from './types';

export const TAB_ORDER: readonly TabId[] = [
  'home',
  'activities',
  'career',
  'social',
  'story',
] as const;

export const DEFAULT_TAB: TabId = 'home';

export function isValidTabId(value: string): value is TabId {
  return (TAB_ORDER as readonly string[]).includes(value);
}

export function resolveTabId(candidate: string | null | undefined): TabId {
  if (candidate && isValidTabId(candidate)) {
    return candidate;
  }
  return DEFAULT_TAB;
}
