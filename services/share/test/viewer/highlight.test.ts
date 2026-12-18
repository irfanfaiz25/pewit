import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enhanceArticle } from '../../viewer/enhance';
import { highlightAll, highlightBlock, languageOf, LIMITS } from '../../viewer/highlight';
import { hasLanguageBlocks, highlightLater } from '../../viewer/highlighter';
import { renderMarkdown } from '../../viewer/render';

function code(language: string | null, text: string): HTMLElement {
  const pre = document.createElement('pre');
  const element = document.createElement('code');
  if (language !== null) element.className = `language-${language}`;
  element.textContent = text;
  pre.append(element);
  document.body.replaceChildren(pre);
  return element;
}

function article(markdown: string): HTMLElement {
  const root = document.createElement('article');
  root.innerHTML = renderMarkdown(markdown);
  document.body.replaceChildren(root);
  return root;
}

// One short sample for each of the twenty languages: it must come back as the same text, with some spans.
const SAMPLES: Record<string, string> = {
  javascript: 'const x = (a) => `hi ${a}`; // note\nexport default x;\n',
  typescript: 'interface A { n: number }\nconst a: A = { n: 1 } as const;\n',
  json: '{"a": [1, true, null], "b": "text"}\n',
  bash: 'for f in *.md; do echo "$f" | grep -c "x" # count\ndone\n',
  sql: "SELECT id, name FROM users WHERE age > 18 AND name LIKE 'A%' ORDER BY id;\n",
  yaml: 'name: test\nitems:\n  - one\n  - two: 2\n',
  xml: '<div class="a"><p id="x">Hi &amp; bye</p><!-- c --></div>\n',
  css: 'a:hover > .b { color: #fff; margin: 0 auto; }\n',
  php: '<?php\nfunction add($a, $b) { return $a + $b; }\necho add(1, 2);\n',
  python: 'def f(x: int) -> str:\n    """doc"""\n    return f"{x}"\n',
  diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n',
  markdown: '# Title\n\n- item with **bold** and `code`\n\n[a](https://x.y)\n',
  go: 'package main\nfunc main() { fmt.Println("hi", 1) }\n',
  rust: 'fn main() { let x: u32 = 1; println!("{x}"); }\n',
  dockerfile: 'FROM node:22\nRUN pnpm install\nCMD ["node", "x.js"]\n',
  swift: 'struct A { var n: Int = 1 }\nlet a = A()\nprint(a.n)\n',
  kotlin: 'fun main() { val x: Int = 1; println("$x") }\n',
  java: 'public class A { public static void main(String[] a) { int x = 1; } }\n',
  ini: '[section]\nkey = value ; note\nn = 3\n',
  nginx: 'server { listen 80; location / { return 200 "ok"; } }\n',
};

beforeEach(() => {
  document.body.replaceChildren();
});

describe('languageOf', () => {
  it.each([
    ['js', 'js'],
    ['JS', 'js'],
    ['ts', 'ts'],
    ['tsx', 'tsx'],
    ['sh', 'sh'],
    ['yml', 'yml'],
    ['html', 'html'],
    ['toml', 'toml'],
    ['docker', 'docker'],
    ['kt', 'kt'],
    ['rs', 'rs'],
    ['py', 'py'],
    ['nginx', 'nginx'],
  ])('knows ```%s', (written, expected) => {
    expect(languageOf(code(written, 'x'))).toBe(expected);
  });

  it.each(['brainfuck', '', '<script>', 'js;alert(1)x'])('does not know %j', (written) => {
    // `js;alert(1)x` reads as `js`, the part before the first character a name cannot have.
    const found = languageOf(code(written, 'x'));
    expect(found === null || found === 'js').toBe(true);
  });

  it('is null for a block with no language, and reads only the first word', () => {
    expect(languageOf(code(null, 'x'))).toBeNull();
    const element = code(null, 'x');
    element.className = 'language-js {1,3}';
    expect(languageOf(element)).toBe('js');
  });
});

