// The part of the page that shows what was shared: the article of a doc and the list of todos, as a reader sees
// them. The viewer (`main.ts`) adds its chrome around it (options, contents, footer); Pewit's preview before sharing
// (13G) builds exactly this, from the same payload text, so the two cannot drift apart.

import { bundleNav, wireBundleLinks } from './bundle';
import { enhanceArticle } from './enhance';
import { buildList, localDate, type SharedList } from './list';
import { metaLine } from './meta';
import { missingParts, parseShared, renderMarkdown, type SharedPayload } from './render';
import type { Strings } from './strings';
import { enhanceTasks } from './tasks';

/** A doc of a link: the first one or one that travels with it. */
export interface PageDoc {
  title: string;
  markdown: string;
}

/** The docs of a payload of versions 1 and 2, in their order on the page. */
export function docsOf(payload: SharedPayload): PageDoc[] {
  return [{ title: payload.title, markdown: payload.markdown }, ...payload.docs];
}

/** The rendered, sanitized and enhanced article of one doc. Its words, before the page added any, come with it. */
export function docArticle(markdown: string, t: Strings): { article: HTMLElement; words: string } {
  const article = document.createElement('article');
  article.innerHTML = renderMarkdown(markdown, {
    done: t.taskDone,
    todo: t.taskTodo,
    callouts: t.callouts,
  });
  const words = article.textContent ?? '';
  enhanceArticle(article, {
    notShared: t.notShared,
    table: t.table,
    copy: t.copy,
    copyCode: t.copyCode,
    copied: t.copied,
    copyFailed: t.copyFailed,
  });
  return { article, words };
}

/** Where the page is, for the addresses of links between docs (the key stays in `hash`). */
export interface Here {
  pathname: string;
  hash: string;
}

/** The header (row of docs, title, the line under it) and the article of doc `position` of a link. */
export function docView(
  docs: PageDoc[],
  position: number,
  options: {
    sharedAt: number;
    t: Strings;
    language: string;
    here: Here;
    go: (position: number) => void;
  },
): { head: HTMLElement; article: HTMLElement } {
  const { t, here, go } = options;
  const doc = docs[position] ?? docs[0] ?? { title: '', markdown: '' };
  const { article, words } = docArticle(doc.markdown, t);
  wireBundleLinks(article, docs.length, here, go, t);
  const head = document.createElement('header');
  const nav = bundleNav(
    docs.map((item) => item.title),
    position,
    here,
    go,
    t,
  );
  if (nav) head.append(nav);
  const title = document.createElement('h1');
  title.className = 'title';
  title.textContent = doc.title;
  head.append(title);
  const meta = metaLine(options.sharedAt, words, t, options.language);
  if (meta) head.append(meta);
  return { head, article };
}

/** The header and the checklist of a shared list of todos. `tickId` names where the reader's ticks are kept. */
export function listView(
  list: SharedList,
  options: { t: Strings; language: string; storage: Storage | null; tickId: string },
): { head: HTMLElement; article: HTMLElement; today: string } {
  const { t, language } = options;
  const today = localDate(new Date());
  const article = buildList(list.items, t.list, language, today);
  // One count for the whole list: its groups are one checklist.
  enhanceTasks(article, options.tickId, options.storage, t, Date.now(), 'all');
  const head = document.createElement('header');
  const title = document.createElement('h1');
  title.className = 'title';
  title.textContent = list.title;
  head.append(title);
  const meta = metaLine(list.sharedAt, '', t, language) ?? document.createElement('p');
  meta.className = 'meta';
  if (meta.childNodes.length > 0) meta.append(' · ');
  meta.append(t.list.count(list.items.length));
  head.append(meta);
  return { head, article, today };
}

/** What a reader of a payload will not get, all its docs together (13G). */
export interface PreviewMarks {
  images: number;
  diagrams: number;
  /** Links to files that do not travel with the link: shown as plain text. */
  unlinked: number;
}

/** Reads a payload for the preview: what it is and what the page will leave out. Null when it is not one. */
export function previewOf(
  text: string,
  t: Strings,
): { payload: SharedPayload | SharedList; marks: PreviewMarks } | null {
  const payload = parseShared(text);
  if (payload === null) return null;
  const marks: PreviewMarks = { images: 0, diagrams: 0, unlinked: 0 };
  if (payload.kind === 'todos') return { payload, marks };
  const docs = docsOf(payload);
  for (const doc of docs) {
    const missing = missingParts(doc.markdown);
    marks.images += missing.images;
    marks.diagrams += missing.diagrams;
    const { article } = docArticle(doc.markdown, t);
    wireBundleLinks(article, docs.length, { pathname: '', hash: '' }, () => undefined, t);
    marks.unlinked += article.querySelectorAll('.unlinked').length;
  }
  return { payload, marks };
}
