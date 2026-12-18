import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enhanceArticle, slugify, TALL_TABLE_ROWS } from '../../viewer/enhance';
import { renderMarkdown } from '../../viewer/render';

const strings = {
  notShared: 'Not shared with this link',
  table: 'Table',
  copy: 'Copy',
  copyCode: 'Copy code',
  copied: 'Copied',
  copyFailed: 'Could not copy',
};

function article(markdown: string): HTMLElement {
  const root = document.createElement('article');
  root.innerHTML = renderMarkdown(markdown);
  document.body.replaceChildren(root);
  enhanceArticle(root, strings);
  return root;
}

beforeEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/d/abc#KEY');
});

describe('slugify', () => {
  it.each([
    ['MOB-008', 'mob-008'],
    ['What the app should do', 'what-the-app-should-do'],
    ['  Padded  ', 'padded'],
    ['Q&A: 100% (done)', 'qa-100-done'],
    ['snake_case stays', 'snake_case-stays'],
    ['Daftar isi — Pengujian', 'daftar-isi--pengujian'],
    ['Ünïcödé Ключ 日本語', 'ünïcödé-ключ-日本語'],
    ['***', 'section'],
    ['', 'section'],
  ])('turns %j into %j', (text, slug) => {
    expect(slugify(text)).toBe(slug);
  });
});

describe('headings and links to them', () => {
  it('gives every heading an id of the page’s own, with a prefix', () => {
    const root = article('# One\n\n## Two\n\n### Three\n');
    expect([...root.querySelectorAll('h1,h2,h3')].map((h) => h.id)).toEqual([
      'h-one',
      'h-two',
      'h-three',
    ]);
  });

  it('numbers repeated headings the way GitHub does', () => {
    const root = article('## Notes\n\n## Notes\n\n## Notes\n');
    expect([...root.querySelectorAll('h2')].map((h) => h.id)).toEqual([
      'h-notes',
      'h-notes-1',
      'h-notes-2',
    ]);
  });

  it('never lets the author’s own ids or names reach the page', () => {
    const root = article('<h1 id="app">x</h1>\n\n# Status\n');
    expect(document.getElementById('app')).toBeNull();
    expect(root.querySelector('h1')?.id).toBe('h-status');
  });

  it('scrolls to the heading and focuses it, without changing the address', () => {
    const root = article('[Go](#mob-008)\n\n## MOB-008\n\ntext\n');
    const link = root.querySelector('a') as HTMLAnchorElement;
    const heading = root.querySelector('h2') as HTMLElement;
    const scroll = vi.fn();
    heading.scrollIntoView = scroll;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(scroll).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(heading);
    // The fragment holds the key: it must still be there, untouched.
    expect(location.hash).toBe('#KEY');
  });

  it('keeps a link address that still opens this same doc, key included', () => {
    const root = article('[Go](#a)\n\n## A\n');
    expect((root.querySelector('a') as HTMLAnchorElement).href).toBe(location.href);
    expect(location.href).toContain('#KEY');
  });

  it('matches a link written with other capitals, accents or percent signs', () => {
    const root = article(
      '[x](#MOB-008) [y](#daftar%20isi) [z](#nope)\n\n## mob-008\n\n## Daftar isi\n',
    );
    const links = [...root.querySelectorAll('a')];
    expect(links).toHaveLength(2);
    expect(root.querySelector('.unlinked')?.textContent).toBe('z');
  });

  it('turns a link to a heading that is not there into plain text', () => {
    const root = article('See [the part](#missing).\n');
    expect(root.querySelector('a')).toBeNull();
    const text = root.querySelector('.unlinked') as HTMLElement;
    expect(text.textContent).toBe('the part');
    expect(text.title).toBe('Not shared with this link');
  });

  it('survives a broken percent escape', () => {
    const root = article('[bad](#%E0%A4%A)\n\n## x\n');
    expect(root.querySelector('a')).toBeNull();
  });

  it('works in a doc with no headings at all', () => {
    const root = article('[a](#b) and text\n');
    expect(root.querySelector('a')).toBeNull();
    expect(root.textContent).toContain('a and text');
  });
});

