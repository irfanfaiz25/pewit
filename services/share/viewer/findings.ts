// A shared list of findings (Phase 19, D-157): payload version 4. Pewit's preview (19F) and the developer's page
// (`board.ts`, 19G) draw the cards with this same code; the page adds marking. Built from DOM nodes and
// `textContent` only, never from HTML, so what a tester typed can hold nothing but text.

import { cleanName, cleanText, type SayKind } from './answers';
import { metaLine, type MetaStrings } from './meta';

/** The most findings a list holds. Pewit stops at the same number. */
export const MAX_FINDINGS = 500;
/** The most pictures of a finding beside its first, and the most messages it comes with (D-174). */
export const MAX_MORE = 5;
export const MAX_TALK = 6;

export type FindingState = 'open' | 'fixed' | 'done';
export type FindingKind = 'issue' | 'idea' | 'question';

export interface SharedPicture {
  file: string;
  width: number;
  height: number;
}

/** One message about a finding: a developer asked or objected, or the tester replied. */
export interface Message {
  /** The id of a developer's text (`Say.id`), so the page does not show one twice that is still in an answer too. */
  id: string | null;
  from: 'developer' | 'tester';
  kind: SayKind | 'reply';
  by: string;
  text: string;
  /** Null while Pewit has not read it. */
  at: number | null;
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
  /** The answer that is in `state` already (D-164). It says nothing any more, whatever the tester did since. */
  seen: string | null;
  /** The first picture, the only one an older page or app knows. */
  picture: SharedPicture | null;
  more: SharedPicture[];
  urgent: boolean;
  /** The last messages, the oldest first. */
  talk: Message[];
}

export interface SharedFindings {
  v: 4;
  kind: 'findings';
  title: string;
  sharedAt: number;
  answers: boolean;
  /** Whether this Pewit reads texts (answer version 2). An older one does not say so, and is never sent one. */
  replies: boolean;
  /** Its pictures are still on their way; there is nothing to show yet. */
  preparing: boolean;
  items: SharedFinding[];
}

/** Who says what in a message, the name first. */
export interface VoiceStrings {
  asked: (name: string) => string;
  intended: (name: string) => string;
  replied: string;
}

export interface FindingStrings extends MetaStrings, VoiceStrings {
  count: (total: number, done: number) => string;
  empty: string;
  kinds: Record<FindingKind, string>;
  states: Record<FindingState, string>;
  returned: string;
  urgent: string;
  fixedBy: (name: string) => string;
  expected: string;
  note: string;
  found: (date: string) => string;
  picture: (title: string) => string;
  pictureGone: string;
  pictureAgain: string;
  /** On paper, for a picture that had not been fetched. */
  pictureLater: string;
  /** The name of the list of messages. */
  talk: string;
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
  urgent: 'Urgent',
  fixedBy: (name) => `Fixed by ${name}`,
  expected: 'Expected',
  note: 'Why it came back',
  found: (date) => `Found ${date}`,
  picture: (title) => `Picture of “${title}”`,
  pictureGone: 'The picture could not be opened.',
  pictureAgain: 'Try again',
  pictureLater: 'The picture was not loaded yet. Use Export, PDF on the page.',
  talk: 'Messages',
  asked: (name) => `${name || 'Somebody'} asks`,
  intended: (name) => `${name || 'Somebody'} says it’s meant to be like this`,
  replied: 'Replied',
};

const id: FindingStrings = {
  updated: (date) => `Diperbarui ${date}`,
  readTime: (minutes) => `${minutes} menit baca`,
  count: (total, done) => `${total} temuan${done > 0 ? `, ${done} selesai` : ''}`,
  empty: 'Belum ada apa-apa di daftar ini.',
  kinds: { issue: 'Masalah', idea: 'Ide', question: 'Pertanyaan' },
  states: { open: 'Belum selesai', fixed: 'Diperbaiki', done: 'Selesai' },
  returned: 'Dikembalikan',
  urgent: 'Mendesak',
  fixedBy: (name) => `Diperbaiki oleh ${name}`,
  expected: 'Seharusnya',
  note: 'Alasan dikembalikan',
  found: (date) => `Ditemukan ${date}`,
  picture: (title) => `Gambar “${title}”`,
  pictureGone: 'Gambar tidak dapat dibuka.',
  pictureAgain: 'Coba lagi',
  pictureLater: 'Gambar belum dimuat. Pakai Ekspor, PDF di halaman ini.',
  talk: 'Pesan',
  asked: (name) => `${name || 'Seseorang'} bertanya`,
  intended: (name) => `${name || 'Seseorang'} bilang memang begitu`,
  replied: 'Dibalas',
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

/** All pictures of a finding, in their order. */
export const picturesOf = ({ picture, more }: SharedFinding): SharedPicture[] =>
  picture ? [picture, ...more] : [];

/** The pictures after the first, or null when they are not what Pewit makes. */
function readMore(value: unknown, first: SharedPicture | null): SharedPicture[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_MORE) return null;
  if (first === null && value.length > 0) return null;
  const more = value.map(readPicture);
  return more.every((picture) => picture != null) ? more : null;
}

