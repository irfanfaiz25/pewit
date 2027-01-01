// The developer's page of a list of findings (19G, D-157): the cards, what developers answered on top of them, marking one
// as fixed and writing about it (D-187). The page never decides alone: before it sends it makes sure that what it shows is recent, it says which
// answer it saw, and when somebody else was quicker it shows what they did.

import {
  readName,
  saveName,
  sayId,
  unreadSay,
  withAnswer,
  withTalk,
  withUnread,
  type Answer,
  type AnswerState,
  type SayKind,
} from './answers';
import { boardStrings, type Filter } from './board-strings';
import { composeForm, nameField, type Compose } from './compose';
import { node } from './dom';
import type { Drafts } from './drafts';
import { lookAt } from './lightbox';
import {
  findingNode,
  findingsHead,
  findingStrings,
  parseFindings,
  picturesOf,
  type SharedFinding,
  type SharedFindings,
} from './findings';
import { shotOf, type Shot } from './shots';
import { agentText, findingsMarkdown } from './findings-text';
import { LinkError, type FindingsLink, type Mark, type Trouble } from './link';
import type { Pictures } from './pictures';
import type { Recordings } from './recordings';

/** What is older than this is read again before an answer is sent. */
const FRESH_MS = 60_000;
/** Coming back to the page asks again, but not each time somebody switches between two windows. */
const LOOK_AGAIN_MS = 15_000;

const FILTERS: Filter[] = ['all', 'open', 'fixed', 'done'];

export interface BoardOptions {
  link: FindingsLink;
  pictures: Pictures;
  recordings: Recordings;
  language: string;
  storage: Storage | null;
  /** What is being written, of this link. */
  drafts: Drafts;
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
  /** What `shot` was made from. */
  shown: string;
}

/** The one form that is open: a name on a card (then it marks it) or in the bar (then it is only changed), or a text. */
interface Asking {
  key: string | null;
  form: HTMLFormElement;
  /** Only for a text. */
  compose?: Compose;
}

/** One answer on its way: what goes out for the finding as it is by then, and what is said otherwise. */
interface Delivery {
  /** The answer, or why there is none to send (null: nothing to say about it). */
  next: (item: SharedFinding) => Answer | { note: string | null };
  sent: () => void;
  /** What to say when another answer came first. */
  overtaken: (item: SharedFinding) => string | null;
}

const troubleOf = (failure: unknown): Trouble =>
  failure instanceof LinkError ? failure.trouble : 'error';

