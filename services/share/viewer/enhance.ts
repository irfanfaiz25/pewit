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
  /** The visible name of the copy button, and the name a screen reader hears. */
  copy: string;
  copyCode: string;
  /** Said after a copy worked, and when it could not be done. */
  copied: string;
  copyFailed: string;
}

/** How long "Copied" stays on the button. */
const COPIED_MS = 2000;

/** A prefix that no element of the page itself uses, so a heading can never take its place. */
const ID_PREFIX = 'h-';
/** A table with more rows than this scrolls inside its own box, with the header kept in view. */
export const TALL_TABLE_ROWS = 15;
/** From this many columns a table is set smaller on paper, and smaller again. */
const WIDE_COLUMNS = 6;
const VERY_WIDE_COLUMNS = 9;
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
    bindJump(link, target);
  }
}

/** Where each link inside the page goes. Kept here and not on the link, so a doc can never set it. */
const jumps = new WeakMap<HTMLAnchorElement, HTMLElement>();

/** The heading a link made by `bindJump` goes to. */
export function jumpTarget(link: HTMLAnchorElement): HTMLElement | undefined {
  return jumps.get(link);
}

/**
 * Makes `link` scroll to `target` and move focus there. The address is that of this very page (key included), so
 * "copy link address" still gives a working link, and the click never changes it.
 */
export function bindJump(link: HTMLAnchorElement, target: HTMLElement): void {
  link.href = location.href.split('#')[0] + location.hash;
  // A link inside the page: print shows addresses of other links, never this one (it holds the key).
  link.classList.add('jump');
  jumps.set(link, target);
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    target.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  });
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
    // Paper has one width: a table of many columns is set smaller there (viewer.css, print).
    const columns = table.rows[0]?.cells.length ?? 0;
    if (columns >= VERY_WIDE_COLUMNS) wrap.classList.add('very-wide');
    else if (columns >= WIDE_COLUMNS) wrap.classList.add('wide');
    table.replaceWith(wrap);
    wrap.append(table);
  }
}

/** Selects the words of `node`, so a copy by hand is one key away. */
function select(node: Node): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * A button on every code block that copies its text. Where the browser refuses (an insecure page, no permission),
 * the code is selected instead and the reader is told. The result is spoken through a status region.
 */
function addCopyButtons(root: ParentNode, strings: EnhanceStrings): void {
  for (const pre of root.querySelectorAll('pre')) {
    const wrap = document.createElement('div');
    wrap.className = 'code';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy';
    button.textContent = strings.copy;
    button.setAttribute('aria-label', strings.copyCode);
    const status = document.createElement('span');
    status.className = 'sr';
    status.setAttribute('role', 'status');
    // A keyboard can only scroll what it can focus.
    pre.tabIndex = 0;

    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', () => {
      const text = (pre.textContent ?? '').replace(/\n$/, '');
      clearTimeout(timer);
      // `navigator.clipboard` is missing on an insecure page: that is a refusal like any other.
      Promise.resolve()
        .then(() => navigator.clipboard.writeText(text))
        .then(
          () => {
            button.textContent = strings.copied;
            status.textContent = strings.copied;
            timer = setTimeout(() => {
              button.textContent = strings.copy;
              status.textContent = '';
            }, COPIED_MS);
          },
          () => {
            select(pre);
            status.textContent = strings.copyFailed;
          },
        );
    });

    pre.replaceWith(wrap);
    wrap.append(pre, button, status);
  }
}

/** All of it, in the order it needs. */
export function enhanceArticle(root: ParentNode, strings: EnhanceStrings): void {
  muteDeadLinks(root, strings);
  wireAnchors(root, numberHeadings(root), strings);
  wrapTables(root, strings);
  addCopyButtons(root, strings);
}
