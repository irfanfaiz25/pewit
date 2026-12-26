// A shared list of findings (Phase 19, D-157): payload version 4. Pewit's preview shows it with this code now (19F); the
// developer's page (19G) builds on the same, with marking and the pictures from the service. Built from DOM nodes and
// `textContent` only, never from HTML, so what a tester typed can hold nothing but text.

import { metaLine, type MetaStrings } from './meta';

/** The most findings a list holds. Pewit stops at the same number. */
export const MAX_FINDINGS = 500;

export type FindingState = 'open' | 'fixed' | 'done';
export type FindingKind = 'issue' | 'idea' | 'question';

export interface SharedPicture {
  file: string;
  width: number;
  height: number;
}

export interface SharedFinding {
  key: string;
  kind: FindingKind;
  title: string;
  expected: string;
  note: string;
  project: string;
  app: string;
  address: string;
  page: string;
  system: string;
  foundAt: number;
  state: FindingState;
  round: number;
  by: string;
  picture: SharedPicture | null;
}

export interface SharedFindings {
  v: 4;
  kind: 'findings';
  title: string;
  sharedAt: number;
  answers: boolean;
  /** Its pictures are still on their way; there is nothing to show yet. */
  preparing: boolean;
  items: SharedFinding[];
}

export interface FindingStrings extends MetaStrings {
  count: (total: number, done: number) => string;
  empty: string;
  kinds: Record<FindingKind, string>;
  states: Record<FindingState, string>;
  returned: string;
  fixedBy: (name: string) => string;
  expected: string;
  note: string;
  found: (date: string) => string;
  picture: (title: string) => string;
  pictureGone: string;
}

const en: FindingStrings = {
  updated: (date) => `Updated ${date}`,
  readTime: (minutes) => `${minutes} min read`,
  count: (total, done) =>
    `${total === 1 ? '1 finding' : `${total} findings`}${done > 0 ? `, ${done} done` : ''}`,
  empty: 'There is nothing in this list now.',
  kinds: { issue: 'Issue', idea: 'Idea', question: 'Question' },
  states: { open: 'Not done', fixed: 'Fixed', done: 'Done' },
  returned: 'Returned',
  fixedBy: (name) => `Fixed by ${name}`,
  expected: 'Expected',
  note: 'Why it came back',
  found: (date) => `Found ${date}`,
  picture: (title) => `Picture of “${title}”`,
  pictureGone: 'The picture could not be opened.',
};

const id: FindingStrings = {
  updated: (date) => `Diperbarui ${date}`,
  readTime: (minutes) => `${minutes} menit baca`,
  count: (total, done) => `${total} temuan${done > 0 ? `, ${done} selesai` : ''}`,
  empty: 'Belum ada apa-apa di daftar ini.',
  kinds: { issue: 'Masalah', idea: 'Ide', question: 'Pertanyaan' },
  states: { open: 'Belum selesai', fixed: 'Diperbaiki', done: 'Selesai' },
  returned: 'Dikembalikan',
  fixedBy: (name) => `Diperbaiki oleh ${name}`,
  expected: 'Seharusnya',
  note: 'Alasan dikembalikan',
  found: (date) => `Ditemukan ${date}`,
  picture: (title) => `Gambar “${title}”`,
  pictureGone: 'Gambar tidak dapat dibuka.',
};

export const findingStrings = (language: string | undefined): FindingStrings =>
  /^id(-|$)/i.test(language ?? '') ? id : en;

const KEY = /^[0-9a-f]{16}$/;
const FILE = /^[A-Za-z0-9_-]{1,64}$/;
const isOneOf = <T extends string>(value: unknown, all: readonly T[]): value is T =>
  all.includes(value as T);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** The picture of a finding, null when it has none, or undefined when it is not what Pewit makes. */
function readPicture(value: unknown): SharedPicture | null | undefined {
  if (value === undefined) return null;
  if (typeof value !== 'object' || value === null) return undefined;
  const { file, width, height } = value as Record<string, unknown>;
  if (typeof file !== 'string' || !FILE.test(file) || !isCount(width) || !isCount(height))
    return undefined;
  return { file, width, height };
}

const TEXTS = ['expected', 'note', 'project', 'app', 'address', 'page', 'system', 'by'] as const;

/** One finding, or null when it is not what Pewit makes. */
function readFinding(value: unknown): SharedFinding | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const { key, kind, title, foundAt, state, round } = data;
  if (typeof key !== 'string' || !KEY.test(key) || typeof title !== 'string') return null;
  if (!isOneOf(kind, ['issue', 'idea', 'question'])) return null;
  if (!isOneOf(state, ['open', 'fixed', 'done'])) return null;
  if (typeof foundAt !== 'number' || !isCount(round)) return null;
  const picture = readPicture(data['picture']);
  if (picture === undefined) return null;
  const texts: Record<(typeof TEXTS)[number], string> = {
    ...{ expected: '', note: '', project: '', app: '', address: '', page: '', system: '', by: '' },
  };
  for (const name of TEXTS) {
    const text = data[name] ?? '';
    if (typeof text !== 'string') return null;
    texts[name] = text;
  }
  return { key, kind, title, foundAt, state, round, picture, ...texts };
}

