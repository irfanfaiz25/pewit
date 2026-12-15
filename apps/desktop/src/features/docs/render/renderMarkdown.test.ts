import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './renderMarkdown';

function parse(markdown: string) {
  const root = document.createElement('div');
  root.innerHTML = renderMarkdown(markdown);
  return root;
}

describe('renderMarkdown', () => {
  it('renders headings, emphasis, code, quotes and lists', () => {
    const root = parse(
      '# Title\n\nsome **bold** and *it* and `code`\n\n> quote\n\n- a\n- b\n\n1. one\n',
    );
    expect(root.querySelector('h1')?.textContent).toBe('Title');
    expect(root.querySelector('strong')?.textContent).toBe('bold');
    expect(root.querySelector('em')?.textContent).toBe('it');
    expect(root.querySelector('p code')?.textContent).toBe('code');
    expect(root.querySelector('blockquote')?.textContent?.trim()).toBe('quote');
    expect(root.querySelectorAll('ul li')).toHaveLength(2);
    expect(root.querySelectorAll('ol li')).toHaveLength(1);
  });

  it('renders GitHub tables with alignment, and strikethrough', () => {
    const root = parse('| a | b |\n|:--|--:|\n| 1 | 2 |\n\n~~gone~~');
    expect(root.querySelectorAll('thead th')).toHaveLength(2);
    expect(root.querySelectorAll('tbody td')).toHaveLength(2);
    expect(root.querySelector('s')?.textContent).toBe('gone');
  });

  it('renders task lists as checkboxes that cannot be changed', () => {
    const root = parse('- [ ] open\n- [x] done\n- [X] also\n- plain\n');
    const boxes = [...root.querySelectorAll('input')];
    expect(boxes.map((box) => box.hasAttribute('checked'))).toEqual([false, true, true]);
    expect(boxes.every((box) => box.hasAttribute('disabled'))).toBe(true);
    expect(root.querySelectorAll('li')[0]?.textContent?.trim()).toBe('open');
    expect(root.querySelectorAll('li.task-list-item')).toHaveLength(3);
  });

  it('turns bare web addresses into safe links', () => {
    const root = parse('see https://example.com/a and [site](https://example.org)');
    const links = [...root.querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.com/a',
      'https://example.org',
    ]);
    expect(links.every((link) => link.getAttribute('rel') === 'noopener noreferrer')).toBe(true);
  });

  it('shows raw HTML in the markdown as text, never as markup', () => {
    const root = parse(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<b onclick="x()">bold?</b>',
    );
    expect(root.querySelector('script, img, b')).toBeNull();
    expect(root.textContent).toContain('<script>alert(1)</script>');
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('never gives a link a dangerous address', () => {
    const root = parse(
      '[a](javascript:alert(1)) [b](JAVASCRIPT:alert(1)) [c](data:text/html,x) [d](file:///etc/passwd) [e](vbscript:x) [f](other.md) [g](https://ok.example)',
    );
    const hrefs = [...root.querySelectorAll('a[href]')].map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['https://ok.example']);
    expect(root.textContent).toContain('a');
  });

  it('shows a picture from the network as its description, and keeps an embedded one', () => {
    const root = parse(
      '![a chart](https://evil.example/pixel.png)\n\n![ok](data:image/png;base64,iVBORw0KGgo=)\n\n![svg](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)',
    );
    expect(root.querySelectorAll('img')).toHaveLength(1);
    expect(root.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png/);
    expect(root.textContent).toContain('a chart');
  });

  it('escapes code, so markup in a code block is only text', () => {
    const root = parse('```html\n<script>alert(1)</script>\n```\n\n`<b>x</b>`');
    expect(root.querySelector('script, b')).toBeNull();
    expect(root.querySelector('pre code')?.textContent).toContain('<script>alert(1)</script>');
  });

  it('is fine with empty text, odd text and very long lines', () => {
    expect(renderMarkdown('')).toBe('');
    expect(() => renderMarkdown('\u0000�\r\n\r\n|||\n[](\n![](')).not.toThrow();
    expect(parse(`${'word '.repeat(20_000)}`).textContent?.length).toBeGreaterThan(90_000);
  });

  it('keeps the words of a document in order', () => {
    const root = parse('# A\n\nfirst\n\n## B\n\nsecond\n');
    expect(root.textContent?.replace(/\s+/g, ' ').trim()).toBe('A first B second');
  });

  describe('anchors', () => {
    const doc =
      '| ID |\n|---|\n| [MOB-007](#mob-007-lite-packages-fup-and-unlimited-speed-datatier-dailyquota-fup) |\n\n## MOB-007: LITE packages, FUP and Unlimited speed (`dataTier`, `dailyQuota`, `fup`)\n\ntext\n';

    it('gives headings an id and keeps the link that names it, so the link has a target', () => {
      const root = parse(doc);
      const link = root.querySelector('a');
      const href = link?.getAttribute('href') ?? '';
      expect(href).toBe('#mob-007-lite-packages-fup-and-unlimited-speed-datatier-dailyquota-fup');
      expect(root.querySelector(`#user-content-${href.slice(1)}`)?.tagName).toBe('H2');
    });

    it('numbers repeated headings the way a link to them expects', () => {
      const root = parse('## Same\n\n## Same\n');
      expect([...root.querySelectorAll('h2')].map((h) => h.id)).toEqual([
        'user-content-same',
        'user-content-same-1',
      ]);
    });

    it('leaves a symbol-only heading without an id', () => {
      expect(parse('# ***\n').querySelector('h1')?.hasAttribute('id')).toBe(false);
    });

    it('can leave anchors out, for a copy that goes somewhere else', () => {
      const root = document.createElement('div');
      root.innerHTML = renderMarkdown(doc, { anchors: false });
      expect(root.querySelector('[id]')).toBeNull();
      expect(root.querySelector('a[href]')).toBeNull();
      expect(root.textContent).toContain('MOB-007');
    });

    it('cannot be used to take an id of the app, whatever the heading says', () => {
      const root = parse('# root\n\n# location\n\n# user-content-x\n');
      expect([...root.querySelectorAll('h1')].map((h) => h.id)).toEqual([
        'user-content-root',
        'user-content-location',
        'user-content-user-content-x',
      ]);
    });
  });
});
