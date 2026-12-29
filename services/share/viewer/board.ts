// The developer's page of a list of findings (19G, D-157): the cards, what developers answered on top of them, and marking
// one as fixed. The page never decides alone: before it sends it makes sure that what it shows is recent, it says which
// answer it saw, and when somebody else was quicker it shows what they did.

import { cleanName, readName, saveName, withAnswer, withUnread, type AnswerState } from './answers';
import { boardStrings, type Filter } from './board-strings';
import {
  findingNode,
  findingsHead,
  findingStrings,
  node,
  parseFindings,
  pictureShot,
  picturesOf,
  type SharedFinding,
  type SharedFindings,
  type Shot,
} from './findings';
import { agentText, findingsMarkdown } from './findings-text';
import { LinkError, type FindingsLink, type Mark, type Trouble } from './link';
import type { Pictures } from './pictures';

/** What is older than this is read again before an answer is sent. */
const FRESH_MS = 60_000;
/** Coming back to the page asks again, but not each time somebody switches between two windows. */
const LOOK_AGAIN_MS = 15_000;

const FILTERS: Filter[] = ['all', 'open', 'fixed', 'done'];

export interface BoardOptions {
  link: FindingsLink;
  pictures: Pictures;
  language: string;
  storage: Storage | null;
  /** Called when a newer list came in. */
  changed?: (list: SharedFindings, expiresAt: number) => void;
  now?: () => number;
}

export interface Board {
  head: HTMLElement;
  /** Progress, filters and the name, between the header and the cards. */
  bar: HTMLElement;
  article: HTMLElement;
  /** "Copy for an AI agent", for the row of page options. */
  agentButton: HTMLElement;
  markdown: () => string;
  /** Fetches the pictures of the cards that are shown, for a PDF. */
  picturesReady: () => Promise<void>;
  /** Reads the answers for the first time. */
  start: () => Promise<void>;
  /** Asks again when the page is looked at after a while. */
  lookedAt: () => void;
}

interface Card {
  element: HTMLElement;
  /** Everything it was drawn from, to see whether it has to be drawn again. */
  drawn: string;
  shot: Shot | null;
  shotOf: string;
}

/** A name that is being typed: on a card (then it marks it), or in the bar (then it is only changed). */
interface Asking {
  key: string | null;
  form: HTMLFormElement;
}

const troubleOf = (failure: unknown): Trouble =>
  failure instanceof LinkError ? failure.trouble : 'error';

