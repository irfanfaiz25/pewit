/** The groups of a changelog section that the card names. */
export type ChangeKind = 'added' | 'changed' | 'fixed';

export interface Change {
  kind: ChangeKind;
  /** A short lead, when the line starts with one ("Timer on the island: …"). */
  title: string | null;
  text: string;
}

const KINDS: Record<string, ChangeKind> = {
  added: 'added',
  changed: 'changed',
  fixed: 'fixed',
  security: 'fixed',
  removed: 'changed',
};
const TITLE_MAX = 48;

/** The text of a changelog line without its marks: it is shown as plain text, never as HTML. */
const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .trim();

/**
 * The changes in the notes of a release, which are its changelog section (`### Added`, `- …`).
 * Whatever else the release page appends (how to install) is left out. An empty list means the
 * notes are not in that form.
 */
export function parseReleaseNotes(notes: string | null): Change[] {
  const changes: Change[] = [];
  let kind: ChangeKind | null = null;
  for (const line of (notes ?? '').split('\n')) {
    const heading = /^###\s+(\w+)/.exec(line);
    if (heading) {
      kind = KINDS[(heading[1] ?? '').toLowerCase()] ?? null;
      continue;
    }
    const bullet = /^[-*]\s+(.+)/.exec(line);
    if (!bullet || !kind) continue;
    const full = plain(bullet[1] ?? '');
    const colon = full.indexOf(': ');
    const titled = colon > 0 && colon <= TITLE_MAX;
    changes.push({
      kind,
      title: titled ? full.slice(0, colon) : null,
      text: titled ? full.slice(colon + 2) : full,
    });
  }
  return changes;
}
