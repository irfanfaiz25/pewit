import { renderer } from './markdownIt';
import { sanitizeHtml, type SanitizeOptions } from './sanitize';

/**
 * Markdown to HTML that is safe to show or copy: rendered without raw HTML, then cleaned by
 * `sanitizeHtml`. Tables, task lists, strikethrough, code and links are supported. Links to a
 * heading of the same doc (`#how-to-read`) and the ids of the headings are kept unless
 * `anchors` is false (for a copy that leaves the page, where they would lead nowhere).
 */
export function renderMarkdown(text: string, options: Partial<SanitizeOptions> = {}): string {
  return sanitizeHtml(renderer.render(text), options);
}
