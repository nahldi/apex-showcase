import type { ManagedBrowserRouteProfile, ManagedBrowserRouteStatus } from '../types';

export type BrowserRouteSummaryTone = 'direct' | 'active' | 'connecting' | 'blocked' | 'unavailable';

export interface BrowserRouteProfileSummary {
  label: string;
  activeCount: number;
  blockedCount: number;
  exceptionCount: number;
  defaultStatus: ManagedBrowserRouteStatus;
  tone: BrowserRouteSummaryTone;
}

export function summarizeBrowserRouteProfiles(
  profiles: Array<Pick<ManagedBrowserRouteProfile, 'profileId' | 'status'>>,
): BrowserRouteProfileSummary {
  const defaultStatus = profiles.find((profile) => profile.profileId === 'default-shared')?.status ?? 'direct';
  const scoped = profiles.filter((profile) => profile.profileId !== 'default-shared');
  const activeCount = scoped.filter((profile) => profile.status === 'active').length;
  const blockedCount = scoped.filter((profile) => profile.status === 'blocked' || profile.status === 'provider_unavailable').length;
  const transitionCount = scoped.filter((profile) => profile.status === 'connecting' || profile.status === 'verifying').length;
  const exceptionCount = activeCount + blockedCount + transitionCount;
  const parts: string[] = [];
  if (activeCount) parts.push(`${activeCount} routed`);
  if (blockedCount) parts.push(`${blockedCount} blocked`);
  if (transitionCount) parts.push(`${transitionCount} connecting`);
  const defaultLabel: Record<ManagedBrowserRouteStatus, string> = {
    direct: 'Direct', connecting: 'Connecting', verifying: 'Verifying', active: 'Active',
    blocked: 'Blocked', provider_unavailable: 'Unavailable',
  };
  const tone: BrowserRouteSummaryTone = blockedCount || defaultStatus === 'blocked' || defaultStatus === 'provider_unavailable'
    ? 'blocked'
    : activeCount || defaultStatus === 'active'
      ? 'active'
      : transitionCount || defaultStatus === 'connecting' || defaultStatus === 'verifying'
        ? 'connecting'
        : 'direct';
  return { label: parts.length ? parts.join(', ') : defaultLabel[defaultStatus], activeCount, blockedCount, exceptionCount, defaultStatus, tone };
}

const BROWSER_ACTION_NAMES = Object.freeze({
  back: 'Back', forward: 'Forward', reload: 'Reload', stop: 'Stop loading', home: 'Home', 'new-tab': 'New tab', bookmark: 'Bookmark',
  downloads: 'Downloads', extensions: 'Extensions', route: 'Browser VPN and routes', 'close-tab': 'Close tab',
});

export function browserActionAccessibleName(action: keyof typeof BROWSER_ACTION_NAMES): string {
  return BROWSER_ACTION_NAMES[action];
}
