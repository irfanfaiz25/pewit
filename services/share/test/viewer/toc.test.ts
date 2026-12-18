import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enhanceArticle } from '../../viewer/enhance';
import { renderMarkdown } from '../../viewer/render';
import { buildToc, currentHeading, MIN_HEADINGS } from '../../viewer/toc';

const strings = {
  notShared: 'x',
  table: 'Table',
  copy: 'Copy',
  copyCode: 'Copy code',
  copied: 'Copied',
  copyFailed: 'Failed',
};
const options = { title: 'My doc', label: 'On this page' };

function page(markdown: string): HTMLElement {
  const root = document.createElement('article');
  root.innerHTML = renderMarkdown(markdown);
  document.body.replaceChildren(root);
  enhanceArticle(root, strings);
  return root;
}

/** A window of the given width class: `wide` answers the media query the list asks. */
function screen(wide: boolean) {
  const listeners: Array<() => void> = [];
  const query = {
    matches: wide,
    addEventListener: (_: string, run: () => void) => listeners.push(run),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return {
    resize(now: boolean) {
      query.matches = now;
      listeners.forEach((run) => run());
    },
  };
}

beforeEach(() => {
  history.replaceState(null, '', '/d/abc#KEY');
  screen(false);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('table of contents', () => {
  it('lists the headings, in order, as links with the page’s address', () => {
    const toc = buildToc(page('## One\n\n## Two\n\n### Three\n'), options);
    const links = [...(toc?.querySelectorAll('a') ?? [])];
    expect(links.map((a) => a.textContent)).toEqual(['One', 'Two', 'Three']);
    expect(links[0]?.classList.contains('jump')).toBe(true);
    expect(links[0]?.getAttribute('href')).toBe(`${location.href.split('#')[0]}#KEY`);
    expect(toc?.getAttribute('aria-label')).toBe('On this page');
    expect(toc?.querySelector('summary')?.textContent).toBe('On this page');
  });

  it(`is left out under ${MIN_HEADINGS} headings, with none, and for a plain paragraph`, () => {
    expect(buildToc(page('## One\n\n## Two\n'), options)).toBeNull();
    expect(buildToc(page('## One\n'), options)).toBeNull();
    expect(buildToc(page('Just words.\n'), options)).toBeNull();
    expect(buildToc(page(''), options)).toBeNull();
  });

  it('does not list the first-level heading that repeats the title', () => {
    expect(buildToc(page('# My doc\n\n## A\n\n## B\n'), options)).toBeNull();
    const toc = buildToc(page('# My doc\n\n## A\n\n## B\n\n## C\n'), options);
    expect([...(toc?.querySelectorAll('a') ?? [])].map((a) => a.textContent)).toEqual([
      'A',
      'B',
      'C',
    ]);
    // Another first-level heading is a real section.
    const other = buildToc(page('# Other\n\n## A\n\n## B\n'), options);
    expect(other?.querySelectorAll('a')).toHaveLength(3);
  });

  it('indents by depth from the shallowest level, and stops at the fourth', () => {
    const toc = buildToc(page('## A\n\n### B\n\n#### C\n\n##### D\n\n###### E\n'), options);
    const items = [...(toc?.querySelectorAll('li') ?? [])];
    expect(items.map((li) => li.className)).toEqual(['l0', 'l1', 'l2']);
  });

  it('shows the words of a heading as text, never as markup', () => {
    const toc = buildToc(page('## <b>x</b> & `code`\n\n## B\n\n## C\n'), options);
    const first = toc?.querySelector('a');
    expect(first?.textContent).toBe('<b>x</b> & code');
    expect(first?.querySelector('b')).toBeNull();
  });

  it('skips a heading with no words', () => {
    const toc = buildToc(page('## A\n\n## \n\n## B\n\n## C\n'), options);
    expect(toc?.querySelectorAll('a')).toHaveLength(3);
  });

  it('scrolls to the heading and focuses it, without changing the address', () => {
    const root = page('## One\n\n## Two\n\n## Three\n');
    const toc = buildToc(root, options);
    const target = root.querySelector<HTMLElement>('#h-two');
    const scroll = vi.fn();
    if (target) target.scrollIntoView = scroll;
    const before = location.href;
    toc?.querySelectorAll('a')[1]?.click();
    expect(scroll).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    expect(location.href).toBe(before);
  });

  it('is open beside the text and follows the screen as it changes', () => {
    const wide = screen(true);
    const toc = buildToc(page('## A\n\n## B\n\n## C\n'), options);
    const details = toc?.querySelector('details');
    expect(details?.open).toBe(true);
    wide.resize(false);
    expect(details?.open).toBe(false);
    wide.resize(true);
    expect(details?.open).toBe(true);
  });

  it('cannot be closed beside the text, and its title is skipped by the keyboard', () => {
    const wide = screen(true);
    const toc = buildToc(page('## A\n\n## B\n\n## C\n'), options);
    const details = toc?.querySelector('details');
    const summary = toc?.querySelector('summary');
    expect(summary?.tabIndex).toBe(-1);
    if (details) details.open = false;
    details?.dispatchEvent(new Event('toggle'));
    expect(details?.open).toBe(true);
    wide.resize(false);
    expect(summary?.tabIndex).toBe(0);
  });

  it('starts closed on a narrow screen', () => {
    const toc = buildToc(page('## A\n\n## B\n\n## C\n'), options);
    expect(toc?.querySelector('details')?.open).toBe(false);
  });

  it('works where the browser has no matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(() => buildToc(page('## A\n\n## B\n\n## C\n'), options)).not.toThrow();
  });
});

describe('the current section', () => {
  function stubTops(root: HTMLElement, tops: Record<string, number>) {
    for (const [id, top] of Object.entries(tops)) {
      const heading = root.querySelector(`#h-${id}`);
      if (heading) heading.getBoundingClientRect = () => ({ top }) as DOMRect;
    }
  }

  it('is the last heading that has reached the reading line, or the first', () => {
    const root = page('## A\n\n## B\n\n## C\n');
    const headings = [...root.querySelectorAll<HTMLElement>('h2')];
    stubTops(root, { a: 400, b: 900, c: 1400 });
    expect(currentHeading(headings)?.id).toBe('h-a');
    stubTops(root, { a: -300, b: 50, c: 700 });
    expect(currentHeading(headings)?.id).toBe('h-b');
    stubTops(root, { a: -900, b: -500, c: -10 });
    expect(currentHeading(headings)?.id).toBe('h-c');
    expect(currentHeading([])).toBeUndefined();
  });

  it('at the end of the page marks the last heading that is in view, even if it never reached the line', () => {
    const root = page('## A\n\n## B\n\n## C\n');
    const headings = [...root.querySelectorAll<HTMLElement>('h2')];
    stubTops(root, { a: -200, b: 150, c: 300 });
    expect(currentHeading(headings)?.id).toBe('h-a');
    expect(currentHeading(headings, { atBottom: true, height: 500 })?.id).toBe('h-c');
    // A heading below the window is not in view, even at the end.
    stubTops(root, { a: -200, b: 150, c: 900 });
    expect(currentHeading(headings, { atBottom: true, height: 500 })?.id).toBe('h-b');
  });

  it('marks one link as current, and moves the mark as the page scrolls', () => {
    // A long page that is not at its end (jsdom has no layout, so it would otherwise count as "at the end").
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(10_000);
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run();
      return 1;
    });
    const root = page('## A\n\n## B\n\n## C\n');
    stubTops(root, { a: 10, b: 600, c: 1200 });
    const toc = buildToc(root, options);
    const current = () =>
      [...(toc?.querySelectorAll('[aria-current]') ?? [])].map((a) => a.textContent);
    expect(current()).toEqual(['A']);
    stubTops(root, { a: -700, b: -100, c: 500 });
    window.dispatchEvent(new Event('scroll'));
    expect(current()).toEqual(['B']);
    stubTops(root, { a: -1500, b: -900, c: 20 });
    window.dispatchEvent(new Event('scroll'));
    expect(current()).toEqual(['C']);
  });
});
