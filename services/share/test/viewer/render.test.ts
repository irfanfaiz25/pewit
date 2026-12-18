import { describe, expect, it } from 'vitest';
import { parsePayload, renderMarkdown } from '../../viewer/render';
import { stringsFor } from '../../viewer/strings';

describe('parsePayload', () => {
  const good = { v: 1, kind: 'note', title: 'T', markdown: '# x', sharedAt: 1 };

  it('reads a payload of one doc, with no other docs', () => {
    expect(parsePayload(JSON.stringify(good))).toEqual({ ...good, docs: [] });
    expect(parsePayload(JSON.stringify({ ...good, kind: 'doc' }))?.kind).toBe('doc');
    // A version 1 payload carries no docs, whatever else it says.
    expect(
      parsePayload(JSON.stringify({ ...good, docs: [{ id: '1', title: 'x', markdown: 'y' }] }))
        ?.docs,
    ).toEqual([]);
  });

  it('reads a payload with other docs (version 2)', () => {
    const bundle = {
      ...good,
      v: 2,
      kind: 'doc',
      docs: [
        { id: '1', title: 'A', markdown: 'a' },
        { id: '2', title: 'B', markdown: 'b' },
      ],
    };
    expect(parsePayload(JSON.stringify(bundle))?.docs).toEqual([
      { title: 'A', markdown: 'a' },
      { title: 'B', markdown: 'b' },
    ]);
    // Version 2 without a list is one doc.
    expect(parsePayload(JSON.stringify({ ...good, v: 2 }))?.docs).toEqual([]);
  });

  it('refuses a version 2 list that is not what Pewit makes', () => {
    const entry = (over: object) => ({ id: '1', title: 'A', markdown: 'a', ...over });
    const many = Array.from({ length: 20 }, (_, i) => entry({ id: String(i + 1) }));
    for (const docs of [
      'x',
      [null],
      [entry({ id: '2' })],
      [entry({ id: 1 })],
      [entry({ title: 3 })],
      [entry({ markdown: undefined })],
      [entry({}), entry({ id: '3' })],
      many,
    ]) {
      expect(parsePayload(JSON.stringify({ ...good, v: 2, docs }))).toBeNull();
    }
    // 19 more docs make 20 with the first: the most there can be.
    expect(
      parsePayload(JSON.stringify({ ...good, v: 2, docs: many.slice(0, 19) }))?.docs,
    ).toHaveLength(19);
  });

  it.each([
    ['not json', 'nope'],
    ['an array', '[]'],
    ['null', 'null'],
    ['a newer version', JSON.stringify({ ...good, v: 3 })],
    ['no version', JSON.stringify({ ...good, v: undefined })],
    ['an unknown kind', JSON.stringify({ ...good, kind: 'photo' })],
    ['a missing title', JSON.stringify({ ...good, title: undefined })],
    ['a numeric markdown', JSON.stringify({ ...good, markdown: 3 })],
    ['a missing date', JSON.stringify({ ...good, sharedAt: undefined })],
  ])('refuses %s', (_name, text) => {
    expect(parsePayload(text)).toBeNull();
  });
});