/** A version 4 payload, or null when it is not one this page understands. */
export function parseFindings(text: string): SharedFindings | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, kind, title, sharedAt, answers, preparing, items } = data as Record<string, unknown>;
  if (v !== 4 || kind !== 'findings' || typeof title !== 'string') return null;
  if (typeof sharedAt !== 'number' || typeof answers !== 'boolean') return null;
  if (!Array.isArray(items) || items.length > MAX_FINDINGS) return null;
  const found: SharedFinding[] = [];
  const keys = new Set<string>();
  for (const value of items) {
    const item = readFinding(value);
    if (item === null || keys.has(item.key)) return null;
    keys.add(item.key);
    found.push(item);
  }
  return { v, kind, title, sharedAt, answers, preparing: preparing === true, items: found };
}

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== undefined) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** Runs `then` once, when the element comes near the screen; at once where that cannot be told. */
export function whenNear(element: Element, then: () => void): void {
  if (typeof IntersectionObserver === 'undefined') {
    then();
    return;
  }
  const watcher = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watcher.disconnect();
      then();
    },
    { rootMargin: '600px' },
  );
  watcher.observe(element);
}

/** What its state is called: a finding that is open again was returned. */
export function stateName(item: SharedFinding, t: FindingStrings): string {
  if (item.state === 'open' && item.round > 1) return t.returned;
  if (item.state === 'fixed' && item.by) return t.fixedBy(item.by);
  return t.states[item.state];
}

function labelled(label: string, text: string): HTMLElement {
  const line = node('p', 'said');
  line.append(node('strong', undefined, label), ' ', text);
  return line;
}

function pictureNode(
  item: SharedFinding,
  picture: SharedPicture,
  t: FindingStrings,
  load: (file: string) => Promise<string>,
): HTMLElement {
  const figure = node('figure', 'shot');
  const image = node('img');
  image.alt = t.picture(item.title);
  // Its room is kept before it is there, so nothing jumps.
  image.width = picture.width;
  image.height = picture.height;
  const gone = () => figure.replaceChildren(node('p', 'gone', t.pictureGone));
  image.addEventListener('error', gone);
  figure.append(image);
  whenNear(figure, () => {
    load(picture.file).then((address) => {
      image.src = address;
    }, gone);
  });
  return figure;
}

function findingNode(
  item: SharedFinding,
  number: number,
  t: FindingStrings,
  language: string,
  load: (file: string) => Promise<string>,
): HTMLElement {
  const card = node('li', `finding is-${item.state}`);
  const top = node('p', 'top');
  top.append(node('span', 'number', String(number)));
  top.append(node('span', 'about', [t.kinds[item.kind], item.project].filter(Boolean).join(' · ')));
  top.append(node('span', 'state', stateName(item, t)));
  card.append(top, node('h2', undefined, item.title));
  if (item.note) card.append(labelled(t.note, item.note));
  if (item.expected) card.append(labelled(t.expected, item.expected));
  if (item.picture) card.append(pictureNode(item, item.picture, t, load));
  const place = node('p', 'place');
  const date = new Date(item.foundAt);
  const when = Number.isNaN(date.getTime())
    ? ''
    : t.found(new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date));
  place.textContent = [item.app, item.page, item.address, item.system, when]
    .filter(Boolean)
    .join(' · ');
  if (place.textContent) card.append(place);
  return card;
}

/** The header and the cards of a list of findings. `load` gives the address of a picture, by the name in the list. */
export function findingsView(
  list: SharedFindings,
  options: { language: string; load: (file: string) => Promise<string> },
): { head: HTMLElement; article: HTMLElement } {
  const t = findingStrings(options.language);
  const head = node('header');
  head.append(node('h1', 'title', list.title));
  const meta = metaLine(list.sharedAt, '', t, options.language) ?? node('p', 'meta');
  if (meta.childNodes.length > 0) meta.append(' · ');
  const done = list.items.filter((item) => item.state === 'done').length;
  meta.append(t.count(list.items.length, done));
  head.append(meta);
  const article = node('article', 'findings');
  if (list.items.length === 0) article.append(node('p', undefined, t.empty));
  const cards = node('ol');
  list.items.forEach((item, index) =>
    cards.append(findingNode(item, index + 1, t, options.language, options.load)),
  );
  article.append(cards);
  return { head, article };
}