describe('highlightBlock', () => {
  it.each(Object.entries(SAMPLES))(
    '%s: highlights and keeps the text exactly',
    (language, text) => {
      const element = code(language, text);
      expect(highlightBlock(element)).toBe(true);
      expect(element.textContent).toBe(text);
      expect(element.querySelectorAll('span[class^="hljs-"], span[class]').length).toBeGreaterThan(
        0,
      );
      expect(element.classList.contains('hljs')).toBe(true);
    },
  );

  it.each([
    ['js', 'javascript'],
    ['jsx', 'javascript'],
    ['tsx', 'typescript'],
    ['sh', 'bash'],
    ['zsh', 'bash'],
    ['yml', 'yaml'],
    ['html', 'xml'],
    ['toml', 'ini'],
    ['docker', 'dockerfile'],
    ['kt', 'kotlin'],
    ['rs', 'rust'],
    ['py', 'python'],
    ['md', 'markdown'],
    ['patch', 'diff'],
  ])('the short name %s works like %s', (alias, full) => {
    const text = SAMPLES[full] ?? '';
    const a = code(alias, text);
    highlightBlock(a);
    const b = code(full, text);
    highlightBlock(b);
    expect(a.innerHTML).toBe(b.innerHTML);
  });

  it('leaves a block with no or an unknown language as it was', () => {
    for (const language of [null, 'brainfuck']) {
      const element = code(language, 'let x = 1;\n');
      expect(highlightBlock(element)).toBe(false);
      expect(element.children).toHaveLength(0);
      expect(element.textContent).toBe('let x = 1;\n');
    }
  });

  it('leaves an empty block alone', () => {
    expect(highlightBlock(code('js', ''))).toBe(false);
  });

  describe('hostile text', () => {
    const HOSTILE = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '"><svg/onload=alert(1)>',
      '</code></pre><script>alert(1)</script>',
      '<span class="hljs-keyword" onclick="alert(1)">x</span>',
      '<!-- <script> -->',
      '&lt;script&gt; &amp;amp; &#x3C;b&#x3E;',
      'javascript:alert(1)',
      '```\n```js\n`` ` ``',
      '\u0000   ﻿',
      'a'.repeat(500) + '<b>' + 'b'.repeat(500),
    ];
    for (const language of ['js', 'html', 'xml', 'markdown', 'php', 'bash', 'css', 'sql', 'json']) {
      it(`keeps ${language} text as text`, () => {
        for (const text of HOSTILE) {
          const element = code(language, text);
          highlightBlock(element);
          expect(element.textContent).toBe(text);
          // Nothing but spans, with a class and nothing else.
          for (const node of element.querySelectorAll('*')) {
            expect(node.tagName).toBe('SPAN');
            expect([...node.attributes].map((a) => a.name)).toEqual(['class']);
          }
          expect(document.querySelector('script, img, svg')).toBeNull();
        }
      });
    }
  });

  it('refuses output that is not faithful to the text', async () => {
    // Pretend the library answers with markup of its own.
    const library = await import('highlight.js/lib/core');
    const spy = vi.spyOn(library.default, 'highlight');
    for (const value of [
      '<img src=x onerror=alert(1)>',
      '<span class="a" onclick="x">t</span>',
      '<span class="a b!">t</span>',
      '<a href="x">t</a>',
      'different text',
    ]) {
      spy.mockReturnValueOnce({ value } as ReturnType<typeof library.default.highlight>);
      const element = code('js', 't');
      expect(highlightBlock(element)).toBe(false);
      expect(element.innerHTML).toBe('t');
    }
    spy.mockRestore();
  });

  it('leaves the block plain when the library throws', async () => {
    const library = await import('highlight.js/lib/core');
    const spy = vi.spyOn(library.default, 'highlight').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const element = code('js', 'let a;');
    expect(highlightBlock(element)).toBe(false);
    expect(element.textContent).toBe('let a;');
    spy.mockRestore();
  });

  it('leaves a block over the size limit, or with a very long line, plain', () => {
    const big = code('js', 'a;\n'.repeat(LIMITS.block / 3 + 1));
    expect(highlightBlock(big)).toBe(false);
    const wide = code('json', `{"a":"${'x'.repeat(LIMITS.line)}"}\n`);
    expect(highlightBlock(wide)).toBe(false);
    expect(wide.children).toHaveLength(0);
  });

  it('highlights a block just under the limits, and does so quickly', () => {
    const near = code('js', 'const a = 1;\n'.repeat(Math.floor(LIMITS.block / 13) - 1));
    const started = performance.now();
    expect(highlightBlock(near)).toBe(true);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('survives lines of repeating brackets and quotes that make regular expressions slow', () => {
    const nasty = ['((((((((((', '"""""""""', "'''''''", '/*/*/*/*', '<<<<<<<<'].map((s) =>
      s.repeat(150),
    );
    for (const language of ['js', 'bash', 'sql', 'python', 'php', 'markdown', 'nginx', 'xml']) {
      const element = code(language, nasty.join('\n'));
      const started = performance.now();
      highlightBlock(element);
      expect(performance.now() - started).toBeLessThan(2000);
      expect(element.textContent).toBe(nasty.join('\n'));
    }
  });

  it('keeps what the copy button copies: the text, never the markup', () => {
    const element = code('html', '<b>x</b>\n');
    highlightBlock(element);
    expect(element.parentElement?.textContent).toBe('<b>x</b>\n');
  });
});

describe('highlightAll', () => {
  it('highlights each block with a language and no other, and counts them', async () => {
    const root = article(
      '```js\nlet a;\n```\n\n```\nplain\n```\n\n```sql\nSELECT 1;\n```\n\n`inline`\n',
    );
    expect(await highlightAll(root)).toBe(2);
    const blocks = root.querySelectorAll('pre > code');
    expect(blocks[0]?.classList.contains('hljs')).toBe(true);
    expect(blocks[1]?.classList.contains('hljs')).toBe(false);
    expect(blocks[2]?.classList.contains('hljs')).toBe(true);
    expect(root.querySelector('p code')?.classList.contains('hljs')).toBe(false);
  });

  it('works with the copy buttons: same text, buttons untouched', async () => {
    const root = article('```js\nlet a = 1;\n```\n');
    enhanceArticle(root, {
      notShared: '',
      table: '',
      copy: 'Copy',
      copyCode: 'Copy code',
      copied: 'Copied',
      copyFailed: 'x',
    });
    await highlightAll(root);
    expect(root.querySelector('pre')?.textContent).toBe('let a = 1;\n');
    expect(root.querySelectorAll('button.copy')).toHaveLength(1);
  });

  it('does nothing for a doc without code, or an empty one', async () => {
    expect(await highlightAll(article('Just text.\n'))).toBe(0);
    expect(await highlightAll(article(''))).toBe(0);
  });

  it('stops after the time limit and leaves the rest plain', async () => {
    const root = article('```js\na\n```\n\n```js\nb\n```\n\n```js\nc\n```\n');
    let time = 0;
    const clock = () => {
      time += LIMITS.time / 2 + 1;
      return time;
    };
    const done = await highlightAll(root, clock);
    expect(done).toBeLessThan(3);
    expect(root.querySelectorAll('code.hljs').length).toBe(done);
  });

  it('skips blocks once the whole doc is over its total limit', async () => {
    const size = LIMITS.block - 10;
    const block = `\`\`\`js\n${'a;'.repeat(size / 2)}\n\`\`\`\n\n`;
    const root = article(block.repeat(6));
    const done = await highlightAll(root);
    expect(done).toBeLessThanOrEqual(Math.floor(LIMITS.total / size));
    expect(root.querySelectorAll('code').length).toBe(6);
  });
});

describe('loading it only when needed', () => {
  it('tells a doc with a language from one without', () => {
    expect(hasLanguageBlocks(article('```js\nx\n```\n'))).toBe(true);
    expect(hasLanguageBlocks(article('```\nx\n```\n'))).toBe(false);
    expect(hasLanguageBlocks(article('`x`\n'))).toBe(false);
  });

  it('highlights a doc that has one, and leaves other docs alone', async () => {
    const root = article('```js\nlet a;\n```\n');
    await highlightLater(root);
    expect(root.querySelector('code.hljs')).not.toBeNull();
    const plain = article('```\nlet a;\n```\n');
    await highlightLater(plain);
    expect(plain.querySelector('code.hljs')).toBeNull();
  });
});

describe('the colours of code', () => {
  const css = readFileSync(resolve(__dirname, '../../viewer/viewer.css'), 'utf8');

  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (high + 0.05) / (low + 0.05);
  };
  /** The custom properties of the first `:root` rule, and of the one inside the dark media query. */
  function theme(source: string): Record<string, string> {
    const found: Record<string, string> = {};
    for (const [, name, value] of source.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/gi))
      if (name && value) found[name] = value;
    return found;
  }
  const dark = css.indexOf('prefers-color-scheme: dark');
  const light = theme(css.slice(0, dark));
  const night = { ...light, ...theme(css.slice(dark, css.indexOf('}\n}', dark))) };

  it.each([
    ['light', light],
    ['dark', night],
  ])('every code colour reads at 4.5:1 on the code background in %s', (_name, colours) => {
    const names = Object.keys(colours).filter((name) => name.startsWith('code-'));
    expect(names.length).toBeGreaterThanOrEqual(7);
    for (const name of names) {
      expect(contrast(colours[name] ?? '', colours['sunken'] ?? ''), name).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('gives both themes the same set of code colours', () => {
    const set = (colours: Record<string, string>) =>
      Object.keys(colours).filter((name) => name.startsWith('code-'));
    expect(set(night).sort()).toEqual(set(light).sort());
    expect(
      Object.keys(night).filter((n) => n.startsWith('code-') && night[n] === light[n]),
    ).toEqual([]);
  });
});
