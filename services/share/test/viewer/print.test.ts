import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindJump } from '../../viewer/enhance';
import { guardPrint, printPage, withoutKey } from '../../viewer/print';

const KEY = 'k'.repeat(43);
const ADDRESS = `/d/abc?doc=1#${KEY}`;

/** A page with a link of each kind: to a heading, to another doc of the link, and to another site. */
function page() {
  document.body.innerHTML =
    '<h2 id="h-details">Details</h2><a id="jump">x</a>' +
    `<a id="doc" href="/d/abc?doc=2#${KEY}">y</a><a id="out" href="https://example.com/#part">z</a>`;
  bindJump(link('jump'), document.getElementById('h-details') as HTMLElement);
}
const link = (id: string) => document.getElementById(id) as HTMLAnchorElement;
const here = () => location.pathname + location.search + location.hash;

beforeEach(() => {
  history.replaceState(null, '', ADDRESS);
  page();
});

describe('the key on paper', () => {
  it('leaves the address and every link while printing, and all of it comes back', () => {
    const before = document.body.innerHTML;
    const restore = withoutKey(document);
    expect(location.href).not.toContain(KEY);
    expect(here()).toBe('/d/abc?doc=1');
    expect(document.body.innerHTML).not.toContain(KEY);
    // A link to a heading works inside the PDF; one to another doc has no address there.
    expect(link('jump').getAttribute('href')).toBe('#h-details');
    expect(link('doc').hasAttribute('href')).toBe(false);
    expect(link('out').getAttribute('href')).toBe('https://example.com/#part');
    restore();
    expect(here()).toBe(ADDRESS);
    expect(document.body.innerHTML).toBe(before);
  });

  it('changes nothing on a page without a key', () => {
    history.replaceState(null, '', '/d/abc');
    const before = document.body.innerHTML;
    withoutKey(document)();
    expect(here()).toBe('/d/abc');
    expect(document.body.innerHTML).toBe(before);
  });

  it('is kept off however the reader prints, also when the browser says it twice', () => {
    guardPrint();
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('beforeprint'));
    expect(location.hash).toBe('');
    window.dispatchEvent(new Event('afterprint'));
    expect(here()).toBe(ADDRESS);
    // A browser that never says it is done: the reader coming back is enough.
    for (const back of ['focus', 'pointerdown']) {
      window.dispatchEvent(new Event('beforeprint'));
      expect(location.hash).toBe('');
      window.dispatchEvent(new Event(back));
      expect(here()).toBe(ADDRESS);
    }
  });
});

describe('the print window', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens, and says nothing more', () => {
    vi.stubGlobal('print', () => window.dispatchEvent(new Event('beforeprint')));
    const unavailable = vi.fn();
    printPage(unavailable);
    vi.runAllTimers();
    expect(unavailable).not.toHaveBeenCalled();
  });

  it.each([
    ['does nothing', () => undefined],
    [
      'throws',
      () => {
        throw new Error('no');
      },
    ],
    ['is missing', undefined],
  ])('tells the reader when it %s', (_name, print) => {
    vi.stubGlobal('print', print);
    const unavailable = vi.fn();
    printPage(unavailable);
    vi.runAllTimers();
    expect(unavailable).toHaveBeenCalledOnce();
  });
});