describe('links to other files', () => {
  it('shows them as muted text that says why, with the code inside kept', () => {
    const root = article(
      'Reference: [`wifi-cart-api.md`](wifi-cart-api.md) and [x](./notes/x.md).\n',
    );
    expect(root.querySelector('a')).toBeNull();
    const mutes = [...root.querySelectorAll<HTMLElement>('.unlinked')];
    expect(mutes.map((node) => node.textContent)).toEqual(['wifi-cart-api.md', 'x']);
    expect(mutes[0]?.querySelector('code')).not.toBeNull();
    expect(mutes.every((node) => node.title === strings.notShared)).toBe(true);
  });

  it('never makes a link of an address that is not allowed, and keeps web and mail links', () => {
    const root = article(
      '[a](javascript:alert(1)) [d](data:text/html,x) [b](https://example.com) [c](mailto:me@example.com)\n',
    );
    expect([...root.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['b', 'c']);
    expect(root.innerHTML).not.toMatch(/href="(javascript|data):/i);
  });
});

describe('tables', () => {
  const table =
    '| ID | Change |\n| --- | --- |\n| MOB-008 | A longer description of the change |\n';

  it('puts a table in its own scrolling, focusable, named region', () => {
    const root = article(table);
    const wrap = root.querySelector('.table-wrap') as HTMLElement;
    expect(wrap.querySelector('table')).not.toBeNull();
    expect(wrap.getAttribute('role')).toBe('region');
    expect(wrap.getAttribute('aria-label')).toBe('Table');
    expect(wrap.tabIndex).toBe(0);
    expect(wrap.classList.contains('tall')).toBe(false);
  });

  it('keeps short cells (ids, statuses) from wrapping and lets long text wrap', () => {
    const root = article(table);
    const cells = [...root.querySelectorAll('td')];
    expect(cells[0]?.classList.contains('short')).toBe(true);
    expect(cells[1]?.classList.contains('short')).toBe(false);
  });

  it('keeps the header in view in a long table, and only then', () => {
    const rows = (n: number) =>
      '| A | B |\n| - | - |\n' +
      Array.from({ length: n }, (_, i) => `| ${i} | x |`).join('\n') +
      '\n';
    expect(article(rows(TALL_TABLE_ROWS)).querySelector('.table-wrap.tall')).toBeNull();
    expect(article(rows(TALL_TABLE_ROWS + 1)).querySelector('.table-wrap.tall')).not.toBeNull();
  });

  it('keeps the alignment of a column as a class, since styles are not allowed', () => {
    const html = renderMarkdown('| L | C | R |\n| :-- | :-: | --: |\n| a | b | c |\n');
    expect(html).not.toContain('style=');
    expect(html).toContain('class="al-center"');
    expect(html).toContain('class="al-right"');
    expect(html).toContain('class="al-left"');
  });

  it('handles several tables, an empty cell and a table with a link in it', () => {
    const root = article(
      `${table}\n${table}\n| x |\n| - |\n|   |\n\n| [t](#top) |\n| - |\n| y |\n\n# Top\n`,
    );
    expect(root.querySelectorAll('.table-wrap')).toHaveLength(4);
    expect(root.querySelector('.table-wrap a')).not.toBeNull();
  });

  it('does not wrap a table that is not there', () => {
    expect(article('Just text.\n').querySelector('.table-wrap')).toBeNull();
  });
});

describe('copy buttons', () => {
  const written: string[] = [];

  function withClipboard(writeText: (text: string) => Promise<void>) {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  }
  const settle = () => new Promise((done) => setTimeout(done, 0));

  beforeEach(() => {
    written.length = 0;
    vi.useRealTimers();
  });

  it('puts a named button on each code block, and makes the block reachable by keyboard', () => {
    const root = article('```js\none\n```\n\ntext\n\n```\ntwo\n```\n');
    const buttons = root.querySelectorAll('.code > button.copy');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Copy code');
    expect(buttons[0]?.textContent).toBe('Copy');
    expect(root.querySelector('.code > pre')?.getAttribute('tabindex')).toBe('0');
    expect((buttons[0] as HTMLButtonElement).type).toBe('button');
  });

  it('adds nothing to a doc without code, and leaves inline code alone', () => {
    const root = article('Some `inline` code.\n');
    expect(root.querySelector('.code')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
  });

  it('copies the text without its final newline, then says so and goes back', async () => {
    vi.useFakeTimers();
    withClipboard(async (text) => void written.push(text));
    const root = article('```\nline 1\nline 2\n```\n');
    const button = root.querySelector<HTMLButtonElement>('button.copy');
    button?.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual(['line 1\nline 2']);
    expect(button?.textContent).toBe('Copied');
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(2000);
    expect(button?.textContent).toBe('Copy');
    expect(root.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('copies markup as text, never as HTML', async () => {
    withClipboard(async (text) => void written.push(text));
    const root = article('```html\n<script>alert(1)</script>\n```\n');
    root.querySelector<HTMLButtonElement>('button.copy')?.click();
    await settle();
    expect(written).toEqual(['<script>alert(1)</script>']);
  });

  it('selects the code and says so when the browser refuses', async () => {
    withClipboard(async () => {
      throw new Error('denied');
    });
    const root = article('```\nsecret\n```\n');
    root.querySelector<HTMLButtonElement>('button.copy')?.click();
    await settle();
    expect(window.getSelection()?.toString()).toContain('secret');
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Could not copy');
    expect(root.querySelector('button.copy')?.textContent).toBe('Copy');
  });

  it('treats a missing clipboard (an insecure page) as a refusal', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    const root = article('```\nplain\n```\n');
    root.querySelector<HTMLButtonElement>('button.copy')?.click();
    await settle();
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Could not copy');
  });
});
