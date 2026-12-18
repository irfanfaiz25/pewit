// What the page does to the rendered article after it is sanitized (D-078, Phase 12A). Everything here works on the
// DOM that DOMPurify already cleaned, and only adds things this file makes itself: ids, classes and handlers. The
// author's own `id`, `name` and `style` never come through (they could shadow the page's elements), so the page
// makes its own.

/** What the page says in the places it adds words. */
export interface EnhanceStrings {
  /** The tooltip of a link that goes to a file that was not shared. */
  notShared: string;
  /** The name of a table's scrolling region. */
  table: string;
}

/** A prefix that no element of the page itself uses, so a heading can never take its place. */
const ID_PREFIX = 'h-';
/** A table with more rows than this scrolls inside its own box, with the header kept in view. */
export const TALL_TABLE_ROWS = 15;
/** A cell this short (an id, a status, a number) is never wrapped. */
const SHORT_CELL = 16;

/** GitHub's rules for the address of a heading: lower case, letters, numbers, `-` and `_`, spaces to `-`. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/gu, '-');
  return slug === '' ? 'section' : slug;
}

/** Gives every heading an id of the page's own and returns them by slug (the first one keeps the plain slug). */
function numberHeadings(root: ParentNode): Map<string, HTMLElement> {
  const seen = new Map<string, number>();
  const found = new Map<string, HTMLElement>();
  for (const heading of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
    const base = slugify(heading.textContent ?? '');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const slug = count === 0 ? base : `${base}-${count}`;
    heading.id = ID_PREFIX + slug;
    heading.tabIndex = -1;
    found.set(slug, heading);
  }
  return found;
}

function readFragment(href: string): string {
  try {
    return slugify(decodeURIComponent(href.slice(1)));
  } catch {
    return '';
  }
}

/**
 * Links to a heading of the same doc (`[MOB-008](#mob-008)`) scroll to it. The click never changes the address:
 * the fragment of this page holds the key, and a changed fragment would break a reload and a copy of the address.
 * A link with a fragment that matches no heading becomes plain text.
 */
function wireAnchors(
  root: ParentNode,
  headings: Map<string, HTMLElement>,
  strings: EnhanceStrings,
) {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    const slug = readFragment(link.getAttribute('href') ?? '');
    const target = headings.get(slug);
    if (target === undefined) {
      unlink(link, strings);
      continue;
    }
    // The address of this very page (key included), so "copy link address" still gives a working link.
    link.href = location.href.split('#')[0] + location.hash;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      target.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      target.focus({ preventScroll: true });
    });
  }
}

/** Turns a link into plain, muted text that says why it goes nowhere. */
function unlink(link: HTMLElement, strings: EnhanceStrings): void {
  const text = document.createElement('span');
  text.className = 'unlinked';
  text.title = strings.notShared;
  text.append(...link.childNodes);
  link.replaceWith(text);
}

/**
 * Links with no address left after sanitizing point at another file of the author's (`other-doc.md`) or are not
 * allowed (`javascript:`); either way the reader gets text, not a link that does nothing.
 */
function muteDeadLinks(root: ParentNode, strings: EnhanceStrings): void {
  for (const link of root.querySelectorAll<HTMLElement>('a:not([href])')) unlink(link, strings);
}

/** Puts each table in a box that scrolls on its own, wider than the text when the screen allows. */
function wrapTables(root: ParentNode, strings: EnhanceStrings): void {
  for (const table of root.querySelectorAll('table')) {
    for (const cell of table.querySelectorAll('th, td')) {
      const text = (cell.textContent ?? '').trim();
      if (text.length <= SHORT_CELL) cell.classList.add('short');
    }
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    // A keyboard can only scroll what it can focus.
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', strings.table);
    if (table.querySelectorAll('tbody tr').length > TALL_TABLE_ROWS) wrap.classList.add('tall');
    table.replaceWith(wrap);
    wrap.append(table);
  }
}

/** All of it, in the order it needs. */
export function enhanceArticle(root: ParentNode, strings: EnhanceStrings): void {
  muteDeadLinks(root, strings);
  wireAnchors(root, numberHeadings(root), strings);
  wrapTables(root, strings);
}
