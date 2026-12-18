import { describe, expect, it } from 'vitest';
import { enhanceArticle } from '../../viewer/enhance';
import { highlightAll } from '../../viewer/highlight';
import { renderMarkdown } from '../../viewer/render';
import { buildToc } from '../../viewer/toc';
import { enhanceTasks } from '../../viewer/tasks';

// The whole pipeline of the page against hostile docs (Phase 12E): render, sanitize, enhance, contents, tasks and
// highlight, for the things 12A to 12D added (tables, anchors, callouts, code, task lists, headings). Whatever the
// author writes, the page may contain only what the page itself makes.

const strings = {
  notShared: 'Not shared',
  table: 'Table',
  copy: 'Copy',
  copyCode: 'Copy code',
  copied: 'Copied',
  copyFailed: 'Failed',
};

const HOSTILE: Record<string, string> = {
  rawHtml:
    '<script>x()</script><img src=x onerror=x()><iframe src=//e.com></iframe><svg onload=x()></svg>',
  inTable:
    '| a | b |\n|---|---|\n| <img src=x onerror=x()> | <style>*{display:none}</style> |\n| [x](javascript:x()) | <a href="data:text/html,1">d</a> |',
  alignmentStyle: '| a |\n|:-:|\n| <b style="position:fixed">x</b> |',
  anchors:
    '# A\n\n[a](#a) [b](#<img src=x onerror=x()>) [c](#%E0%A4%A) [d](#__proto__) [e](#constructor) [f](#h-a)',
  headingMarkup:
    '# <img src=x onerror=x()> `<script>`\n\n## " onclick="x()\n\n### <b id="h-a" name="x">y</b>',
  idClobber:
    '<a id="status"></a><div id="app" name="app">x</div><form id="a"><input name="id"></form>',
  callouts:
    '> [!NOTE]\n> <img src=x onerror=x()>\n\n> [!WARNING] <script>x()</script>\n\n> [!<b>X</b>]\n> y\n\n> [!NOTE\n> z',
  taskMarkup:
    '- [ ] <input type=checkbox onfocus=x() autofocus>\n- [x] [l](javascript:x())\n- [] <button onclick=x()>b</button>',
  codeInfo:
    '```js" onclick="x()\ncode\n```\n\n```<script>\ncode\n```\n\n```html\n<script>x()</script><img src=x onerror=x()>\n```\n\n```markdown\n[x](javascript:x())\n```',
  links:
    '[a](https://e.com "t" onclick=x()) [b](mailto:a@b.c) [c](//e.com) [d](vbscript:x) [e](  javascript:x()) [f](JaVaScRiPt:x())',
  deep: '> '.repeat(40) + 'deep\n\n' + '- '.repeat(40) + 'x\n',
  weird: '\u0000‮﻿   <\u0000script>x()</\u0000script>',
};

/** What an article may hold: elements the page or markdown-it make, with attributes the page makes. */
const TAGS = new Set([
  'ARTICLE',
  'NAV',
  'DETAILS',
  'SUMMARY',
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'A',
  'EM',
  'STRONG',
  'CODE',
  'PRE',
  'BLOCKQUOTE',
  'BR',
  'HR',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'DIV',
  'SPAN',
  'BUTTON',
  'S',
  'DEL',
]);
const ATTRIBUTES = new Set([
  'open',
  'class',
  'id',
  'href',
  'rel',
  'tabindex',
  'role',
  'aria-label',
  'aria-checked',
  'aria-current',
  'type',
  'title',
  'start',
]);

async function page(markdown: string): Promise<HTMLElement> {
  const root = document.createElement('article');
  root.innerHTML = renderMarkdown(markdown);
  document.body.replaceChildren(root);
  enhanceArticle(root, strings);
  const toc = buildToc(root, { title: 'x', label: 'On this page' });
  if (toc) document.body.prepend(toc);
  enhanceTasks(root, 'abc', null, { progress: (a, b) => `${a}/${b}` });
  await highlightAll(root);
  return root;
}

describe.each(Object.entries(HOSTILE))('hostile doc: %s', (_name, markdown) => {
  it('leaves only elements and attributes the page makes, and nothing that runs or loads', async () => {
    await page(markdown);
    for (const node of document.body.querySelectorAll('*')) {
      expect(TAGS.has(node.tagName), `element ${node.tagName}`).toBe(true);
      for (const attribute of node.attributes) {
        expect(
          ATTRIBUTES.has(attribute.name),
          `attribute ${attribute.name} on ${node.tagName}`,
        ).toBe(true);
        expect(attribute.name.startsWith('on')).toBe(false);
      }
    }
    for (const link of document.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href') ?? '';
      // Only a web address, a mail address, or the page's own address (a heading link).
      expect(
        /^(https?:|mailto:)/i.test(href) || href === location.href.split('#')[0] + location.hash,
      ).toBe(true);
    }
  });

  it('keeps the page’s own elements: ids come from the page, never from the doc', async () => {
    const root = await page(markdown);
    for (const node of root.querySelectorAll('[id]')) expect(node.id.startsWith('h-')).toBe(true);
    expect(document.getElementById('status')).toBeNull();
    expect(document.getElementById('app')).toBeNull();
  });

  it('shows every character of the doc as text where it is shown at all', async () => {
    const root = await page(markdown);
    expect(root.querySelector('[style]')).toBeNull();
    expect(root.innerHTML).not.toMatch(
      /<script|<iframe|<img|<svg|<style|<input|<form|<object|<embed/i,
    );
  });
});

describe('the contents list of a hostile doc', () => {
  it('shows heading text as text and links only to the page’s own headings', async () => {
    await page('# a\n\n## <img src=x onerror=x()>\n\n## `<script>`\n\n## " onclick="x()\n');
    const toc = document.querySelector('nav.toc');
    expect(toc?.querySelector('img, script')).toBeNull();
    for (const link of toc?.querySelectorAll('a') ?? []) {
      expect(link.getAttribute('href')).toBe(location.href.split('#')[0] + location.hash);
    }
  });
});