export function buildBoard(first: SharedFindings, options: BoardOptions): Board {
  const { link, pictures, recordings, language, storage, drafts } = options;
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
    list.items.map((item) => {
      const mark = marks.get(item.key);
      return withTalk(withAnswer(item, mark), mark);
    });
  const itemOf = (key: string) => items().find((item) => item.key === key);
  const takesAnswers = () => list.answers && closed === null;
  /** Why no text can be sent now: one's own is not read yet, or somebody else's. */
  const noRoom = (item: SharedFinding) =>
    unreadSay(item, marks.get(item.key))?.by === name ? t.waits : t.sayNoRoom;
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

  /** Closes the form that is open, and gives the focus back to what opened it. */
  function closeForm(): void {
    const key = asking?.key ?? null;
    asking = null;
    draw();
    const place = key === null ? nameRow : cards.get(key)?.element.querySelector('.actions');
    place?.querySelector<HTMLElement>('button')?.focus();
  }

  const keepName = (given: string) => {
    name = given;
    saveName(storage, name);
  };

  /** The form for the name. `then` runs once a name was given. */
  function ask(key: string | null, submit: string, then: () => void): void {
    const form = node('form', 'name');
    const { label, input, hint, given } = nameField(t, name);
    form.append(label, node('button', 'mark', submit), button('cancel', t.cancel, closeForm), hint);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const typed = given();
      if (typed === null) return;
      keepName(typed);
      closeForm();
      then();
    });
    form.addEventListener('keydown', (event) => {
      // One that belongs to an input method is not meant for the form.
      if (event.key === 'Escape' && !event.isComposing) closeForm();
    });
    asking = { key, form };
    draw();
    input.focus();
    input.select();
  }

  /** The form for a text. It stays until the text arrived, whatever happens to the finding meanwhile. */
  function write(item: SharedFinding, kind: SayKind): void {
    const { key } = item;
    /** What the writer had read. When it changed they are told, and what they send next is about how it is by then. */
    let read = item;
    const compose = composeForm({
      kind,
      t,
      text: drafts.get(key)?.text ?? '',
      needsName: name === '',
      typed: (text) => drafts.set(key, { kind, text }),
      send: (text, given) => {
        if (given !== null) keepName(given);
        const sent = drafts.get(key)?.sent ?? sayId();
        // Kept with its id before it goes out: one whose confirmation is lost is known again by it.
        drafts.set(key, { kind, text, sent });
        void deliver(key, {
          next: (item) => {
            if (item.state === 'done') return { note: t.sayDone };
            const moved = item.round !== read.round || item.state !== read.state;
            read = item;
            if (moved) return { note: t.sayMoved };
            if (unreadSay(item, marks.get(key))) return { note: noRoom(item) };
            const { round, state } = item;
            // The state stays as it is, with the name of who made it so.
            const by = state === 'fixed' ? item.by : name;
            return { round, state, by, say: { id: sent, kind, by: name, text } };
          },
          sent: () => arrived(key),
          overtaken: (item) => (unreadSay(item, marks.get(key)) ? noRoom(item) : t.sayOvertaken),
        });
      },
      cancel: closeForm,
    });
    notes.delete(key);
    asking = { key, form: compose.form, compose };
    draw();
    compose.focus();
  }

  /** A text of this browser is there: nothing is left of its draft and its form. */
  function arrived(key: string): void {
    drafts.drop(key);
    if (asking?.key === key && asking.compose) asking = null;
    notes.delete(key);
    say(t.sent(itemOf(key)?.title ?? ''));
  }

  /** Puts the texts of this browser beside what was just read. */
  function settleDrafts(): void {
    for (const key of drafts.keys()) {
      const item = itemOf(key);
      const sent = drafts.get(key)?.sent;
      // Of a finding that left the list only what was sent is let go: it may come back.
      if (!item) {
        if (sent !== undefined) drafts.drop(key);
      } else if (sent !== undefined && item.talk.some(({ id }) => id === sent)) arrived(key);
    }
    const key = asking?.key;
    if (!asking?.compose || key == null) return;
    if (!itemOf(key)) {
      asking = null;
      say(t.removed);
    } else if (list.answers && !list.replies) {
      asking = null;
      settle(key, t.sayOff);
    }
  }

  /** "Mark as fixed" or "Undo". */
  function markButton(item: SharedFinding): HTMLButtonElement {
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
    return act;
  }

  /** The buttons to write with, or why there are none now. */
  function writing(item: SharedFinding): HTMLElement[] {
    if (!list.replies) return [];
    const unread = unreadSay(item, marks.get(item.key));
    if (unread) return [node('p', 'hint', unread.by === name ? t.waits : t.waitsOther)];
    if (item.state !== 'open') return [];
    const buttons = (['question', 'intended'] as const).map((kind) =>
      button(
        kind,
        t.write[kind],
        () => {
          if (!sending.has(item.key)) write(item, kind);
        },
        `${t.write[kind]}: ${item.title}`,
      ),
    );
    return drafts.get(item.key) ? [...buttons, node('p', 'hint', t.unsent)] : buttons;
  }

  /** What a reader can do with a card, and what the last try said. */
  function actionsOf(item: SharedFinding): HTMLElement | undefined {
    const note = notes.get(item.key);
    const box = node('div', 'actions');
    if (takesAnswers()) {
      const open = asking?.key === item.key ? asking : null;
      // A text that is being written stays, also when the finding is done by now.
      if (open && (open.compose || item.state !== 'done')) box.append(open.form);
      else if (item.state !== 'done') box.append(markButton(item), ...writing(item));
    }
    if (note !== undefined) box.append(node('p', 'note', note));
    // What was typed can be read and copied, also when it cannot be sent any more.
    const kept = takesAnswers() && list.replies ? undefined : drafts.get(item.key)?.text;
    if (kept !== undefined) box.append(node('p', 'hint', t.unsent), node('p', 'words', kept));
    return box.childNodes.length > 0 ? box : undefined;
  }

  function drawCard(item: SharedFinding, number: number): Card {
    const before = cards.get(item.key);
    const drawn = JSON.stringify([
      item,
      number,
      takesAnswers(),
      sending.has(item.key),
      asking?.key === item.key && (asking.compose ? 'text' : 'name'),
      list.replies,
      // Whether there is room for a text, whose the unread one is, and whether one waits to be sent.
      unreadSay(item, marks.get(item.key))?.by === name,
      drafts.get(item.key) !== undefined,
      notes.get(item.key),
    ]);
    if (before?.drawn === drawn) return before;
    // The same pictures keep their place on the page, already loaded, and the one that was looked at.
    const shown = JSON.stringify([item.title, picturesOf(item)]);
    const shot =
      before?.shown === shown
        ? before.shot
        : shotOf(item.title, picturesOf(item), {
            t: words,
            load: pictures.load,
            play: { load: recordings.load, download: true },
            zoom: {
              label: t.zoom.open,
              labelOf: t.zoom.openOf,
              open: (shots, at, closed) => {
                // Its number may be another one by now.
                const place = list.items.findIndex(({ key }) => key === item.key) + 1;
                const title = t.zoom.title(place, item.title);
                lookAt({ title, pictures: shots, at, closed }, t.zoom);
              },
            },
          });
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
      const same = element.contains(held)
        ? held
        : act && element.querySelector<HTMLElement>(`[data-act="${act}"]`);
      (same || element.querySelector<HTMLElement>('.actions button') || held).focus();
    }
    const card = { element, drawn, shot, shown };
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
        node('span', undefined, t.answeringAs(name)),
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
    const shown = list.items.flatMap(picturesOf);
    pictures.keep(new Set(shown.map(({ file }) => file)));
    recordings.keep(new Set(shown.flatMap(({ video }) => video?.parts ?? [])));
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
        settleDrafts();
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
  async function deliver(key: string, delivery: Delivery): Promise<void> {
    if (sending.has(key)) return;
    const compose = asking?.key === key ? asking.compose : undefined;
    sending.add(key);
    stay.add(key);
    notes.delete(key);
    compose?.busy(true);
    draw();
    try {
      if (now() - freshAt > FRESH_MS) await refresh();
      const item = itemOf(key);
      // What was read may show that it had arrived already: then its form is closed, and there is nothing to send.
      if (!item) say(t.removed);
      else if (stillMeant(key, compose)) await send(item, delivery);
    } catch (failure) {
      const why = troubleOf(failure);
      // The answer may have arrived all the same: the next try looks first.
      freshAt = 0;
      if (why === 'conflict') await afterConflict(key, compose, delivery);
      else if (why === 'gone' || why === 'refused') closed = why;
      else settle(key, t.troubles[why]);
    } finally {
      sending.delete(key);
      compose?.busy(false);
      draw();
    }
  }

  /** Whether a text is still to be sent: its form is open, or gave way to another one while the text was on its way. */
  function stillMeant(key: string, compose: Compose | undefined): boolean {
    if (!compose || asking?.compose === compose) return true;
    if (asking === null || asking.key === key || drafts.get(key) === undefined) return false;
    if (!list.replies) settle(key, t.sayOff);
    return list.replies;
  }

  async function send(item: SharedFinding, delivery: Delivery): Promise<void> {
    const { key } = item;
    const next = delivery.next(item);
    if ('note' in next) {
      settle(key, next.note);
      return;
    }
    const before = marks.get(key);
    const mark = await link.answer(key, withUnread(item, before, next), before?.rev ?? null);
    answered += 1;
    marks = new Map(marks).set(key, mark);
    delivery.sent();
  }

  async function afterConflict(
    key: string,
    compose: Compose | undefined,
    delivery: Delivery,
  ): Promise<void> {
    try {
      await refresh();
    } catch (failure) {
      if (closed === null) settle(key, t.troubles[troubleOf(failure)]);
      return;
    }
    const item = itemOf(key);
    if (!item) say(t.removed);
    // An answer of ours whose confirmation was lost comes back as a conflict: that is no news.
    else if (stillMeant(key, compose)) settle(key, delivery.overtaken(item));
  }

  /** Marks a finding as fixed, or takes that back. */
  function answer({ key, round, title }: SharedFinding, wanted: AnswerState): Promise<void> {
    const already = (item: SharedFinding) => {
      if (item.by === name) return null;
      return wanted === 'fixed' ? t.already(item.by) : t.alreadyOpen;
    };
    return deliver(key, {
      next: (item) => {
        if (item.round !== round || item.state === 'done') return { note: t.moved };
        if (item.state === wanted) return { note: already(item) };
        return { round, state: wanted, by: name };
      },
      sent: () => say(wanted === 'fixed' ? t.marked(title) : t.unmarked(title)),
      overtaken: (item) => (item.state === wanted ? already(item) : t.overtaken),
    });
  }

  const agentCopied = node('span', 'copied');
  agentCopied.setAttribute('role', 'status');
  const agentCopy = button('agent', t.agentCopy, () => {
    const open = items().filter((item) => item.state === 'open');
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(agentText(list.title, open, t.agent, words)))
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
        settleDrafts();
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
