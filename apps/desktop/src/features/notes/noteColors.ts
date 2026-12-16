import type { NoteColor } from '@/lib/ipc/data';

/** The paper colours a note can have, in menu order: plain first, then the eight of DESIGN.md. */
export const NOTE_COLORS: readonly NoteColor[] = [
  'none',
  'sage',
  'butter',
  'lilac',
  'peach',
  'sky',
  'rose',
  'teal',
  'stone',
];

/**
 * The background of a note in a colour, or none (the card's own). The Space pill tints are used, so
 * there are no new tokens; in Ink they are see-through, so they are laid over the card colour.
 */
export function noteBackground(color: NoteColor): string | undefined {
  if (color === 'none') return undefined;
  const tint = `var(--pill-${color}-bg)`;
  return `linear-gradient(${tint}, ${tint}), var(--bg-card)`;
}