/** One message, or null for one this page does not know: the finding is shown without it. */
function readMessage(value: unknown): Message | null {
  if (typeof value !== 'object' || value === null) return null;
  const { id = null, from, kind, by = '', text, at } = value as Record<string, unknown>;
  const kinds = from === 'developer' ? (['question', 'intended'] as const) : (['reply'] as const);
  if (!isOneOf(from, ['developer', 'tester']) || !isOneOf(kind, kinds)) return null;
  if ((id !== null && typeof id !== 'string') || typeof by !== 'string') return null;
  if (typeof text !== 'string' || typeof at !== 'number') return null;
  return { id, from, kind, by: cleanName(by), text: cleanText(text), at };
}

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
  const more = readMore(data['more'], picture);
  const talk = data['talk'] ?? [];
  if (more === null || !Array.isArray(talk)) return null;
  const texts: Record<(typeof TEXTS)[number], string> = {
    ...{ expected: '', note: '', project: '', app: '', address: '', page: '', system: '', by: '' },
  };
  for (const name of TEXTS) {
    const text = data[name] ?? '';
    if (typeof text !== 'string') return null;
    texts[name] = text;
  }
  const seen = data['seen'] ?? null;
  if (seen !== null && typeof seen !== 'string') return null;
  return {
    ...{ key, kind, title, foundAt, state, round, seen, picture, more, ...texts },
    urgent: data['urgent'] === true,
    talk: talk.flatMap((one) => readMessage(one) ?? []).slice(-MAX_TALK),
  };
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
  const fields = data as Record<string, unknown>;
  const { v, kind, title, sharedAt, answers, preparing, items } = fields;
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
  return {
    ...{ v, kind, title, sharedAt, answers, items: found },
    replies: fields['replies'] === true,
    preparing: preparing === true,
  };
}

export function node<K extends keyof HTMLElementTagNameMap>(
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

/** Whether it cannot wait. Once it is done the mark says nothing (D-175). Pewit sends these first. */
export const isUrgent = (item: SharedFinding): boolean => item.urgent && item.state !== 'done';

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

/** The picture of a card. `show` fetches it now, and settles when it is there or could not be opened. */
export interface Shot {
  figure: HTMLElement;
  show: () => Promise<void>;
}

export function pictureShot(
  item: SharedFinding,
  picture: SharedPicture,
  t: FindingStrings,
  load: (file: string) => Promise<string>,
): Shot {
  const figure = node('figure', 'shot');
  const image = node('img');
  image.alt = t.picture(item.title);
  // Its room is kept before it is there, so nothing jumps.
  image.width = picture.width;
  image.height = picture.height;
  const later = node('p', 'later', t.pictureLater);
  let shown: Promise<void> | null = null;

  const fail = () => {
    shown = null;
    figure.classList.remove('ready');
    const again = node('button', 'again', t.pictureAgain);
    again.type = 'button';
    again.addEventListener('click', () => void show());
    figure.replaceChildren(node('p', 'gone', t.pictureGone), again);
  };
  const show = (): Promise<void> => {
    shown ??= (async () => {
      figure.replaceChildren(image, later);
      try {
        image.src = await load(picture.file);
        figure.classList.add('ready');
        // So that it is on the paper too; a browser that cannot say so has the `error` event.
        await image.decode?.();
      } catch {
        fail();
      }
    })();
    return shown;
  };
  image.addEventListener('error', fail);
  figure.append(image, later);
  whenNear(figure, () => void show());
  return { figure, show };
}

function isWebAddress(text: string): boolean {
  try {
    return /^https?:\/\//i.test(text) && ['http:', 'https:'].includes(new URL(text).protocol);
  } catch {
    return false;
  }
}

/** Where it was seen. A web address opens the page; anything else is only text. */
function placeNode(item: SharedFinding, t: FindingStrings, language: string): HTMLElement | null {
  const date = new Date(item.foundAt);
  const when = Number.isNaN(date.getTime())
    ? ''
    : t.found(new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date));
  const parts = [item.app, item.page, item.address, item.system, when].filter(Boolean);
  if (parts.length === 0) return null;
  const place = node('p', 'place');
  parts.forEach((part, index) => {
    if (index > 0) place.append(' · ');
    if (part !== item.address || !isWebAddress(part)) {
      place.append(part);
      return;
    }
    const link = node('a', undefined, part);
    link.href = part;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    place.append(link);
  });
  return place;
}

