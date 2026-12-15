import MarkdownIt from 'markdown-it';

type Renderer = InstanceType<typeof MarkdownIt>;
type CoreRule = Parameters<Renderer['core']['ruler']['after']>[2];
type CoreState = Parameters<CoreRule>[0];
type Token = ReturnType<Renderer['parse']>[number];

/**
 * Headings get an `id` so a link like `[see](#how-to-read)` can go to them. The id carries this
 * prefix, so no heading can ever take the id of something in the app itself (`root`, `location`...).
 */
export const ANCHOR_PREFIX = 'user-content-';

export interface Heading {
  /** The anchor name, GitHub style: `## Goals & plans` is `goals--plans`. Empty when there is none. */
  slug: string;
  /** The line of the heading in the markdown, from 0. */
  line: number;
  level: number;
  text: string;
}

/**
 * The anchor name GitHub makes of a heading's text: lower case, everything except letters, digits,
 * underscores, hyphens and spaces dropped, spaces turned into hyphens.
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-');
}

/** The words of a heading as they are read: code, text and breaks, without the markup. */
function plainText(children: Token[]): string {
  let text = '';
  for (const child of children) {
    if (child.type === 'text' || child.type === 'code_inline') text += child.content;
    else if (child.type === 'softbreak' || child.type === 'hardbreak') text += ' ';
    else if (child.type === 'image') text += child.content;
  }
  return text;
}

/** Every heading of a parsed document, with its anchor. A repeated name gets `-1`, `-2`, ... */
function collectHeadings(tokens: Token[]): { open: Token; heading: Heading }[] {
  const seen = new Map<string, number>();
  const found: { open: Token; heading: Heading }[] = [];
  tokens.forEach((open, index) => {
    if (open.type !== 'heading_open') return;
    const inline = tokens[index + 1];
    const text = inline?.type === 'inline' ? plainText(inline.children ?? []) : '';
    const base = slugify(text);
    let slug = base;
    if (base !== '') {
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      if (count > 0) slug = `${base}-${count}`;
    }
    found.push({
      open,
      heading: { slug, line: open.map?.[0] ?? 0, level: Number(open.tag.slice(1)), text },
    });
  });
  return found;
}

/** `- [ ] task` and `- [x] task` become checkboxes that cannot be changed. */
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

/** Gives every heading its `id`. */
function headingIds(md: Renderer): void {
  md.core.ruler.after('inline', 'pewit_heading_ids', (state: CoreState) => {
    for (const { open, heading } of collectHeadings(state.tokens)) {
      if (heading.slug !== '') open.attrSet('id', `${ANCHOR_PREFIX}${heading.slug}`);
    }
  });
}

// Raw HTML in the markdown is shown as text, never as markup. Bare web addresses become links.
export const renderer: Renderer = new MarkdownIt({ html: false, linkify: true, breaks: false })
  .use(taskLists)
  .use(headingIds);

/** The headings of a markdown text, in order, with the anchors the reading view gives them. */
export function headingsOf(text: string): Heading[] {
  return collectHeadings(renderer.parse(text, {})).map(({ heading }) => heading);
}

/** The heading an anchor (`#goals`, as written in a link) names. Case and %-escapes are forgiven. */
export function headingForAnchor(text: string, anchor: string): Heading | null {
  let wanted = anchor.replace(/^#/, '');
  try {
    wanted = decodeURIComponent(wanted);
  } catch {
    // A broken escape is taken as it is.
  }
  const headings = headingsOf(text);
  return (
    headings.find((heading) => heading.slug !== '' && heading.slug === wanted) ??
    headings.find((heading) => heading.slug !== '' && heading.slug === wanted.toLowerCase()) ??
    null
  );
}
