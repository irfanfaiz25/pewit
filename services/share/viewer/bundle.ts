// A link that carries several docs (Phase 13D, D-090): the doc that was shared and the docs it links to. The
// reader moves between them inside the page. Which one is open is kept in a `?doc=N` query, which holds no
// secret (the key stays in the #fragment, which every address here keeps). `?doc=0`, or none, is the first doc.

/** The most docs a link carries, the first included. Pewit stops at the same number. */
export const MAX_DOCS = 20;

/** The doc a query asks for, or 0 when it asks for none or for one the link does not carry. */
export function docFromSearch(search: string, count: number): number {
  const raw = new URLSearchParams(search).get('doc');
  if (raw === null || !/^\d{1,2}$/.test(raw)) return 0;
  const position = Number(raw);
  return position < count ? position : 0;
}

/** The address of doc `position` on this page, key included, so it can be copied, opened in a new tab or reloaded. */
export function docAddress(location: { pathname: string; hash: string }, position: number): string {
  return `${location.pathname}${position === 0 ? '' : `?doc=${position}`}${location.hash}`;
}

/** Whether `href` is a link to another doc of the bundle, and which one. */
export function bundleTarget(href: string | null): number | null {
  const match = /^\?doc=(\d{1,2})$/.exec(href ?? '');
  return match?.[1] === undefined ? null : Number(match[1]);
}

export interface BundleStrings {
  /** The name of the list of docs. */
  bundle: string;
  notShared: string;
}

/**
 * Turns the links to other docs of the bundle into working links that switch doc in place, and the ones that name a
 * doc the link does not carry into plain, muted text.
 */
export function wireBundleLinks(
  root: ParentNode,
  count: number,
  where: { pathname: string; hash: string },
  go: (position: number) => void,
  strings: BundleStrings,
): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href^="?doc="]')) {
    const position = bundleTarget(link.getAttribute('href'));
    if (position === null || position >= count) {
      const text = document.createElement('span');
      text.className = 'unlinked';
      text.title = strings.notShared;
      text.append(...link.childNodes);
      link.replaceWith(text);
      continue;
    }
    link.href = docAddress(where, position);
    link.classList.add('bundle-link');
    link.addEventListener('click', (event) => {
      // A click with a modifier (new tab, new window) keeps the address it was given.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
        return;
      event.preventDefault();
      go(position);
    });
  }
}

/** The list of docs of the bundle, the open one marked and not a link. Null when there is only one doc. */
export function bundleNav(
  titles: string[],
  current: number,
  where: { pathname: string; hash: string },
  go: (position: number) => void,
  strings: BundleStrings,
): HTMLElement | null {
  if (titles.length < 2) return null;
  const nav = document.createElement('nav');
  nav.className = 'bundle';
  nav.setAttribute('aria-label', strings.bundle);
  const list = document.createElement('ol');
  titles.forEach((title, position) => {
    const item = document.createElement('li');
    const label = title.trim() === '' ? `${position + 1}` : title;
    if (position === current) {
      const here = document.createElement('span');
      here.setAttribute('aria-current', 'page');
      here.textContent = label;
      item.append(here);
    } else {
      const link = document.createElement('a');
      link.href = docAddress(where, position);
      link.textContent = label;
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
          return;
        event.preventDefault();
        go(position);
      });
      item.append(link);
    }
    list.append(item);
  });
  nav.append(list);
  return nav;
}
