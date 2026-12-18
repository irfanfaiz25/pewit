import { fromBase64Url, open } from '../format.mjs';
import { parseShared, renderMarkdown } from './render';
import { languageTag, stringsFor, type Strings } from './strings';
import { enhanceArticle } from './enhance';
import { enhanceTasks } from './tasks';
import { metaLine } from './meta';
import { buildToc } from './toc';
import { buildTools } from './tools';
import { applyPrefs, localStorageOrNull, readPrefs } from './prefs';
import { highlightLater } from './highlighter';
import { bundleNav, docAddress, docFromSearch, wireBundleLinks } from './bundle';
import { buildList, hideDoneSwitch, listMarkdown, localDate, type SharedList } from './list';

// The viewer (D-078): reads the key from the #fragment, fetches the ciphertext from this origin, decrypts it with
// WebCrypto and shows it. The fragment is never sent to a server, and nothing leaves this page but one request to
// `/api/v1/shares/<id>`.

const REPORT_URL = 'https://github.com/irfanfaiz25/pewit/issues/new';

type Failure = 'gone' | 'incomplete' | 'offline' | 'error';

const app = document.getElementById('app');

function show(parts: HTMLElement[]): void {
  app?.replaceChildren(...parts);
}

function element(tag: string, text?: string, className?: string): HTMLElement {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className !== undefined) node.className = className;
  return node;
}

function notice(title: string, body: string): void {
  const box = element('section', undefined, 'notice');
  box.append(element('h1', title), element('p', body));
  show([box]);
}

function showFailure(kind: Failure, t: Strings): void {
  const messages: Record<Failure, [string, string]> = {
    gone: [t.goneTitle, t.goneBody],
    incomplete: [t.incompleteTitle, t.incompleteBody],
    offline: [t.offlineTitle, t.offlineBody],
    error: [t.errorTitle, t.errorBody],
  };
  const [title, body] = messages[kind];
  document.title = title;
  notice(title, body);
}

/** The id from `/d/<id>`, and the key from `#<key>`, or null for a link that lacks either. */
function readLocation(): { id: string; key: Uint8Array } | null {
  const id = /^\/d\/([^/]+)$/.exec(location.pathname)?.[1];
  if (id === undefined) return null;
  try {
    const key = fromBase64Url(location.hash.slice(1));
    return key.length === 32 ? { id, key } : null;
  } catch {
    return null;
  }
}

