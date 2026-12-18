import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import { MAX_DOCS } from './bundle';
import { parseList, type SharedList } from './list';

/** What Pewit puts inside the encrypted blob (D-078). The server never sees it. */
export interface SharedPayload {
  v: 1 | 2;
  kind: 'doc' | 'note';
  title: string;
  markdown: string;
  sharedAt: number;
  /** The docs that travel with this one (version 2, D-090); none for a link of one doc. Numbered 1 up on the page. */
  docs: BundleDoc[];
}

export interface BundleDoc {
  title: string;
  markdown: string;
}

/** Reads the decrypted text as a payload, or null when it is not one this viewer understands. */
export function parsePayload(text: string): SharedPayload | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, kind, title, markdown, sharedAt, docs } = data as Record<string, unknown>;
  if ((v !== 1 && v !== 2) || (kind !== 'doc' && kind !== 'note')) return null;
  if (typeof title !== 'string' || typeof markdown !== 'string' || typeof sharedAt !== 'number')
    return null;
  const more = v === 2 ? readDocs(docs) : [];
  return more === null ? null : { v, kind, title, markdown, sharedAt, docs: more };
}

/** Reads the decrypted text as a doc or note (versions 1 and 2) or a list of todos (version 3), or null. */
export function parseShared(text: string): SharedPayload | SharedList | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  return (data as { v?: unknown }).v === 3
    ? parseList(data as Record<string, unknown>)
    : parsePayload(text);
}

/** The docs of a version 2 payload, or null when they are not what Pewit makes: numbered 1 up, in order, few. */
function readDocs(value: unknown): BundleDoc[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length >= MAX_DOCS) return null;
  const found: BundleDoc[] = [];
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { id, title, markdown } = entry as Record<string, unknown>;
    if (id !== String(index + 1) || typeof title !== 'string' || typeof markdown !== 'string')
      return null;
    found.push({ title, markdown });
  }
  return found;
}

// Raw HTML in the markdown is never turned into HTML, and pictures are shown as their description: the page
// makes no request but its own (CSP `img-src 'self'`), and a shared doc carries no images (D-078).
const markdown = new MarkdownIt({ html: false, linkify: true, typographer: false });
// Only whole web addresses become links, never a bare word that looks like a domain ("README.md").
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index]?.content ?? '');

export const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

/** The words the renderer writes itself, in the page's language. */
export interface RenderLabels {
  /** What a screen reader says before a task. */
  done: string;
  todo: string;
  /** The title of each kind of callout. */
  callouts: Record<CalloutKind, string>;
}
interface RenderEnv {
  labels: RenderLabels;
}
const DEFAULT_LABELS: RenderLabels = {
  done: 'Done: ',
  todo: 'To do: ',
  callouts: {
    note: 'Note',
    tip: 'Tip',
    important: 'Important',
    warning: 'Warning',
    caution: 'Caution',
  },
};

/** "[ ] to do", "[x] done" (and "[]") at the start of a list item: shown as a box, read-only. */
const TASK = /^\[( |x|X|)\]\s+/;

/**
 * Turns task list items into a box and the words. The page cannot change a doc, so the box is a picture of its
 * state, not a form control, and a screen reader is told "Done:" or "To do:".
 */
type StateCore = Parameters<Parameters<typeof markdown.core.ruler.after>[2]>[0];

function taskLists(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i += 1) {
    const inline = tokens[i];
    const open = tokens[i - 2];
    if (inline?.type !== 'inline' || tokens[i - 1]?.type !== 'paragraph_open') continue;
    if (open?.type !== 'list_item_open') continue;
    const first = inline.children?.[0];
    const found = first?.type === 'text' ? TASK.exec(first.content) : null;
    if (!first || !found) continue;
    const done = found[1] === 'x' || found[1] === 'X';
    first.content = first.content.slice(found[0].length);
    const box = new state.Token('task_box', '', 0);
    box.meta = { done };
    inline.children?.unshift(box);
    if (open.attrGet('class') === null) open.attrSet('class', 'task');
    // The list that holds it loses its bullets.
    for (let j = i - 3; j >= 0; j -= 1) {
      const holder = tokens[j];
      if (holder && (holder.type === 'bullet_list_open' || holder.type === 'ordered_list_open')) {
        if (holder.level === open.level - 1) {
          if (holder.attrGet('class') === null) holder.attrSet('class', 'tasks');
          break;
        }
      }
    }
  }
}
markdown.core.ruler.after('inline', 'task_lists', taskLists);
markdown.renderer.rules['task_box'] = (tokens, index, _options, env) => {
  const done = (tokens[index]?.meta as { done?: boolean } | undefined)?.done === true;
  const labels = (env as RenderEnv | undefined)?.labels ?? DEFAULT_LABELS;
  const said = markdown.utils.escapeHtml(done ? labels.done : labels.todo);
  return `<span class="box${done ? ' done' : ''}"></span><span class="sr">${said}</span>`;
};

