/**
 * Finds web addresses in plain text (a todo title, a note) so they can be shown as links and opened
 * with Cmd+click. Only `http(s)://…` and `www.…` count; anything else stays text. No markdown is
 * parsed here: the panel shows plain text, and the docs editor has its own link handling.
 */

/** A run of text, or a link with the text as written and the address it opens. */
export type TextPart = { kind: 'text'; text: string } | { kind: 'link'; text: string; url: string };

// A candidate starts at a word boundary and runs until whitespace or a character that cannot be
// part of an address in prose (quotes and angle brackets).
const CANDIDATE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
// Punctuation that usually ends a sentence rather than the address.
const TRAILING = /[.,;:!?…]+$/;

/** The longest addresses worth checking; anything longer is left as text. */
const MAX_URL = 2048;

/**
 * Cuts the punctuation a sentence put after an address, and a closing bracket that has no opening
 * one inside it ("(see https://a.b/x)" keeps the bracket out, "https://a.b/wiki/X_(y)" keeps it).
 */
function trimTrailing(raw: string): string {
  let text = raw;
  for (;;) {
    const before = text;
    text = text.replace(TRAILING, '');
    for (const [open, close] of [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ] as const) {
      if (text.endsWith(close) && count(text, open) < count(text, close)) text = text.slice(0, -1);
    }
    if (text === before) return text;
  }
}

function count(text: string, char: string): number {
  let n = 0;
  for (const c of text) if (c === char) n += 1;
  return n;
}

/** The address a link opens, or null when it is not a well-formed http(s) address with a host. */
export function webUrl(text: string): string | null {
  if (text.length > MAX_URL) return null;
  const raw = /^www\./i.test(text) ? `https://${text}` : text;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    // A host needs a dot ("www." alone, or "http://localhost" typed in a todo, is not a link).
    if (!url.hostname.includes('.') || url.hostname.endsWith('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Splits text into plain runs and links, in order; joining every part's text gives the input. */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(CANDIDATE)) {
    const start = match.index;
    const shown = trimTrailing(match[0]);
    const url = shown ? webUrl(shown) : null;
    if (!url) continue;
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) });
    parts.push({ kind: 'link', text: shown, url });
    last = start + shown.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/** The distinct addresses in some texts, in the order they first appear. */
export function linksIn(...texts: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const part of linkify(text)) if (part.kind === 'link') seen.add(part.url);
  }
  return [...seen];
}

/** A short form of an address for a menu: no scheme, no `www.`, no lone trailing slash, cut. */
export function linkLabel(url: string, max = 48): string {
  const short = url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
  return short.length > max ? `${short.slice(0, max - 1)}…` : short;
}
