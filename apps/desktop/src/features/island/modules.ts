import type { IconName } from '@/components/ui/Icon';
import type { IslandModules } from '@/lib/ipc/islandModules';

/**
 * The island's modules (D-116): the tabs of the notch panel. Each is its id, its icon and the key of its
 * name. Adding a tab is one row here (and its content in the panel); the tab row, the order and the
 * settings are built from this list, so nothing else lists tabs.
 *
 * `locked` tabs always show and stay first: Home is the front door (D-100).
 */
export const MODULES = [
  { id: 'home', icon: 'home', titleKey: 'notch.tabs.home', locked: true },
  { id: 'todos', icon: 'listChecks', titleKey: 'notch.tabs.todos', locked: false },
  { id: 'notes', icon: 'edit', titleKey: 'notch.tabs.notes', locked: false },
  { id: 'docs', icon: 'doc', titleKey: 'notch.tabs.docs', locked: false },
  { id: 'checkin', icon: 'message', titleKey: 'notch.tabs.checkin', locked: false },
  // In the row from the first finding on.
  { id: 'findings', icon: 'camera', titleKey: 'notch.tabs.findings', locked: false },
  { id: 'code', icon: 'bot', titleKey: 'notch.tabs.code', locked: false },
  { id: 'timer', icon: 'timer', titleKey: 'notch.tabs.timer', locked: false },
  // In the row only while they are on and a city is chosen (Settings, Prayer times).
  { id: 'prayer', icon: 'moon', titleKey: 'notch.tabs.prayer', locked: false },
  // In the row only while the module is on (Settings, Music).
  { id: 'music', icon: 'music', titleKey: 'notch.tabs.music', locked: false },
] as const satisfies readonly ModuleDef[];

export interface ModuleDef {
  id: string;
  icon: IconName;
  titleKey: string;
  locked: boolean;
}

export type ModuleId = (typeof MODULES)[number]['id'];

/** A module as the settings list shows it: where it is, and whether the panel shows it. */
export interface ModuleRow {
  module: (typeof MODULES)[number];
  visible: boolean;
}

/** Every module in the person's order, with whether it shows. Locked ones come first and always show. */
export function moduleRows(pref: IslandModules): ModuleRow[] {
  const known = new Map<string, (typeof MODULES)[number]>(MODULES.map((m) => [m.id, m]));
  const chosen = pref.order.flatMap((id) => {
    const module = known.get(id);
    return module && !module.locked ? [module] : [];
  });
  const rest = MODULES.filter((m) => !m.locked && !chosen.includes(m));
  const hidden = new Set(pref.hidden);
  return [...MODULES.filter((m) => m.locked), ...chosen, ...rest].map((module) => ({
    module,
    visible: module.locked || !hidden.has(module.id),
  }));
}

/** The modules the panel shows, in order. Never empty: Home is always there. */
export function visibleModules(pref: IslandModules): (typeof MODULES)[number][] {
  return moduleRows(pref)
    .filter((row) => row.visible)
    .map((row) => row.module);
}

/** The choice as the rows now stand: the whole order written out, and the hidden ones. */
function toPref(rows: ModuleRow[]): IslandModules {
  return {
    order: rows.filter((row) => !row.module.locked).map((row) => row.module.id),
    hidden: rows.filter((row) => !row.visible && !row.module.locked).map((row) => row.module.id),
  };
}

/** The choice with `id` shown or hidden. A locked or unknown module changes nothing. */
export function setModuleVisible(pref: IslandModules, id: string, visible: boolean): IslandModules {
  return toPref(
    moduleRows(pref).map((row) =>
      row.module.id === id && !row.module.locked ? { ...row, visible } : row,
    ),
  );
}

/** The choice with `id` moved by `by` places (-1 earlier, 1 later), among the movable modules. */
export function moveModule(pref: IslandModules, id: string, by: -1 | 1): IslandModules {
  const rows = moduleRows(pref);
  const at = rows.findIndex((row) => row.module.id === id);
  const to = at + by;
  const target = rows[to];
  if (at < 0 || !target || rows[at]?.module.locked || target.module.locked) return pref;
  const next = [...rows];
  [next[at], next[to]] = [target, rows[at] as ModuleRow];
  return toPref(next);
}
