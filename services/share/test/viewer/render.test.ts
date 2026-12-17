import { describe, expect, it } from 'vitest';
import { parsePayload, renderMarkdown } from '../../viewer/render';
import { stringsFor } from '../../viewer/strings';

describe('parsePayload', () => {
  const good = { v: 1, kind: 'note', title: 'T', markdown: '# x', sharedAt: 1 };

  it('reads a payload', () => {
    expect(parsePayload(JSON.stringify(good))).toEqual(good);
    expect(parsePayload(JSON.stringify({ ...good, kind: 'doc' }))?.kind).toBe('doc');
  });

  it.each([
    ['not json', 'nope'],
    ['an array', '[]'],
    ['null', 'null'],
    ['a newer version', JSON.stringify({ ...good, v: 2 })],
    ['an unknown kind', JSON.stringify({ ...good, kind: 'photo' })],
    ['a missing title', JSON.stringify({ ...good, title: undefined })],
    ['a numeric markdown', JSON.stringify({ ...good, markdown: 3 })],
    ['a missing date', JSON.stringify({ ...good, sharedAt: undefined })],
  ])('refuses %s', (_name, text) => {
    expect(parsePayload(text)).toBeNull();
  });
});

describe('renderMarkdown', () => {
  it('renders ordinary markdown', () => {
    const html = renderMarkdown(
      '# Title\n\nSome **bold**, `code` and a [link](https://example.com).\n\n- one\n- two\n',
    );
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('renders tables and code blocks', () => {
    const html = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet x = 1;\n```\n');
    expect(html).toContain('<table>');
    expect(html).toContain('<pre>');
  });

  // Hostile input: none of it may become something that runs or that fetches.
  const hostile = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg onload=alert(1)></svg>',
    '<iframe src="https://evil.example"></iframe>',
    '<a href="javascript:alert(1)">x</a>',
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    '[x](vbscript:msgbox(1))',
    '<style>@import "https://evil.example/x.css";</style>',
    '<form action="https://evil.example"><button>go</button></form>',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<base href="https://evil.example/">',
    '<link rel="stylesheet" href="https://evil.example/x.css">',
    '<div style="background:url(https://evil.example/x)">x</div>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<object data="https://evil.example"></object>',
    '<details open ontoggle=alert(1)>x</details>',
    '![tracker](https://evil.example/pixel.gif)',
    '![x](data:image/png;base64,AAAA)',
  ];

  it.each(hostile)('neutralises %s', (source) => {
    const holder = document.createElement('div');
    holder.innerHTML = renderMarkdown(source);
    expect(
      holder.querySelector(
        'script, iframe, object, embed, style, form, button, link, meta, base, svg, math, img',
      ),
    ).toBeNull();
    for (const node of holder.querySelectorAll('*')) {
      for (const name of node.getAttributeNames()) {
        expect(name.startsWith('on')).toBe(false);
        expect(['style', 'src', 'srcset']).not.toContain(name);
      }
    }
    for (const link of holder.querySelectorAll('a[href]')) {
      expect(link.getAttribute('href')).toMatch(/^(https?:|mailto:)/i);
    }
  });

  it('shows a picture as its description, so it cannot be fetched', () => {
    const html = renderMarkdown('![a red kite](https://evil.example/kite.png)');
    expect(html).toContain('a red kite');
    expect(html).not.toContain('evil.example');
  });

  it('shows raw HTML as text, not as markup', () => {
    const html = renderMarkdown('<b onclick="x()">hi</b>');
    expect(html).not.toContain('<b');
    expect(html).toContain('&lt;b');
  });

  it('drops ids and names so nothing can take over the page', () => {
    const holder = document.createElement('div');
    holder.innerHTML = renderMarkdown('<a id="app" name="status">x</a>\n\n# Heading');
    expect(holder.querySelector('[id], [name]')).toBeNull();
  });

  it('keeps mail links and removes the rest of the address from other schemes', () => {
    expect(renderMarkdown('[me](mailto:a@example.com)')).toContain('href="mailto:a@example.com"');
    expect(renderMarkdown('[call](tel:123)')).not.toContain('href');
  });
});

describe('stringsFor', () => {
  it('speaks Indonesian to Indonesian browsers and English to all others', () => {
    expect(stringsFor('id').goneTitle).toBe('Tautan ini tidak aktif lagi');
    expect(stringsFor('id-ID').goneTitle).toBe('Tautan ini tidak aktif lagi');
    expect(stringsFor('en-US').goneTitle).toBe('This link is no longer active');
    expect(stringsFor('de').goneTitle).toBe('This link is no longer active');
    expect(stringsFor(undefined).goneTitle).toBe('This link is no longer active');
    // `idiom` is not Indonesian.
    expect(stringsFor('idx').goneTitle).toBe('This link is no longer active');
  });

  it('has the same keys in both languages', () => {
    expect(Object.keys(stringsFor('id')).sort()).toEqual(Object.keys(stringsFor('en')).sort());
  });
});
