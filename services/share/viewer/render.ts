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
const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
markdown.renderer.rules.image = (tokens, index) =>
  markdown.utils.escapeHtml(tokens[index]?.content ?? '');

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

/** Only web and mail links survive; the rest of an address is dropped with its link. */
const ALLOWED_LINK = /^(?:https?:|mailto:)/i;

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** Markdown to HTML that is safe to put on the page. Two independent layers: no raw HTML, then DOMPurify. */
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(markdown.render(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: ALLOWED_LINK,
  });
}