describe('links to other docs of a bundle', () => {
  it('keeps only the exact form `?doc=N`', () => {
    const html = renderMarkdown(
      '[a](?doc=1) [b](?doc=12) [c](?doc=1&x=2) [d](?doc=x) [e](?doc=123) [f](/d/x?doc=1) [g](other.md)',
    );
    expect(html).toContain('href="?doc=1"');
    expect(html).toContain('href="?doc=12"');
    for (const bad of ['?doc=1&', 'doc=x', '?doc=123', '/d/x', 'other.md']) {
      expect(html).not.toContain(`href="${bad}`);
    }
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

describe('markdown on the shared page', () => {
  describe('task lists', () => {
    const items = (html: string) => {
      const root = document.createElement('div');
      root.innerHTML = html;
      return root;
    };

    it('shows "[ ]" and "[x]" as boxes, with the state for a screen reader', () => {
      const root = items(renderMarkdown('- [ ] write\n- [x] ship\n- [X] test\n'));
      expect(root.querySelector('ul')?.className).toBe('tasks');
      expect(root.querySelectorAll('li.task')).toHaveLength(3);
      expect(root.querySelectorAll('.box.done')).toHaveLength(2);
      expect(root.querySelectorAll('.box:not(.done)')).toHaveLength(1);
      expect(root.querySelector('li.task')?.textContent).toBe('To do: write');
      expect(root.textContent).not.toContain('[ ]');
    });

    it('also understands "[]" and tasks with formatting, links and code', () => {
      const root = items(renderMarkdown('- [] a **bold** `code` [link](https://example.com)\n'));
      expect(root.querySelectorAll('.box')).toHaveLength(1);
      expect(root.querySelector('strong')?.textContent).toBe('bold');
      expect(root.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    });

    it('says the state in the language it is given', () => {
      const root = items(
        renderMarkdown('- [x] a\n- [ ] b\n', { done: 'Selesai: ', todo: 'Belum: ' }),
      );
      const said = [...root.querySelectorAll('.sr')].map((node) => node.textContent);
      expect(said).toEqual(['Selesai: ', 'Belum: ']);
    });

    it('leaves ordinary lists and text with brackets alone', () => {
      const root = items(renderMarkdown('- one\n- [link text](https://x.test)\n- a [ b ] c\n'));
      expect(root.querySelector('.tasks, .task, .box')).toBeNull();
      expect(root.querySelectorAll('li')).toHaveLength(3);
    });

    it('works in nested lists and in a list with mixed items', () => {
      const root = items(renderMarkdown('- [ ] parent\n  - [x] child\n- plain\n'));
      expect(root.querySelectorAll('.box')).toHaveLength(2);
      expect(root.querySelectorAll('li.task')).toHaveLength(2);
      expect(root.querySelectorAll('li:not(.task)')).toHaveLength(1);
    });

    it('never makes a real form control, and drops attacks put in the label', () => {
      const html = renderMarkdown(
        '- [ ] <input type=checkbox checked> <img src=x onerror=alert(1)>\n',
      );
      expect(html).not.toMatch(/<input|<img/i);
      expect(items(html).querySelector('input, img')).toBeNull();
      expect(html).toContain('&lt;input');
    });

    it('escapes a label so it cannot add markup', () => {
      const html = renderMarkdown('- [x] a\n', { done: '<b onclick=x>', todo: '' });
      expect(html).not.toContain('<b');
    });
  });

  describe('links in plain text', () => {
    it('makes a whole web address a link, and nothing else', () => {
      const html = renderMarkdown(
        'see https://example.com/a?b=1 and README.md and a@b.co and www.x.com',
      );
      expect(html).toContain('<a href="https://example.com/a?b=1"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect((html.match(/<a /g) ?? []).length).toBe(1);
    });

    it('does not link other schemes', () => {
      expect(renderMarkdown('javascript:alert(1) and data:text/html,x')).not.toContain('<a');
    });
  });
});

describe('callouts', () => {
  const html = (source: string) => {
    const root = document.createElement('div');
    root.innerHTML = renderMarkdown(source);
    return root;
  };

  it.each(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'])(
    'turns [!%s] into a titled callout',
    (kind) => {
      const quote = html(`> [!${kind}]\n> Read this.\n`).querySelector('blockquote');
      expect(quote?.className).toBe(`callout callout-${kind.toLowerCase()}`);
      expect(quote?.querySelector('.callout-title')?.textContent).toBe(
        kind[0] + kind.slice(1).toLowerCase(),
      );
      expect(quote?.textContent).toContain('Read this.');
      expect(quote?.textContent).not.toContain('[!');
    },
  );

  it('accepts the marker in any case', () => {
    expect(html('> [!warning]\n> x\n').querySelector('.callout-warning')).not.toBeNull();
  });

  it('says the title in the page’s language', () => {
    const root = document.createElement('div');
    root.innerHTML = renderMarkdown('> [!CAUTION]\n> x\n', {
      callouts: { note: 'a', tip: 'b', important: 'c', warning: 'd', caution: 'Awas' },
    });
    expect(root.querySelector('.callout-title')?.textContent).toBe('Awas');
  });

  it('keeps several paragraphs, lists and code inside the callout', () => {
    const root = html('> [!TIP]\n> One\n>\n> - a\n> - b\n>\n> ```\n> code\n> ```\n');
    const quote = root.querySelector('.callout-tip');
    expect(quote?.querySelectorAll('p:not(.callout-title)')).toHaveLength(1);
    expect(quote?.querySelectorAll('li')).toHaveLength(2);
    expect(quote?.querySelector('pre')?.textContent).toContain('code');
  });

  it('leaves no empty paragraph when only the marker is there', () => {
    const quote = html('> [!NOTE]\n').querySelector('blockquote');
    expect(quote?.className).toContain('callout-note');
    expect(quote?.querySelectorAll('p')).toHaveLength(1);
  });

  it('works inside a list and a nested quote', () => {
    expect(
      html('- item\n\n  > [!NOTE]\n  > inside\n').querySelector('li .callout-note'),
    ).not.toBeNull();
    expect(
      html('> outer\n>\n> > [!NOTE]\n> > inner\n').querySelector('blockquote .callout-note'),
    ).not.toBeNull();
  });

  it.each([
    ['an unknown kind', '> [!DANGER]\n> x\n'],
    ['text after the marker', '> [!NOTE] same line\n'],
    ['a marker that is not first', '> hello\n> [!NOTE]\n'],
    ['a marker outside a quote', '[!NOTE]\n'],
    ['a plain quote', '> just a quote\n'],
    ['a marker with a space inside', '> [! NOTE]\n> x\n'],
  ])('keeps %s as a normal quote', (_name, source) => {
    const root = html(source);
    expect(root.querySelector('.callout')).toBeNull();
    expect(root.querySelector('.callout-title')).toBeNull();
  });

  it('never lets a label break out as markup', () => {
    const root = document.createElement('div');
    root.innerHTML = renderMarkdown('> [!NOTE]\n> x\n', {
      callouts: {
        note: '<img src=x onerror=alert(1)>',
        tip: '',
        important: '',
        warning: '',
        caution: '',
      },
    });
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.callout-title')?.textContent).toContain('<img');
  });

  it('does not let the author set the class from markdown', () => {
    expect(html('> [!NOTE]\n> x\n').querySelectorAll('blockquote')).toHaveLength(1);
  });
});

describe('what a reader does not get (13G)', () => {
  it('counts pictures and diagram blocks, and nothing else', async () => {
    const { missingParts } = await import('../../viewer/render');
    expect(
      missingParts(
        '![a](x.png) text ![b](y.png)\n\n```mermaid\ngraph TD\n```\n\n```js\nx\n```\n\n- ![c](z.png)\n',
      ),
    ).toEqual({ images: 3, diagrams: 1 });
    expect(missingParts('# plain\n\n`![no](code)`\n')).toEqual({ images: 0, diagrams: 0 });
  });
});
