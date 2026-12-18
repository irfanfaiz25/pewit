import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';

/** What Pewit puts inside the encrypted blob (D-078). The server never sees it. */
export interface SharedPayload {
  v: 1;
  kind: 'doc' | 'note';
  title: string;
  markdown: string;
  sharedAt: number;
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
  const { v, kind, title, markdown, sharedAt } = data as Record<string, unknown>;
  if (v !== 1 || (kind !== 'doc' && kind !== 'note')) return null;
  if (typeof title !== 'string' || typeof markdown !== 'string' || typeof sharedAt !== 'number')
    return null;
  return { v, kind, title, markdown, sharedAt };
}

// Raw HTML in the markdown is never turned into HTML, and pictures are shown as their description: the page
// makes no request but its own (CSP `img-src 'self'`), and a shared doc carries no images (D-078).
const markdown = new MarkdownIt({ html: false, linkify: true, typographer: false });
// Only whole web addresses become links, never a bare word that looks like a domain ("README.md").
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index]?.content ?? '');

/** What a screen reader says before a task, in the page's language. */
export interface TaskLabels {
  done: string;
  todo: string;
}
interface RenderEnv {
  labels: TaskLabels;
}
const DEFAULT_LABELS: TaskLabels = { done: 'Done: ', todo: 'To do: ' };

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
 * Only web and mail links, and links to a heading of the same doc (`#…`), survive; the rest of an address is dropped.
 * What a `#` link points at is decided by the page after sanitizing (`enhance.ts`), never by the author's own ids.
 */
const ALLOWED_LINK = /^(?:https?:|mailto:|#)/i;

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** Markdown to HTML that is safe to put on the page. Two independent layers: no raw HTML, then DOMPurify. */
export function renderMarkdown(source: string, labels: TaskLabels = DEFAULT_LABELS): string {
  const env: RenderEnv = { labels };
  return DOMPurify.sanitize(markdown.render(source, { ...env }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: ALLOWED_LINK,
  });
}