/**
 * `:---:` in a table makes markdown-it write `style="text-align:…"`, which the sanitizer rightly removes. The same
 * meaning is kept as a class.
 */
function tableAlignment(state: StateCore): void {
  for (const token of state.tokens) {
    if (token.type !== 'th_open' && token.type !== 'td_open') continue;
    const style = String(token.attrGet('style') ?? '');
    const align = /^text-align:\s*(left|center|right)$/.exec(style)?.[1];
    if (align === undefined) continue;
    token.attrs = (token.attrs ?? []).filter(([name]) => name !== 'style');
    token.attrSet('class', `al-${align}`);
  }
}
markdown.core.ruler.push('table_alignment', tableAlignment);

/** `[!NOTE]` alone on the first line of a quote, as GitHub writes a callout. */
const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i;

/**
 * A quote that starts with `> [!NOTE]` (or TIP, IMPORTANT, WARNING, CAUTION) becomes a callout with a title. The
 * kind is said in words, so it never rests on colour alone. An unknown kind, or a marker with text after it on the
 * same line, stays an ordinary quote.
 */
function callouts(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    const open = tokens[i];
    const inline = tokens[i + 2];
    if (open?.type !== 'blockquote_open' || tokens[i + 1]?.type !== 'paragraph_open') continue;
    if (inline?.type !== 'inline') continue;
    const children = inline.children ?? [];
    const [first, second] = children;
    const found = first?.type === 'text' ? CALLOUT.exec(first.content) : null;
    const kind = found?.[1]?.toLowerCase() as CalloutKind | undefined;
    if (kind === undefined) continue;
    if (second !== undefined && second.type !== 'softbreak' && second.type !== 'hardbreak')
      continue;

    children.splice(0, second === undefined ? 1 : 2);
    // A quote with nothing after the marker keeps no empty paragraph.
    if (children.length === 0) tokens.splice(i + 1, 3);
    const title = new state.Token('callout_title', '', 0);
    title.level = open.level + 1;
    title.meta = { kind };
    tokens.splice(i + 1, 0, title);
    open.attrSet('class', `callout callout-${kind}`);
  }
}
markdown.core.ruler.push('callouts', callouts);
markdown.renderer.rules['callout_title'] = (tokens, index, _options, env) => {
  const kind = (tokens[index]?.meta as { kind?: CalloutKind } | undefined)?.kind ?? 'note';
  const labels = (env as RenderEnv | undefined)?.labels ?? DEFAULT_LABELS;
  return `<p class="callout-title">${markdown.utils.escapeHtml(labels.callouts[kind])}</p>\n`;
};

const FORBIDDEN_TAGS = [
  'style',
  'form',
  'button',
  'textarea',
  'select',
  'option',
  'input',
  'iframe',
  'frame',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'script',
  'svg',
  'math',
  'img',
  'picture',
  'source',
  'video',
  'audio',
];
const FORBIDDEN_ATTRIBUTES = [
  'style',
  'srcset',
  'target',
  'formaction',
  'action',
  'ping',
  'id',
  'name',
];

/**
 * Only web and mail links, links to a heading of the same doc (`#…`) and links to another doc of the bundle
 * (`?doc=3`, nothing else) survive; the rest of an address is dropped.
 * What a `#` link points at is decided by the page after sanitizing (`enhance.ts`), never by the author's own ids.
 */
const ALLOWED_LINK = /^(?:https?:|mailto:|#|\?doc=\d{1,2}$)/i;

// Its own sanitizer, so its hook never reaches another one on the same page (Pewit's preview, 13G, runs this file
// inside the app, which has a sanitizer of its own).
const purify = DOMPurify(window);
purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** Markdown to HTML that is safe to put on the page. Two independent layers: no raw HTML, then DOMPurify. */
export function renderMarkdown(source: string, labels: Partial<RenderLabels> = {}): string {
  const env: RenderEnv = { labels: { ...DEFAULT_LABELS, ...labels } };
  return purify.sanitize(markdown.render(source, { ...env }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: ALLOWED_LINK,
  });
}

/** Fenced code in these languages is a diagram on GitHub; the page shows it as code (until 12F). */
const DIAGRAM_LANGUAGES = new Set(['mermaid', 'plantuml', 'graphviz', 'dot', 'd2']);

/** What a reader of this markdown does not get: pictures (shown as their description) and diagrams (as code). */
export interface MissingParts {
  images: number;
  diagrams: number;
}

/** Counts the parts of `source` the page cannot show as written (13G: the preview marks them). */
export function missingParts(source: string): MissingParts {
  const found: MissingParts = { images: 0, diagrams: 0 };
  const walk = (tokens: ReturnType<typeof markdown.parse>) => {
    for (const token of tokens) {
      if (token.type === 'image') found.images += 1;
      if (
        token.type === 'fence' &&
        DIAGRAM_LANGUAGES.has(token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '')
      )
        found.diagrams += 1;
      if (token.children) walk(token.children);
    }
  };
  walk(markdown.parse(source, {}));
  return found;
}
