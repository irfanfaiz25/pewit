import DOMPurify from 'dompurify';
import { ANCHOR_PREFIX } from './markdownIt';

/**
 * The only way HTML reaches the screen or the clipboard. Everything is cleaned here, whatever made
 * it: the renderer already refuses raw HTML, and this is the second, independent layer.
 *
 * What survives: ordinary text, structure and formatting tags, tables, code, lists and checkboxes
 * that cannot be changed, web and mail links, and small embedded images (`data:` PNG, JPEG, GIF,
 * WebP). What does not: scripts, styles, frames, forms, plugins, SVG and MathML, event handlers,
 * inline styles, and any address that would make the page fetch something or run something.
 */
const FORBIDDEN_TAGS = [
  'style',
  'form',
  'button',
  'textarea',
  'select',
  'option',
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
];
const FORBIDDEN_ATTRIBUTES = ['style', 'srcset', 'target', 'formaction', 'action', 'ping'];

const LINK = /^(https?:|mailto:)/i;
const FRAGMENT_LINK = /^#\S*$/;
const EMBEDDED_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;

export interface SanitizeOptions {
  /** Keep heading ids and links to them. Off for HTML that leaves the page (the clipboard). */
  anchors: boolean;
}

/** Rules the profile alone does not give: which addresses a link or an image may have. */
function narrow(fragment: DocumentFragment, options: SanitizeOptions): void {
  for (const element of fragment.querySelectorAll('[id]')) {
    // Only our own heading ids, so nothing can take the id of anything else.
    if (!options.anchors || !element.id.startsWith(ANCHOR_PREFIX)) element.removeAttribute('id');
  }
  for (const link of fragment.querySelectorAll('a')) {
    const href = link.getAttribute('href')?.trim() ?? null;
    const allowed =
      href !== null && (LINK.test(href) || (options.anchors && FRAGMENT_LINK.test(href)));
    if (href !== null && !allowed) link.removeAttribute('href');
    if (link.hasAttribute('href') && !link.getAttribute('href')?.startsWith('#')) {
      link.setAttribute('rel', 'noopener noreferrer');
    }
  }
  for (const image of fragment.querySelectorAll('img')) {
    const src = image.getAttribute('src')?.trim() ?? '';
    if (!EMBEDDED_IMAGE.test(src)) {
      // A picture that would be fetched from somewhere is shown as its description.
      image.replaceWith(document.createTextNode(image.getAttribute('alt') ?? ''));
    }
  }
  for (const input of fragment.querySelectorAll('input')) {
    if (input.getAttribute('type') !== 'checkbox') {
      input.remove();
    } else {
      input.setAttribute('disabled', '');
      for (const name of input.getAttributeNames()) {
        if (!['type', 'checked', 'disabled'].includes(name)) input.removeAttribute(name);
      }
    }
  }
}

/** Cleans a piece of HTML. The result is safe to put on a page or on the clipboard. */
export function sanitizeHtml(dirty: string, options: Partial<SanitizeOptions> = {}): string {
  const settings: SanitizeOptions = { anchors: true, ...options };
  const fragment = DOMPurify.sanitize(dirty, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return '';
  narrow(fragment, settings);
  const holder = document.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}
