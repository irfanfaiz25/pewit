import type { IconName } from '@/components/ui/Icon';

/** The sections of Settings, in the order of the sidebar. Add a section here and nowhere else. */
export const SETTINGS_SECTIONS = [
  { id: 'general', group: 'app', icon: 'settings' },
  { id: 'notch', group: 'app', icon: 'notch' },
  { id: 'shortcuts', group: 'app', icon: 'keyboard' },
  { id: 'checkin', group: 'app', icon: 'listChecks' },
  { id: 'prayer', group: 'app', icon: 'moon' },
  { id: 'music', group: 'app', icon: 'music' },
  { id: 'data', group: 'data', icon: 'database' },
  { id: 'sharing', group: 'data', icon: 'link' },
  { id: 'ai', group: 'data', icon: 'bot' },
  { id: 'usage', group: 'data', icon: 'chart' },
  { id: 'calendar', group: 'data', icon: 'calendar' },
  { id: 'about', group: 'about', icon: 'info' },
] as const satisfies readonly { id: string; group: string; icon: IconName }[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id'];
export type SettingsGroup = (typeof SETTINGS_SECTIONS)[number]['group'];

/** A section by its name, for a link from the notch. */
export function sectionOf(name: string | null): SettingsSection | null {
  return SETTINGS_SECTIONS.find((section) => section.id === name)?.id ?? null;
}

/** The groups in order. `about` has no heading. */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = ['app', 'data', 'about'];

/** Which sections match what was typed in the search: by name or by its keywords (lower case). */
export function matchSections(
  query: string,
  textOf: (id: SettingsSection) => string,
): readonly (typeof SETTINGS_SECTIONS)[number][] {
  const needle = query.trim().toLowerCase();
  if (!needle) return SETTINGS_SECTIONS;
  return SETTINGS_SECTIONS.filter((section) => textOf(section.id).toLowerCase().includes(needle));
}
