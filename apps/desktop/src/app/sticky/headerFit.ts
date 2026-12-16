/** Width of one icon button of the header, and the gap in front of it. */
export const ACTION_SLOT = 28 + 4;

/**
 * How many of the header's actions fit next to each other in `room` pixels, out of `total`. When
 * they do not all fit, one slot goes to the "more" button that holds the rest. A room that is not
 * known yet (0 or less, before the first measure) shows them all, as the wide panel did.
 */
export function visibleActions(room: number, total: number): number {
  if (room <= 0) return total;
  const slots = Math.floor(room / ACTION_SLOT);
  if (slots >= total) return total;
  return Math.max(0, slots - 1);
}
