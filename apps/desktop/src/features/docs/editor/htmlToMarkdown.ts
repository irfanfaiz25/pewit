import { linkWords, normalizeLink } from './linkEdit';
import { cellsFromHtml } from './tables';

/**
 * Formatted text from a web page, Notion or Google Docs as Markdown (21C). The page is read by `DOMParser`, which runs and loads
 * nothing, and only text comes out of it: no HTML ever reaches the page.
 */

/** A page larger than this is pasted as plain text. */
export const HTML_MAX = 2_000_000;

const BLOCKS = new Set(
  'P DIV H1 H2 H3 H4 H5 H6 UL OL PRE BLOCKQUOTE TABLE HR SECTION ARTICLE MAIN HEADER FOOTER ASIDE NAV FIGURE FIGCAPTION DL DT DD ADDRESS DETAILS SUMMARY'.split(
    ' ',
  ),
);
const SKIPPED = new Set(
  'SCRIPT STYLE META TITLE LINK HEAD NOSCRIPT TEMPLATE IMG SVG IFRAME OBJECT VIDEO AUDIO CANVAS BUTTON SELECT TEXTAREA'.split(
    ' ',
  ),
);

const isElement = (node: Node): node is HTMLElement => node.nodeType === Node.ELEMENT_NODE;
const tagOf = (element: Element) => element.tagName.toUpperCase();
const isList = (node: Node) => isElement(node) && (tagOf(node) === 'UL' || tagOf(node) === 'OL');
const holdsBlocks = (element: Element) =>
  [...element.children].some(
    (child) => BLOCKS.has(tagOf(child)) || child.querySelector('p,ul,ol,pre,table,h1,h2,h3'),
  );
const skipped = (element: HTMLElement) =>
  SKIPPED.has(tagOf(element)) || element.style.display === 'none';

/** Puts a mark around the words, with the spaces outside; each line gets its own, since a mark cannot span two. */
const wrap = (text: string, mark: string) =>
  text
    .split('\n')
    .map((line) => {
      const words = line.trim();
      if (!words) return line;
      const start = line.indexOf(words);
      return line.slice(0, start) + mark + words + mark + line.slice(start + words.length);
    })
    .join('\n');

function codeSpan(text: string): string {
  if (!text) return '';
  return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/** Two bold pieces side by side are one: `**a****b**` is not bold in Markdown. */
function join(pieces: readonly string[]): string {
  let all = '';
  for (const piece of pieces) {
    const mark = ['**', '~~', '_'].find(
      (each) =>
        all.length > each.length * 2 &&
        piece.length > each.length * 2 &&
        all.endsWith(each) &&
        piece.startsWith(each) &&
        !all.endsWith(` ${each}`),
    );
    all = mark ? all.slice(0, -mark.length) + piece.slice(mark.length) : all + piece;
  }
  return all;
}

/** What a style of its own says about words. */
function looksOf({ fontWeight, fontStyle, textDecoration }: CSSStyleDeclaration) {
  return {
    bold: /^(bold|bolder|[6-9]00)$/.test(fontWeight),
    italic: fontStyle === 'italic',
    struck: textDecoration.includes('line-through'),
  };
}

/** Lines of a code editor (VS Code and its kin): one box whose spaces count. Google Docs says `pre-wrap`, of its words. */
function isCode(body: HTMLElement): boolean {
  const [box, ...others] = body.querySelectorAll(':scope > :not(meta)');
  return (
    others.length === 0 &&
    box?.tagName === 'DIV' &&
    /(^|;)\s*white-space:\s*pre\s*(;|$)/i.test(box.getAttribute('style') ?? '')
  );
}

/** The words of a node on one line, with their styles. */
function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE)
    return (node.textContent ?? '').replace(/[\s\u00a0]+/g, ' ');
  if (!isElement(node) || skipped(node)) return '';
  const tag = tagOf(node);
  if (tag === 'BR') return '\n';
  if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') return codeSpan(node.textContent ?? '');
  const text = join([...node.childNodes].map(inline));
  if (tag === 'A') {
    const address = normalizeLink(node.getAttribute('href') ?? '');
    const words = text.trim().replace(/\n/g, ' ');
    // A link inside its own page leads nowhere once it is here.
    if (!address || address.startsWith('#') || !words) return text;
    return `[${linkWords(words)}](${address})`;
  }
  const { fontWeight, fontStyle } = node.style;
  const looks = looksOf(node.style);
  // Google Docs puts a page in `<b style="font-weight:normal">`, and says bold with a span.
  const bold = looks.bold || (/^(B|STRONG)$/.test(tag) && !fontWeight);
  const italic = looks.italic || (/^(I|EM)$/.test(tag) && !fontStyle);
  const struck = looks.struck || /^(S|DEL|STRIKE)$/.test(tag);
  let styled = text;
  if (italic) styled = wrap(styled, '_');
  if (bold) styled = wrap(styled, '**');
  if (struck) styled = wrap(styled, '~~');
  return styled;
}

/** Lines of words: the spaces at the ends and empty lines go. */
const paragraph = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

const indented = (text: string, pad: string) =>
  text
    .split('\n')
    .map((line) => (line ? pad + line : line))
    .join('\n');

