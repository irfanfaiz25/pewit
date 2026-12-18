import { fromBase64Url, open } from '../format.mjs';
import { parsePayload, renderMarkdown } from './render';
import { languageTag, stringsFor, type Strings } from './strings';
import { enhanceArticle } from './enhance';
import { enhanceTasks } from './tasks';
import { metaLine } from './meta';
import { buildToc } from './toc';
import { buildTools } from './tools';
import { applyPrefs, localStorageOrNull, readPrefs } from './prefs';
import { highlightLater } from './highlighter';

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
  const where = readLocation();
  if (where === null) return showFailure('incomplete', t);

  const loaded = await load(where.id);
  if (typeof loaded === 'string') return showFailure(loaded, t);

  let payload;
  try {
    payload = parsePayload(
      new TextDecoder('utf-8', { fatal: true }).decode(await open(where.key, loaded.blob)),
    );
  } catch {
    // A wrong key and a changed blob look the same, on purpose.
    return showFailure('incomplete', t);
  }
  if (payload === null) return showFailure('incomplete', t);

  document.title = payload.title || 'Pewit';
  const article = element('article');
  article.innerHTML = renderMarkdown(payload.markdown, {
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
  // After the headings have their ids, and before the tasks add their own lines.
  const toc = buildToc(article, { title: payload.title, label: t.onThisPage });
  enhanceTasks(article, where.id, storage, t);

  const head = element('header');
  head.append(element('h1', payload.title, 'title'));
  const meta = metaLine(payload.sharedAt, words, t, language);
  if (meta) head.append(meta);
  head.append(
    buildTools({
      strings: t,
      markdown: payload.markdown,
      title: payload.title,
      prefs,
      storage,
      root: document.documentElement,
    }),
  );

  const layout = element('div', undefined, toc ? 'layout with-toc' : 'layout');
  layout.append(head);
  if (toc) layout.append(toc);
  layout.append(article, footer(t, where.id, loaded.expiresAt, language));
  show([layout]);
  // After the first paint, and only when a block names a language.
  void highlightLater(article);
}

main().catch(() => showFailure('error', stringsFor(navigator.language)));
