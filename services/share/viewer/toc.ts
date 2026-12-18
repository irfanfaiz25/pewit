// "On this page" (Phase 12B): a list of the headings of the doc. On a wide screen it sits beside the text and
// follows the reader; on a narrow one it is a closed disclosure above the text. It is made from the headings the
// page already numbered (`enhance.ts`), so its links are the page's own.

import { bindJump } from './enhance';

/** Fewer headings than this and a list of them is only noise. */
export const MIN_HEADINGS = 3;
/** Deeper headings are left out; a list that long is no help. */
const MAX_LEVEL = 4;
/** The screen width from which the list sits beside the text; the CSS holds the same number. */
const WIDE = '(min-width: 64rem)';
/** A heading counts as "current" once its top has reached this far down the window. */
const READING_LINE = 96;

export interface TocOptions {
  /** The doc's title: a first-level heading that repeats it is not listed. */
  title: string;
  /** The name of the list. */
  label: string;
}

interface Entry {
  heading: HTMLElement;
  level: number;
}

function entries(root: ParentNode, title: string): Entry[] {
  const found: Entry[] = [];
  for (const heading of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4')) {
    if (!heading.id) continue;
    const level = Number(heading.tagName.slice(1));
    const text = (heading.textContent ?? '').trim();
    if (level > MAX_LEVEL || text === '') continue;
    if (level === 1 && text === title.trim()) continue;
    found.push({ heading, level });
  }
  return found;
}

/**
 * The heading the reader is at: the last one that has reached the reading line, or the first. At the very end of the
 * page the last sections may never reach the line (there is nothing left to scroll), so there it is the last heading
 * that is in view: otherwise a click on the last entry would never mark it.
 */
export function currentHeading(
  headings: HTMLElement[],
  view: { atBottom: boolean; height: number } = { atBottom: false, height: 0 },
): HTMLElement | undefined {
  let current = headings[0];
  for (const heading of headings) {
    const top = heading.getBoundingClientRect().top;
    if (top <= READING_LINE || (view.atBottom && top < view.height)) current = heading;
    else break;
  }
  return current;
}

/** True when the page is scrolled to its end (a pixel or two of slack for fractional scroll positions). */
function atBottom(): boolean {
  const root = document.documentElement;
  return window.scrollY + window.innerHeight >= root.scrollHeight - 2;
}

/** Builds the list for `root`, or returns null when the doc has too few headings to need one. */
export function buildToc(root: ParentNode, options: TocOptions): HTMLElement | null {
  const list = entries(root, options.title);
  if (list.length < MIN_HEADINGS) return null;
  const base = Math.min(...list.map((entry) => entry.level));

  const nav = document.createElement('nav');
  nav.className = 'toc';
  nav.setAttribute('aria-label', options.label);
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = options.label;
  const items = document.createElement('ul');

  const links = new Map<HTMLElement, HTMLAnchorElement>();
  for (const { heading, level } of list) {
    const item = document.createElement('li');
    item.className = `l${Math.min(level - base, 3)}`;
    const link = document.createElement('a');
    link.textContent = (heading.textContent ?? '').trim();
    bindJump(link, heading);
    item.append(link);
    items.append(item);
    links.set(heading, link);
  }
  details.append(summary, items);
  nav.append(details);

  // Beside the text the list is always open; above it, the reader opens it.
  const wide = window.matchMedia?.(WIDE);
  const sync = () => {
    if (!wide) return;
    details.open = wide.matches;
    // Its title is not a control there, so the keyboard skips it.
    summary.tabIndex = wide.matches ? -1 : 0;
  };
  sync();
  wide?.addEventListener?.('change', sync);
  details.addEventListener('toggle', () => {
    if (wide?.matches && !details.open) details.open = true;
  });

  const headings = list.map((entry) => entry.heading);
  let marked: HTMLAnchorElement | undefined;
  const mark = () => {
    const now = currentHeading(headings, { atBottom: atBottom(), height: window.innerHeight });
    const link = now ? links.get(now) : undefined;
    if (link === marked) return;
    marked?.removeAttribute('aria-current');
    link?.setAttribute('aria-current', 'location');
    marked = link;
  };
  let waiting = false;
  window.addEventListener(
    'scroll',
    () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        mark();
      });
    },
    { passive: true },
  );
  mark();
  return nav;
}