async function load(id: string): Promise<{ blob: Uint8Array; expiresAt: number } | Failure> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/shares/${id}`, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    return 'offline';
  }
  if (response.status === 404) return 'gone';
  if (!response.ok) return 'error';
  return {
    blob: new Uint8Array(await response.arrayBuffer()),
    expiresAt: Number(response.headers.get('x-pewit-expires-at')),
  };
}

function footer(t: Strings, id: string, expiresAt: number, language: string): HTMLElement {
  const bar = element('footer');
  if (Number.isFinite(expiresAt) && expiresAt > 0) {
    const date = new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(
      new Date(expiresAt),
    );
    bar.append(element('p', t.endsOn(date)));
  }
  bar.append(element('p', t.sharedWith));
  // A report names the link by its id only: the key after the # stays with whoever has the link.
  const report = element('a', t.report) as HTMLAnchorElement;
  report.href = `${REPORT_URL}?title=${encodeURIComponent(`Report share ${id}`)}`;
  report.rel = 'noopener noreferrer';
  bar.append(element('p'));
  bar.lastElementChild?.append(report);
  return bar;
}

async function main(): Promise<void> {
  // The reader's theme and text size first, so even an error page is shown the way they like it.
  const storage = localStorageOrNull();
  const prefs = readPrefs(storage);
  applyPrefs(document.documentElement, prefs);
  const language = navigator.language || 'en';
  const t = stringsFor(language);
  // Screen readers pick their voice, and browsers their hyphenation and quotes, from this.
  document.documentElement.lang = languageTag(language);
  const found = readLocation();
  if (found === null) return showFailure('incomplete', t);

  const loaded = await load(found.id);
  if (typeof loaded === 'string') return showFailure(loaded, t);

  let payload;
  try {
    payload = parseShared(
      new TextDecoder('utf-8', { fatal: true }).decode(await open(found.key, loaded.blob)),
    );
  } catch {
    // A wrong key and a changed blob look the same, on purpose.
    return showFailure('incomplete', t);
  }
  if (payload === null) return showFailure('incomplete', t);
  if (payload.kind === 'todos') {
    showList(payload, { id: found.id, expiresAt: loaded.expiresAt, prefs, storage, language, t });
    return;
  }

  // The doc that was shared, then the docs that travel with it (D-090); `?doc=N` says which one is open.
  const docs = [{ title: payload.title, markdown: payload.markdown }, ...payload.docs];
  const draw = (position: number): void => {
    const doc = docs[position] ?? docs[0];
    if (doc === undefined) return;
    showDoc(doc, position, {
      id: found.id,
      expiresAt: loaded.expiresAt,
      sharedAt: payload.sharedAt,
      titles: docs.map((item) => item.title),
      prefs,
      storage,
      language,
      t,
      go: (target) => {
        history.pushState(null, '', docAddress(location, target));
        draw(target);
        window.scrollTo(0, 0);
      },
    });
  };
  window.addEventListener('popstate', () => draw(docFromSearch(location.search, docs.length)));
  draw(docFromSearch(location.search, docs.length));
}

interface View {
  id: string;
  expiresAt: number;
  sharedAt: number;
  /** The titles of every doc of the link, in order. */
  titles: string[];
  prefs: ReturnType<typeof readPrefs>;
  storage: Storage | null;
  language: string;
  t: Strings;
  /** Opens another doc of the link. */
  go: (position: number) => void;
}

/** Shows one doc of the link: the same page for a link of one doc or of several. */
function showDoc(doc: { title: string; markdown: string }, position: number, view: View): void {
  const { t, prefs, storage, language } = view;
  document.title = doc.title || 'Pewit';
  const article = element('article');
  article.innerHTML = renderMarkdown(doc.markdown, {
    done: t.taskDone,
    todo: t.taskTodo,
    callouts: t.callouts,
  });
  // The doc's own words, before the page adds buttons and labels of its own.
  const words = article.textContent ?? '';
  enhanceArticle(article, {
    notShared: t.notShared,
    table: t.table,
    copy: t.copy,
    copyCode: t.copyCode,
    copied: t.copied,
    copyFailed: t.copyFailed,
  });
  const here = { pathname: location.pathname, hash: location.hash };
  wireBundleLinks(article, view.titles.length, here, view.go, t);
  // After the headings have their ids, and before the tasks add their own lines.
  const toc = buildToc(article, { title: doc.title, label: t.onThisPage });
  // Each doc keeps its own ticks; the first one keeps the name it always had, so older ticks still count.
  enhanceTasks(article, position === 0 ? view.id : `${view.id}.${position}`, storage, t);

  const head = element('header');
  const nav = bundleNav(view.titles, position, here, view.go, t);
  if (nav) head.append(nav);
  head.append(element('h1', doc.title, 'title'));
  const meta = metaLine(view.sharedAt, words, t, language);
  if (meta) head.append(meta);
  head.append(
    buildTools({
      strings: t,
      markdown: doc.markdown,
      title: doc.title,
      prefs,
      storage,
      root: document.documentElement,
    }),
  );

  const layout = element('div', undefined, toc ? 'layout with-toc' : 'layout');
  layout.append(head);
  if (toc) layout.append(toc);
  layout.append(article, footer(t, view.id, view.expiresAt, language));
  show([layout]);
  // After the first paint, and only when a block names a language.
  void highlightLater(article);
}

/** Shows a shared list of todos (13E): one page, grouped by due date, with the reader's own ticks. */
function showList(
  list: SharedList,
  view: Pick<View, 'id' | 'expiresAt' | 'prefs' | 'storage' | 'language' | 't'>,
): void {
  const { t, prefs, storage, language } = view;
  document.title = list.title || 'Pewit';
  const today = localDate(new Date());
  const article = buildList(list.items, t.list, language, today);
  // One count for the whole list: its groups are one checklist.
  enhanceTasks(article, view.id, storage, t, Date.now(), 'all');

  const head = element('header');
  head.append(element('h1', list.title, 'title'));
  const meta = metaLine(list.sharedAt, '', t, language);
  const count = t.list.count(list.items.length);
  if (meta) meta.append(' · ', count);
  head.append(meta ?? element('p', count, 'meta'));
  const tools = buildTools({
    strings: t,
    markdown: listMarkdown(list.title, list.items, t.list, language, today),
    title: list.title,
    prefs,
    storage,
    root: document.documentElement,
  });
  tools.append(hideDoneSwitch(article, t.list));
  head.append(tools);

  const layout = element('div', undefined, 'layout');
  layout.append(head, article, footer(t, view.id, view.expiresAt, language));
  show([layout]);
}

main().catch(() => showFailure('error', stringsFor(navigator.language)));