export function buildBoard(first: SharedFindings, options: BoardOptions): Board {
  const { link, pictures, language, storage } = options;
  const now = options.now ?? Date.now;
  const t = boardStrings(language);
  const words = findingStrings(language);

  let list = first;
  let marks: ReadonlyMap<string, Mark> = new Map();
  /** How many answers were stored from here, so that a list of answers asked for before one does not hide it. */
  let answered = 0;
  /** When both the list and the answers were last read; 0: something may have changed since. */
  let freshAt = 0;
  let askedAt = now();
  let filter: Filter = 'all';
  let name = readName(storage);
  let asking: Asking | null = null;
  /** The link ended, or takes no answers any more. */
  let closed: 'gone' | 'refused' | null = null;
  let trouble: string | null = null;
  let refreshing: Promise<void> | null = null;
  const sending = new Set<string>();
  const notes = new Map<string, string>();
  /** Cards that changed under a filter they do not fit any more. They stay until another filter is chosen. */
  const stay = new Set<string>();
  const cards = new Map<string, Card>();

  const head = findingsHead(list, language);
  const article = node('article', 'findings');
  const listNode = node('ol');
  const nothing = node('p', 'nothing');
  article.append(listNode, nothing);

  // The bar: its parts stay, so a reader on a filter keeps the focus when an answer comes in.
  const bar = node('section', 'board');
  const tally = node('p', 'tally');
  const meter = node('div', 'meter');
  const filled = node('span');
  meter.append(filled);
  meter.setAttribute('aria-hidden', 'true');
  const filterRow = node('div', 'filters');
  filterRow.setAttribute('role', 'group');
  filterRow.setAttribute('aria-label', t.filter);
  const filterButtons = FILTERS.map((value) => {
    const button = node('button');
    button.type = 'button';
    button.addEventListener('click', () => {
      filter = value;
      stay.clear();
      draw();
    });
    filterRow.append(button);
    return button;
  });
  const nameRow = node('div', 'who');
  const troubleRow = node('div', 'trouble');
  const said = node('p', 'sr');
  said.setAttribute('role', 'status');
  bar.append(tally, meter, filterRow, nameRow, troubleRow, said);

  const say = (text: string) => {
    said.textContent = text;
  };
  const items = (): SharedFinding[] =>
    list.items.map((item) => withAnswer(item, marks.get(item.key)));
  const itemOf = (key: string) => items().find((item) => item.key === key);
  const takesAnswers = () => list.answers && closed === null;
  const fits = (item: SharedFinding) =>
    filter === 'all' || item.state === filter || stay.has(item.key);

  function button(act: string, text: string, run: () => void, label?: string): HTMLButtonElement {
    const made = node('button', act, text);
    made.type = 'button';
    made.dataset['act'] = act;
    if (label !== undefined) made.setAttribute('aria-label', label);
    made.addEventListener('click', run);
    return made;
  }

  /** The form for the name. `then` runs once a name was given. */
  function ask(key: string | null, submit: string, then: () => void): void {
    const form = node('form', 'name');
    const label = node('label', undefined, t.name);
    const input = node('input');
    input.type = 'text';
    input.autocomplete = 'name';
    input.maxLength = 120;
    input.value = name;
    input.dataset['act'] = 'name';
    label.append(input);
    const send = node('button', 'mark', submit);
    const hint = node('p', 'hint', t.nameHint);
    hint.id = 'name-hint';
    input.setAttribute('aria-describedby', hint.id);
    const close = () => {
      asking = null;
      draw();
      // Back to what opened it.
      const place = key === null ? nameRow : cards.get(key)?.element;
      place?.querySelector<HTMLElement>('button')?.focus();
    };
    form.append(label, send, button('cancel', t.cancel, close), hint);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const given = cleanName(input.value);
      if (given === '') {
        hint.textContent = t.nameMissing;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      name = given;
      saveName(storage, name);
      close();
      then();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });
    asking = { key, form };
    draw();
    input.focus();
    input.select();
  }

  /** What a reader can do with a card, and what the last try said. */
  function actionsOf(item: SharedFinding): HTMLElement | undefined {
    const note = notes.get(item.key);
    const box = node('div', 'actions');
    if (takesAnswers() && item.state !== 'done') {
      if (asking?.key === item.key) box.append(asking.form);
      else {
        const wanted: AnswerState = item.state === 'fixed' ? 'open' : 'fixed';
        const busy = sending.has(item.key);
        const does = wanted === 'fixed' ? t.mark : t.undo;
        const act = button(
          wanted === 'fixed' ? 'mark' : 'undo',
          busy ? t.sending : does,
          () => {
            // Not `disabled`: that would drop the keyboard focus while it is saved.
            if (sending.has(item.key)) return;
            if (name === '') ask(item.key, does, () => void answer(item, wanted));
            else void answer(item, wanted);
          },
          wanted === 'fixed' ? t.markOf(item.title) : t.undoOf(item.title),
        );
        if (busy) act.setAttribute('aria-disabled', 'true');
        box.append(act);
      }
    }
    if (note !== undefined) box.append(node('p', 'note', note));
    return box.childNodes.length > 0 ? box : undefined;
  }

  function drawCard(item: SharedFinding, number: number): Card {
    const before = cards.get(item.key);
    const drawn = JSON.stringify([
      item,
      number,
      takesAnswers(),
      sending.has(item.key),
      asking?.key === item.key,
      notes.get(item.key),
    ]);
    if (before?.drawn === drawn) return before;
    // The same picture keeps its place on the page, already loaded.
    const shotOf = item.picture ? `${item.picture.file} ${item.title}` : '';
    const shot =
      before?.shotOf === shotOf
        ? before.shot
        : item.picture && pictureShot(item, item.picture, words, pictures.load);
    const held =
      before?.element.contains(document.activeElement) === true
        ? (document.activeElement as HTMLElement)
        : null;
    const actions = actionsOf(item);
    const element = findingNode(item, number, {
      t: words,
      language,
      shot,
      ...(actions && { actions }),
    });
    element.dataset['key'] = item.key;
    before?.element.replaceWith(element);
    if (held) {
      const act = held.dataset['act'];
      const same = act && element.querySelector<HTMLElement>(`[data-act="${act}"]`);
      (same || element.querySelector<HTMLElement>('.actions button') || held).focus();
    }
    const card = { element, drawn, shot, shotOf };
    cards.set(item.key, card);
    return card;
  }

  function draw(): void {
    const all = items();
    const elements = all.map((item, index) => {
      const { element } = drawCard(item, index + 1);
      element.hidden = !fits(item);
      return element;
    });
    for (const key of cards.keys())
      if (!all.some((item) => item.key === key)) {
        cards.delete(key);
        notes.delete(key);
        stay.delete(key);
      }
    // Only when the order changed, as when one became urgent: moving a card drops the focus inside it, so it is given back.
    if (
      elements.length !== listNode.children.length ||
      elements.some((element, index) => listNode.children[index] !== element)
    ) {
      const held = document.activeElement;
      listNode.replaceChildren(...elements);
      if (held instanceof HTMLElement && held !== document.activeElement && listNode.contains(held))
        held.focus({ preventScroll: true });
    }
    nothing.textContent = all.length === 0 ? words.empty : t.nothing;
    nothing.hidden = elements.some((element) => !element.hidden);

    const count = (state: Filter) =>
      state === 'all' ? all.length : all.filter((item) => item.state === state).length;
    const ready = count('fixed') + count('done');
    tally.textContent = t.tally(ready, all.length);
    filled.style.width = all.length === 0 ? '0' : `${(100 * ready) / all.length}%`;
    for (const part of [tally, meter, filterRow]) part.hidden = all.length === 0;
    FILTERS.forEach((value, index) => {
      const choice = filterButtons[index];
      if (!choice) return;
      choice.textContent = `${t.filters[value]} ${count(value)}`;
      choice.setAttribute('aria-pressed', String(filter === value));
    });
    agentCopy.disabled = count('open') === 0;
    drawName();
    drawTrouble();
  }

  function drawName(): void {
    const drawn = !takesAnswers()
      ? 'none'
      : asking?.key === null
        ? 'asking'
        : name && `name ${name}`;
    if (nameRow.dataset['drawn'] === drawn) return;
    nameRow.dataset['drawn'] = drawn;
    if (drawn === 'asking' && asking) nameRow.replaceChildren(asking.form);
    else if (drawn.startsWith('name '))
      nameRow.replaceChildren(
        node('span', undefined, t.markingAs(name)),
        button('change', t.changeName, () => ask(null, t.save, () => undefined)),
      );
    else nameRow.replaceChildren();
  }

  function drawTrouble(): void {
    const text = closed ? t.troubles[closed] : trouble;
    if ((troubleRow.dataset['drawn'] ?? '') === (text ?? '')) return;
    troubleRow.dataset['drawn'] = text ?? '';
    troubleRow.replaceChildren();
    if (text === null) return;
    troubleRow.append(node('p', undefined, text));
    if (!closed) troubleRow.append(button('retry', t.retry, () => void reread()));
    say(text);
  }

  function accept(text: string, expiresAt: number): void {
    const newer = parseFindings(text);
    // A list this page cannot read, or one in the middle of being made, does not replace one it can.
    if (newer === null || newer.preparing) return;
    list = newer;
    pictures.keep(
      new Set(list.items.flatMap((item) => picturesOf(item).map((picture) => picture.file))),
    );
    // The row of page options that `main.ts` put in the header is not touched: the focus may be in it.
    for (const part of [...head.children]) if (!part.classList.contains('tools')) part.remove();
    head.prepend(...findingsHead(list, language).childNodes);
    options.changed?.(list, expiresAt);
  }

  /** Reads the list and the answers. One at a time; whoever asks meanwhile gets the same. */
  function refresh(): Promise<void> {
    refreshing ??= (async () => {
      askedAt = now();
      const before = answered;
      try {
        const [read, answers] = await Promise.all([link.list(), link.marks()]);
        accept(read.text, read.expiresAt);
        // An answer that was stored meanwhile may not be among these; the next look has it.
        if (before === answered) marks = answers;
        else askedAt = 0;
        freshAt = now();
        trouble = null;
        // Turned on again, or a refusal that was about an older list.
        if (closed === 'refused') closed = null;
      } catch (failure) {
        if (troubleOf(failure) === 'gone') closed = 'gone';
        throw failure;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  /** Reads again for its own sake; what goes wrong is said in the bar. */
  async function reread(): Promise<void> {
    try {
      await refresh();
    } catch {
      trouble = t.notLoaded;
    }
    draw();
  }

  const settle = (key: string, note: string | null) => {
    if (note === null) notes.delete(key);
    else {
      notes.set(key, note);
      say(note);
    }
  };

  /** Sends an answer. Whatever happens, the card ends with what is true now or with why that is not known. */
  async function answer(asked: SharedFinding, wanted: AnswerState): Promise<void> {
    const { key, round, title } = asked;
    if (sending.has(key)) return;
    sending.add(key);
    stay.add(key);
    notes.delete(key);
    draw();

    const already = (item: SharedFinding) =>
      wanted === 'fixed' ? t.already(item.by) : t.alreadyOpen;
    try {
      if (now() - freshAt > FRESH_MS) await refresh();
      const item = itemOf(key);
      if (!item) say(t.removed);
      else if (item.round !== round || item.state === 'done') settle(key, t.moved);
      else if (item.state === wanted) settle(key, item.by === name ? null : already(item));
      else {
        const mark = await link.answer(
          key,
          withUnread(item, marks.get(key), { round, state: wanted, by: name }),
          marks.get(key)?.rev ?? null,
        );
        answered += 1;
        marks = new Map(marks).set(key, mark);
        say(wanted === 'fixed' ? t.marked(title) : t.unmarked(title));
      }
    } catch (failure) {
      const why = troubleOf(failure);
      // The answer may have arrived all the same: the next try looks first.
      freshAt = 0;
      if (why === 'conflict') await afterConflict(key, wanted, already);
      else if (why === 'gone' || why === 'refused') closed = why;
      else settle(key, t.troubles[why]);
    } finally {
      sending.delete(key);
      draw();
    }
  }

  async function afterConflict(
    key: string,
    wanted: AnswerState,
    already: (item: SharedFinding) => string,
  ): Promise<void> {
    try {
      await refresh();
    } catch (failure) {
      if (closed === null) settle(key, t.troubles[troubleOf(failure)]);
      return;
    }
    const item = itemOf(key);
    if (!item) say(t.removed);
    else if (item.state !== wanted) settle(key, t.overtaken);
    // An answer of ours whose confirmation was lost comes back as a conflict: that is no news.
    else settle(key, item.by === name ? null : already(item));
  }

  const agentCopied = node('span', 'copied');
  agentCopied.setAttribute('role', 'status');
  const agentCopy = button('agent', t.agentCopy, () => {
    const open = items().filter((item) => item.state === 'open');
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(agentText(list.title, open, t.agent)))
      .then(
        () => (agentCopied.textContent = t.agentCopied(open.length)),
        () => (agentCopied.textContent = t.agentFailed),
      );
  });
  const agentButton = node('div', 'agent-copy');
  agentButton.append(agentCopy, agentCopied);

  draw();
  return {
    head,
    bar,
    article,
    agentButton,
    markdown: () => findingsMarkdown(list.title, items(), words),
    async picturesReady() {
      const shown = [...cards.values()].filter(({ element }) => !element.hidden);
      await Promise.all(shown.map(({ shot }) => shot?.show()));
    },
    async start() {
      askedAt = now();
      const before = answered;
      try {
        const first = await link.marks();
        if (before === answered) marks = first;
        freshAt = now();
      } catch (failure) {
        if (troubleOf(failure) === 'gone') closed = 'gone';
        trouble = t.notLoaded;
      }
      draw();
    },
    lookedAt() {
      if (closed !== 'gone' && now() - askedAt > LOOK_AGAIN_MS) void reread();
    },
  };
}
