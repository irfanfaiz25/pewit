import DOMPurify from 'dompurify';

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
const EMBEDDED_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;

/** Rules the profile alone does not give: which addresses a link or an image may have. */
function narrow(fragment: DocumentFragment): void {
  for (const link of fragment.querySelectorAll('a')) {
    const href = link.getAttribute('href');
    if (href !== null && !LINK.test(href.trim())) link.removeAttribute('href');
    if (link.hasAttribute('href')) link.setAttribute('rel', 'noopener noreferrer');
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
export function sanitizeHtml(dirty: string): string {
  const fragment = DOMPurify.sanitize(dirty, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!fragment) return '';
  narrow(fragment);
  const holder = document.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}
