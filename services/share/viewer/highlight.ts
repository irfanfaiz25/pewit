// Syntax highlighting for fenced code (D-084, Phase 12C). This file, with highlight.js and its twenty languages, is
// built as a file of its own and fetched only when a doc has a block with a language, after the page is shown.
//
// highlight.js is not trusted to keep the page safe. It is given the block's text and returns HTML; that HTML is
// kept only when it is made of `<span class="…">` and nothing else, and when its text is exactly the text that went in.
// Anything else leaves the block as plain text.

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import nginx from 'highlight.js/lib/languages/nginx';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

/** The twenty languages of D-081. Their usual short names (`js`, `sh`, `yml`, `html`, `toml`…) are aliases of these. */
const LANGUAGES = {
  bash,
  css,
  diff,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  markdown,
  nginx,
  php,
  python,
  rust,
  sql,
  swift,
  typescript,
  xml,
  yaml,
};
for (const [name, definition] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, definition);

/** What a block may cost. highlight.js cannot be interrupted, so what is too big is left plain instead. */
export const LIMITS = {
  /** Longest block that is highlighted, in characters. */
  block: 100_000,
  /** Longest line of a block: a very long line is what makes a regular expression slow. */
  line: 2_000,
  /** All the blocks of a doc together. */
  total: 400_000,
  /** After this long (ms) the rest of the blocks stay plain. */
  time: 250,
} as const;

/** What highlight.js may write: spans with class names made of letters, digits, `_`, `-` and spaces. */
const SAFE_CLASS = /^[A-Za-z0-9_ -]{1,80}$/;

/** The language a fenced block asked for (` ```js `, ` ```ts title="x" `), as highlight.js names it, or null. */
export function languageOf(code: Element): string | null {
  const asked = /(?:^|\s)language-([^\s]+)/.exec(code.getAttribute('class') ?? '')?.[1];
  const name = /^[A-Za-z0-9_+#.-]+/.exec(asked ?? '')?.[0]?.toLowerCase();
  if (name === undefined) return null;
  return hljs.getLanguage(name) ? name : null;
}

function longestLine(text: string): number {
  let longest = 0;
  let start = 0;
  for (let end = text.indexOf('\n'); ; end = text.indexOf('\n', start)) {
    const stop = end === -1 ? text.length : end;
    longest = Math.max(longest, stop - start);
    if (end === -1) return longest;
    start = end + 1;
  }
}

/** True when `tree` is made only of safe spans and its text is `text`. */
function isFaithful(tree: DocumentFragment, text: string): boolean {
  if (tree.textContent !== text) return false;
  for (const node of tree.querySelectorAll('*')) {
    if (node.tagName !== 'SPAN' || node.attributes.length !== 1) return false;
    if (!SAFE_CLASS.test(node.getAttribute('class') ?? '')) return false;
  }
  return true;
}

/** Highlights one block in place. Returns false, and changes nothing, when the block is left plain. */
export function highlightBlock(code: HTMLElement): boolean {
  const language = languageOf(code);
  const text = code.textContent ?? '';
  if (language === null || text === '' || text.length > LIMITS.block) return false;
  if (longestLine(text) > LIMITS.line) return false;
  try {
    const result = hljs.highlight(text, { language, ignoreIllegals: true });
    const template = document.createElement('template');
    template.innerHTML = result.value;
    if (!isFaithful(template.content, text)) return false;
    code.replaceChildren(template.content);
    code.classList.add('hljs');
    return true;
  } catch {
    return false;
  }
}

const pause = () => new Promise<void>((done) => setTimeout(done, 0));

/**
 * Highlights the blocks of `root` one after the other, letting the page breathe between them, within the limits.
 * Returns how many were highlighted.
 */
export async function highlightAll(root: ParentNode, now: () => number = () => performance.now()) {
  const started = now();
  let spent = 0;
  let done = 0;
  for (const code of root.querySelectorAll<HTMLElement>('pre > code')) {
    if (now() - started > LIMITS.time) break;
    const size = code.textContent?.length ?? 0;
    if (spent + size > LIMITS.total) continue;
    if (highlightBlock(code)) {
      spent += size;
      done += 1;
      await pause();
    }
  }
  return done;
}
