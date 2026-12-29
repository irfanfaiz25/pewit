import type { CommandId } from './commandKeys';
import type { SlashItem } from './slash';

/** What was picked most in the `/` menu comes first (21C). Counted on this Mac only, in the page's own storage. */
const KEY = 'pewit.slash.uses';

/** How many move to the front; the rest keeps its order, so the list stays the one people know. */
const FRONT = 3;

type Uses = Partial<Record<CommandId, number>>;

export function slashUses(): Uses {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter(([, count]) => Number.isSafeInteger(count) && count > 0),
    ) as Uses;
  } catch {
    return {};
  }
}

export function countSlashUse(id: CommandId): void {
  const uses = slashUses();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...uses, [id]: (uses[id] ?? 0) + 1 }));
  } catch {
    // Without storage the menu keeps its usual order.
  }
}

export function mostUsedFirst(items: readonly SlashItem[], uses: Uses): SlashItem[] {
  const count = (item: SlashItem) => uses[item.id] ?? 0;
  const front = [...items]
    .sort((a, b) => count(b) - count(a))
    .filter((item) => count(item) > 0)
    .slice(0, FRONT);
  return [...front, ...items.filter((item) => !front.includes(item))];
}
