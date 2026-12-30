import type { SpaceColor } from '@/lib/ipc/data';

/** The colour of a Space as a dot, beside words that say the rest. */
export const SpaceDot = ({ color }: { color: SpaceColor }) => (
  <span
    aria-hidden="true"
    className="h-2.5 w-2.5 shrink-0 rounded-full"
    style={{ background: `var(--pill-${color}-fg)` }}
  />
);