/** The box of a task, as Notion, GitHub and Google Docs write it. */
function boxOf(item: HTMLElement): string {
  const role = item.getAttribute('role') === 'checkbox' ? item.getAttribute('aria-checked') : null;
  if (role !== null) return role === 'true' ? '[x] ' : '[ ] ';
  const box = [...item.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find(
    (input) => input.closest('li') === item,
  );
  if (!box) return '';
  return box.checked || box.hasAttribute('checked') ? '[x] ' : '[ ] ';
}

function list(element: Element): string {
  const ordered = tagOf(element) === 'OL';
  let number = Number(element.getAttribute('start') ?? 1) || 1;
  const lines: string[] = [];
  for (const child of element.children) {
    // Google Docs puts a list in a list beside the item it belongs to.
    if (isList(child)) lines.push(indented(list(child), ordered ? '   ' : '  '));
    if (tagOf(child) !== 'LI') continue;
    const mark = ordered ? `${number}. ` : '- ';
    number += 1;
    const [words = '', ...rest] = blocksOf(child as HTMLElement);
    const pad = ' '.repeat(mark.length);
    // A list right at the start of an item has no words of its own before it.
    lines.push(mark + boxOf(child as HTMLElement) + indented(words, pad).trimStart());
    for (const block of rest) {
      const apart = /^\s*([-*+]|\d+[.)])\s/.test(block) ? '' : '\n';
      lines.push(apart + indented(block, pad));
    }
  }
  return lines.join('\n');
}

function code(element: HTMLElement): string {
  const inner = element.querySelector('code') ?? element;
  const names = `${inner.className} ${element.className}`;
  const lang = /\blang(?:uage)?-([\w+#.-]+)/.exec(names)?.[1] ?? '';
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const text = (copy.textContent ?? '').replace(/\n+$/, '');
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((run) => run[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${lang}\n${text}\n${fence}`;
}

function table(element: HTMLTableElement): string {
  const rows = Array.from(element.rows, (row) =>
    Array.from(row.cells, (cell) =>
      paragraph(join([...cell.childNodes].map(inline)))
        .replace(/\n/g, ' ')
        .replace(/\|/g, '\\|'),
    ),
  );
  const width = Math.max(0, ...rows.map((row) => row.length));
  const [head] = rows;
  if (!head || !width) return '';
  const line = (row: readonly string[]) =>
    `| ${Array.from({ length: width }, (_, index) => row[index] ?? '').join(' | ')} |`;
  return [
    line(head),
    line(Array.from({ length: width }, () => '---')),
    ...rows.slice(1).map(line),
  ].join('\n');
}

/** The blocks in an element, in order, each as Markdown. */
function blocksOf(element: Element): string[] {
  const blocks: string[] = [];
  let run: string[] = [];
  const flush = () => {
    const words = paragraph(join(run));
    if (words) blocks.push(words);
    run = [];
  };
  for (const node of element.childNodes) {
    if (!isElement(node)) {
      run.push(inline(node));
      continue;
    }
    if (skipped(node)) continue;
    const tag = tagOf(node);
    if (!BLOCKS.has(tag)) {
      if (holdsBlocks(node)) {
        flush();
        blocks.push(...blocksOf(node));
      } else run.push(inline(node));
      continue;
    }
    flush();
    const level = /^H([1-6])$/.exec(tag)?.[1];
    if (level) {
      const words = paragraph(inline(node))
        .replace(/\n/g, ' ')
        .replace(/^\*\*(.+)\*\*$/, '$1');
      if (words) blocks.push(`${'#'.repeat(Number(level))} ${words}`);
    } else if (isList(node)) {
      const items = list(node);
      if (items) blocks.push(items);
    } else if (tag === 'PRE') blocks.push(code(node));
    else if (tag === 'HR') blocks.push('---');
    else if (tag === 'TABLE') blocks.push(table(node as HTMLTableElement));
    else if (tag === 'BLOCKQUOTE') {
      const quoted = blocksOf(node).join('\n\n');
      blocks.push(quoted.replace(/^/gm, '> ').replace(/ +$/gm, ''));
    } else blocks.push(...blocksOf(node));
  }
  flush();
  return blocks.filter(Boolean);
}

/** Markdown for a piece of HTML, or null when it has nothing the plain text does not say, or is only a table (`tableEditing`). */
export function htmlToMarkdown(html: string): string | null {
  if (html.length > HTML_MAX) return null;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  if (isCode(body)) return null;
  const formatted =
    body.querySelector(
      'h1,h2,h3,h4,h5,h6,ul,ol,pre,table,blockquote,b,strong,a,em,i,code,s,del,hr',
    ) ??
    // A colour or a font says nothing Markdown can keep.
    [...body.querySelectorAll<HTMLElement>('span[style]')].find((span) =>
      Object.values(looksOf(span.style)).some(Boolean),
    );
  if (!formatted) return null;
  const blocks = blocksOf(body);
  if (blocks.length === 1 && blocks[0]?.startsWith('| ') && cellsFromHtml(html)) return null;
  return blocks.join('\n\n') || null;
}
