/**
 * Secret text in a note (D-200): the text holds `{{secret:<id>}}` and never the value. It is a secret only when the id is
 * one of the note's own; the same words typed by hand are text. The rules are those of `domain/secrets.rs`.
 */

/** What stands where a secret does not come along. */
export const DOTS = '••••••';

const REFERENCE = /\{\{secret:([0-9A-Za-z]{1,64})\}\}/g;

export interface Reference {
  id: string;
  from: number;
  to: number;
}

export const reference = (id: string) => `{{secret:${id}}}`;

export function referencesIn(text: string, known: ReadonlySet<string>): Reference[] {
  if (known.size === 0) return [];
  return [...text.matchAll(REFERENCE)].flatMap((match) => {
    const id = match[1] ?? '';
    return known.has(id) ? [{ id, from: match.index, to: match.index + match[0].length }] : [];
  });
}

/** The text with dots for each of the note's secrets. */
export function withoutSecrets(text: string, ids: Iterable<string>): string {
  const known = new Set(ids);
  if (known.size === 0) return text;
  return text.replace(REFERENCE, (whole, id: string) => (known.has(id) ? DOTS : whole));
}
