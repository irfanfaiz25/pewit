import { describe, expect, it } from 'vitest';
import { HTML_MAX, htmlToMarkdown } from './htmlToMarkdown';

describe('formatted text as Markdown', () => {
  it.each([
    ['headings at their level', '<h1>A</h1><h3>B <b>c</b></h3>', '# A\n\n### B **c**'],
    ['a heading that is bold all over', '<h2><strong>A</strong></h2>', '## A'],
    ['styles in words', '<p>a <b>b </b>c <i>d</i> <s>e</s></p>', 'a **b** c _d_ ~~e~~'],
    ['two bold pieces side by side', '<p><b>a</b><b>b</b></p>', '**ab**'],
    ['a line break in bold', '<p><b>a<br>b</b></p>', '**a**\n**b**'],
    [
      'a page of Google Docs',
      '<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:700">B</span><span> n </span><span style="font-style:italic">i</span></p></b>',
      '**B** n _i_',
    ],
    ['a link', '<p><a href="https://x.org/a">see [1]</a></p>', '[see \\[1\\]](https://x.org/a)'],
    ['a list in a list', '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>', '- a\n  - b\n- c'],
    [
      'a list in a list as Google Docs has it',
      '<ol><li><p>a</p></li><ul><li>b</li></ul><li>c</li></ol>',
      '1. a\n   - b\n2. c',
    ],
    ['a list that starts at 3', '<ol start="3"><li>a</li><li>b</li></ol>', '3. a\n4. b'],
    ['an item of two paragraphs', '<ul><li><p>a</p><p>b</p></li></ul>', '- a\n\n  b'],
    [
      'tasks',
      '<ul><li><input type="checkbox" checked> a</li><li role="checkbox" aria-checked="false">b</li></ul>',
      '- [x] a\n- [ ] b',
    ],
    [
      'code, with its language and its own fences',
      '<pre><code class="language-js">a &lt; b\n  ```\n</code></pre>',
      '````js\na < b\n  ```\n````',
    ],
    ['code in a line', '<p>run <code>a`b</code></p>', 'run `` a`b ``'],
    ['a quote', '<blockquote><p>a</p><p>b</p></blockquote>', '> a\n>\n> b'],
    [
      'a table with other things',
      '<p>t</p><table><tr><th>a</th><th>b</th></tr><tr><td>1|2</td></tr></table>',
      't\n\n| a | b |\n| --- | --- |\n| 1\\|2 |  |',
    ],
    ['a line across', '<p>a</p><hr><p>b</p>', 'a\n\n---\n\nb'],
  ])('%s', (_, html, markdown) => {
    expect(htmlToMarkdown(html)).toBe(markdown);
  });

  it('takes no script, picture, hidden text or address that is not a web one', () => {
    const html =
      '<h2>A</h2><script>alert(1)</script><style>p{}</style><img src=x onerror=alert(1)><p style="display:none">no</p><p><a href="javascript:alert(1)">b</a></p>';
    expect(htmlToMarkdown(html)).toBe('## A\n\nb');
  });

  it('leaves the lines of a code editor to the plain paste, and colours that say nothing', () => {
    const line = (text: string) => `<div><span style="color: #0000ff;">${text}</span></div>`;
    const code = `<meta charset='utf-8'><div style="color: #000;font-family: Menlo, monospace;font-weight: bold;white-space: pre;">${line('def f(x):')}${line('    return __x__')}</div>`;
    expect(htmlToMarkdown(code)).toBeNull();
    expect(htmlToMarkdown('<p><span style="color:red">red</span></p>')).toBeNull();
    // Google Docs says something close to it about its words.
    expect(
      htmlToMarkdown('<p><span style="white-space:pre-wrap;font-weight:700">bold</span></p>'),
    ).toBe('**bold**');
  });

  it('leaves plain text, a table alone and a huge page to the plain paste', () => {
    expect(htmlToMarkdown('<meta charset="utf-8"><p>only words</p>')).toBeNull();
    expect(
      htmlToMarkdown('<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>'),
    ).toBeNull();
    expect(htmlToMarkdown(`<b>${'x'.repeat(HTML_MAX)}</b>`)).toBeNull();
  });
});
