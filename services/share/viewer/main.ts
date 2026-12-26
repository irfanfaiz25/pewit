import { fromBase64Url } from '../format.mjs';
import { LinkError, loadShare, openShare, type LoadedShare } from './link';
import { parseShared } from './render';
import { languageTag, stringsFor, type Strings } from './strings';
import { enhanceTasks } from './tasks';
import { buildToc } from './toc';
import { buildTools } from './tools';
import { applyPrefs, localStorageOrNull, readPrefs } from './prefs';
import { highlightLater } from './highlighter';
import { docAddress, docFromSearch } from './bundle';
import { hideDoneSwitch, listMarkdown, type SharedList } from './list';
import { guardPrint } from './print';
import { docView, docsOf, listView, type PageDoc } from './page';

// The viewer (D-078): reads the key from the #fragment, fetches the ciphertext from this origin, decrypts it with
// WebCrypto and shows it. The fragment is never sent to a server. A doc or a list of todos needs one request, to
// `/api/v1/shares/<id>`; a list of findings also asks for its pictures and answers under the same address (`link.ts`).

const REPORT_URL = 'https://github.com/irfanfaiz25/pewit/issues/new';

type Failure = 'gone' | 'incomplete' | 'offline' | 'error' | 'newer' | 'preparing';

declare const __FINDINGS_URL__: string | undefined;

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
    newer: [t.newerTitle, t.newerBody],
    preparing: [t.preparingTitle, t.preparingBody],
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
  guardPrint();
  const found = readLocation();
  if (found === null) return showFailure('incomplete', t);

  let loaded: LoadedShare;
  try {
    loaded = await loadShare(found.id);
  } catch (failure) {
    const why = failure instanceof LinkError ? failure.trouble : 'error';
    return showFailure(why === 'gone' || why === 'offline' ? why : 'error', t);
  }

  let text: string;
  try {
    text = await openShare(found.key, loaded.blob);
  } catch {
    // A wrong key and a changed blob look the same, on purpose.
    return showFailure('incomplete', t);
  }
  const version = versionOf(text);
  if (version === 4)
    return showFindings(text, {
      ...{ id: found.id, key: found.key, expiresAt: loaded.expiresAt },
      ...{ prefs, storage, language, t },
    });
  const payload = parseShared(text);
  if (payload === null) return showFailure(version > 4 ? 'newer' : 'incomplete', t);
  if (payload.kind === 'todos') {
    showList(payload, { id: found.id, expiresAt: loaded.expiresAt, prefs, storage, language, t });
    return;
  }

  // The doc that was shared, then the docs that travel with it (D-090); `?doc=N` says which one is open.
  const docs = docsOf(payload);
  const draw = (position: number): void => {
    showDoc(docs, position, {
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

/** The version of a payload; one after 4 is newer than this page, which was open or kept since before a deploy. */
function versionOf(text: string): number {
  try {
    const { v } = JSON.parse(text) as { v?: unknown };
    return typeof v === 'number' ? v : 0;
  } catch {
    return 0;
  }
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
function showDoc(docs: PageDoc[], position: number, view: View): void {
  const { t, prefs, storage, language } = view;
  const doc = docs[position] ?? docs[0];
  if (doc === undefined) return;
  document.title = doc.title || 'Pewit';
  const here = { pathname: location.pathname, hash: location.hash };
  const { head, article } = docView(docs, position, {
    sharedAt: view.sharedAt,
    t,
    language,
    here,
    go: view.go,
  });
  // After the headings have their ids, and before the tasks add their own lines.
  const toc = buildToc(article, { title: doc.title, label: t.onThisPage });
  // Each doc keeps its own ticks; the first one keeps the name it always had, so older ticks still count.
  enhanceTasks(article, position === 0 ? view.id : `${view.id}.${position}`, storage, t);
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
  const { head, article, today } = listView(list, { t, language, storage, tickId: view.id });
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

/** Shows a shared list of findings (19G). Its script is a file of its own, fetched now; in tests it is imported directly. */
async function showFindings(
  text: string,
  view: Pick<View, 'id' | 'expiresAt' | 'prefs' | 'storage' | 'language' | 't'> & {
    key: Uint8Array;
  },
): Promise<void> {
  const { t, prefs, storage, language, id } = view;
  let page: typeof import('./findings-page');
  try {
    page =
      typeof __FINDINGS_URL__ === 'string'
        ? ((await import(/* @vite-ignore */ __FINDINGS_URL__)) as typeof page)
        : await import('./findings-page');
  } catch {
    return showFailure('error', t);
  }
  const parts = await page.openFindings(text, {
    ...{ id, key: view.key, expiresAt: view.expiresAt, storage, language },
    tools: (source) =>
      buildTools({ strings: t, prefs, storage, root: document.documentElement, ...source }),
    footer: (expiresAt) => footer(t, id, expiresAt, language),
  });
  if (typeof parts === 'string') return showFailure(parts, t);
  const layout = element('div', undefined, 'layout');
  layout.append(...parts);
  show([layout]);
}

main().catch(() => showFailure('error', stringsFor(navigator.language)));
