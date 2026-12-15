import MarkdownIt from 'markdown-it';
import { sanitizeHtml } from './sanitize';

/** `- [ ] task` and `- [x] task` become checkboxes that cannot be changed. */
type Renderer = InstanceType<typeof MarkdownIt>;
type CoreRule = Parameters<Renderer['core']['ruler']['after']>[2];
type CoreState = Parameters<CoreRule>[0];

function taskLists(md: Renderer): void {
  md.core.ruler.after('inline', 'pewit_task_lists', (state: CoreState) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i += 1) {
      const inline = tokens[i];
      if (inline?.type !== 'inline') continue;
      if (tokens[i - 1]?.type !== 'paragraph_open' || tokens[i - 2]?.type !== 'list_item_open') {
        continue;
      }
      const first = inline.children?.[0];
      const match = first?.type === 'text' ? /^\[( |x|X)\]\s+/.exec(first.content) : null;
      if (!first || !match) continue;
      first.content = first.content.slice(match[0].length);
      const box = new state.Token('html_inline', '', 0);
      box.content = `<input type="checkbox" disabled${match[1] === ' ' ? '' : ' checked'}> `;
      inline.children?.unshift(box);
      tokens[i - 2]?.attrJoin('class', 'task-list-item');
    }
  });
}

// Raw HTML in the markdown is shown as text, never as markup. Bare web addresses become links.
const renderer = new MarkdownIt({ html: false, linkify: true, breaks: false }).use(taskLists);

/**
 * Markdown to HTML that is safe to show or copy: rendered without raw HTML, then cleaned by
 * `sanitizeHtml`. Tables, task lists, strikethrough, code and links are supported.
 */
export function renderMarkdown(text: string): string {
  return sanitizeHtml(renderer.render(text));
}