/** What a message is, with who wrote it. The tester's own have no name, on the page as in what Pewit sends. */
export function voice({ kind, by }: Message, t: VoiceStrings): string {
  if (kind === 'reply') return t.replied;
  return kind === 'question' ? t.asked(by) : t.intended(by);
}

/** The messages, the oldest first. What was written is only ever text: no links, no Markdown. */
function talkNode(talk: Message[], t: FindingStrings, language: string): HTMLElement {
  const list = node('ul', 'talk');
  list.setAttribute('aria-label', t.talk);
  const time = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  for (const message of talk) {
    const line = node('li', `from-${message.from}`);
    const head = node('p', 'voice');
    head.append(node('strong', undefined, voice(message, t)));
    const at = new Date(message.at ?? NaN);
    if (!Number.isNaN(at.getTime())) head.append(` · ${time.format(at)}`);
    line.append(head, node('p', 'words', message.text));
    list.append(line);
  }
  return list;
}

/** One card. `actions` is what a reader can do with it, on the page only. */
export function findingNode(
  item: SharedFinding,
  number: number,
  options: { t: FindingStrings; language: string; shot: Shot | null; actions?: HTMLElement },
): HTMLElement {
  const { t, shot, actions } = options;
  const card = node('li', `finding is-${item.state}`);
  const top = node('p', 'top');
  top.append(node('span', 'number', String(number)));
  if (isUrgent(item)) top.append(node('span', 'urgent', t.urgent));
  top.append(node('span', 'about', [t.kinds[item.kind], item.project].filter(Boolean).join(' · ')));
  top.append(node('span', 'state', stateName(item, t)));
  card.append(top, node('h2', undefined, item.title));
  if (item.note) card.append(labelled(t.note, item.note));
  if (item.expected) card.append(labelled(t.expected, item.expected));
  if (shot) card.append(shot.figure);
  const place = placeNode(item, t, options.language);
  if (place) card.append(place);
  if (item.talk.length > 0) card.append(talkNode(item.talk, t, options.language));
  if (actions) card.append(actions);
  return card;
}

/** The title and the line under it. */
export function findingsHead(list: SharedFindings, language: string): HTMLElement {
  const t = findingStrings(language);
  const head = node('header');
  head.append(node('h1', 'title', list.title));
  const meta = metaLine(list.sharedAt, '', t, language) ?? node('p', 'meta');
  if (meta.childNodes.length > 0) meta.append(' · ');
  const done = list.items.filter((item) => item.state === 'done').length;
  meta.append(t.count(list.items.length, done));
  head.append(meta);
  return head;
}

/** The header and the cards of a list of findings. `load` gives the address of a picture, by the name in the list. */
export function findingsView(
  list: SharedFindings,
  options: { language: string; load: (file: string) => Promise<string> },
): { head: HTMLElement; article: HTMLElement } {
  const { language, load } = options;
  const t = findingStrings(language);
  const article = node('article', 'findings');
  if (list.items.length === 0) article.append(node('p', undefined, t.empty));
  const cards = node('ol');
  list.items.forEach((item, index) => {
    const shot = item.picture && pictureShot(item, item.picture, t, load);
    cards.append(findingNode(item, index + 1, { t, language, shot }));
  });
  article.append(cards);
  return { head: findingsHead(list, language), article };
}
