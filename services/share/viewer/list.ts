// A shared list of todos (Phase 13E, D-091): payload version 3. Pewit sends each todo's title, due date and time,
// whether it is done and whether it is starred; the page groups them by due date in the reader's own calendar and
// language. The page is built from DOM nodes and `textContent` only, never from HTML, so a title can hold nothing
// but text. The reader's ticks are the same as a doc's (`tasks.ts`), kept under each item's key.

/** The most items a list holds. Pewit stops at the same number. */
export const MAX_ITEMS = 500;

export interface ListItem {
  /** A stable name for the item, under which the reader's tick is kept. */
  key: string;
  title: string;
  /** `YYYY-MM-DD`. */
  due?: string;
  /** `HH:MM`, only with a due date. */
  time?: string;
  done: boolean;
  starred: boolean;
}

export interface SharedList {
  v: 3;
  kind: 'todos';
  title: string;
  sharedAt: number;
  items: ListItem[];
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEY = /^[0-9a-f]{16}$/;

/** One item, or null when it is not what Pewit makes. */
function readItem(value: unknown): ListItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const { key, title, due, time, done, starred } = value as Record<string, unknown>;
  if (typeof key !== 'string' || !KEY.test(key) || typeof title !== 'string') return null;
  if (typeof done !== 'boolean' || typeof starred !== 'boolean') return null;
  if (due !== undefined && (typeof due !== 'string' || !DATE.test(due))) return null;
  if (time !== undefined && (typeof time !== 'string' || !TIME.test(time) || due === undefined))
    return null;
  const item: ListItem = { key, title, done, starred };
  if (due !== undefined) item.due = due;
  if (time !== undefined) item.time = time;
  return item;
}

/** A version 3 payload, or null when it is not one this page understands. */
export function parseList(data: Record<string, unknown>): SharedList | null {
  const { v, kind, title, sharedAt, items } = data;
  if (v !== 3 || kind !== 'todos' || typeof title !== 'string' || typeof sharedAt !== 'number')
    return null;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) return null;
  const found: ListItem[] = [];
  const keys = new Set<string>();
  for (const value of items) {
    const item = readItem(value);
    if (item === null || keys.has(item.key)) return null;
    keys.add(item.key);
    found.push(item);
  }
  return { v, kind, title, sharedAt, items: found };
}

/** What a group is: by how its due date stands to the reader's today. */
export type GroupKind = 'overdue' | 'today' | 'tomorrow' | 'date' | 'none' | 'done';

export interface Group {
  kind: GroupKind;
  /** The day, for a `date` group. */
  date?: string;
  items: ListItem[];
}

/** The reader's today as `YYYY-MM-DD`, in their own time zone. */
export function localDate(when: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
}

/** The day after a `YYYY-MM-DD`, also as `YYYY-MM-DD`. */
function nextDay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return localDate(new Date(year ?? 0, (month ?? 1) - 1, (day ?? 1) + 1));
}

/** Starred first, then by time (a todo with no time after the ones with one), then the order Pewit sent. */
function byPriority(a: { item: ListItem; at: number }, b: { item: ListItem; at: number }): number {
  if (a.item.starred !== b.item.starred) return a.item.starred ? -1 : 1;
  const timeA = a.item.time ?? '99:99';
  const timeB = b.item.time ?? '99:99';
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  return a.at - b.at;
}

/**
 * The items in groups, in the order the page shows them: overdue, today, tomorrow, each later day, no date, then the
 * ones done in Pewit. An overdue group is ordered by day first. Empty groups are left out.
 */
export function groupItems(items: ListItem[], today: string): Group[] {
  const tomorrow = nextDay(today);
  const placed = items.map((item, at) => ({ item, at }));
  const pick = (test: (item: ListItem) => boolean) =>
    placed.filter(({ item }) => test(item)).sort(byPriority);
  const open = (item: ListItem) => !item.done;
  const groups: Group[] = [
    {
      kind: 'overdue',
      items: pick((i) => open(i) && i.due !== undefined && i.due < today)
        .sort((a, b) =>
          (a.item.due ?? '') < (b.item.due ?? '') ? -1 : a.item.due === b.item.due ? 0 : 1,
        )
        .map(({ item }) => item),
    },
    { kind: 'today', items: pick((i) => open(i) && i.due === today).map(({ item }) => item) },
    { kind: 'tomorrow', items: pick((i) => open(i) && i.due === tomorrow).map(({ item }) => item) },
  ];
  const later = [
    ...new Set(
      items
        .filter((i) => open(i) && i.due !== undefined && i.due > tomorrow)
        .map((i) => i.due ?? ''),
    ),
  ].sort();
  for (const date of later)
    groups.push({
      kind: 'date',
      date,
      items: pick((i) => open(i) && i.due === date).map(({ item }) => item),
    });
  groups.push({
    kind: 'none',
    items: pick((i) => open(i) && i.due === undefined).map(({ item }) => item),
  });
  groups.push({ kind: 'done', items: pick((i) => i.done).map(({ item }) => item) });
  return groups.filter((group) => group.items.length > 0);
}

/** The words the list page writes, in the page's language. */
export interface ListStrings {
  groups: Record<Exclude<GroupKind, 'date'>, string>;
  starred: string;
  hideDone: string;
  count: (total: number) => string;
}

/** A day as the reader says it ("Monday 4 January"), with the year only when it is not this year. */
export function dayLabel(date: string, today: string, language: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const when = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
  const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };
  if (date.slice(0, 4) !== today.slice(0, 4)) options.year = 'numeric';
  return new Intl.DateTimeFormat(language, options).format(when);
}

function node(tag: string, className?: string, text?: string): HTMLElement {
  const element = document.createElement(tag);
  if (className !== undefined) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** One item: the same shape as a task of a doc (`li.task > .box`), so the ticks work the same way. */
function itemNode(
  item: ListItem,
  showDate: boolean,
  today: string,
  language: string,
  strings: ListStrings,
) {
  const line = node('li', 'task');
  line.dataset['tick'] = item.key;
  const box = node('span', item.done ? 'box done' : 'box');
  const words = node('span', 'words', item.title);
  line.append(box, words);
  const when: string[] = [];
  if (showDate && item.due !== undefined) when.push(dayLabel(item.due, today, language));
  if (item.time !== undefined) when.push(item.time);
  if (when.length > 0) line.append(node('span', 'when aside', when.join(' · ')));
  if (item.starred) {
    const star = node('span', 'star aside', '★');
    star.title = strings.starred;
    star.setAttribute('aria-label', strings.starred);
    star.setAttribute('role', 'img');
    line.append(star);
  }
  return line;
}

/** The list as sections of tasks under a heading each. */
export function buildList(
  items: ListItem[],
  strings: ListStrings,
  language: string,
  today: string,
): HTMLElement {
  const article = node('article', 'list');
  for (const group of groupItems(items, today)) {
    const section = node('section', `group group-${group.kind}`);
    const name =
      group.kind === 'date'
        ? dayLabel(group.date ?? today, today, language)
        : strings.groups[group.kind];
    section.append(node('h2', undefined, name));
    const list = node('ul', 'tasks');
    // Only the overdue and done groups mix days, so only they say the day of each item.
    const showDate = group.kind === 'overdue' || group.kind === 'done';
    for (const item of group.items) list.append(itemNode(item, showDate, today, language, strings));
    section.append(list);
    article.append(section);
  }
  return article;
}

/**
 * The "Hide done" switch. It hides every ticked item, the ones done in Pewit and the ones the reader ticked, and a
 * group that is left with nothing. It is page state only: a reload shows everything again.
 */
export function hideDoneSwitch(article: HTMLElement, strings: ListStrings): HTMLElement {
  const button = node('button', 'hide-done', strings.hideDone) as HTMLButtonElement;
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const apply = () => {
    const hiding = button.getAttribute('aria-pressed') === 'true';
    for (const item of article.querySelectorAll<HTMLElement>('li.task')) {
      item.hidden = hiding && item.querySelector('.box.done') !== null;
    }
    for (const section of article.querySelectorAll<HTMLElement>('section.group')) {
      section.hidden = [...section.querySelectorAll<HTMLElement>('li.task')].every(
        (item) => item.hidden,
      );
    }
  };
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    apply();
  });
  // A tick bubbles up after the box has changed, so a ticked item leaves at once while hiding.
  article.addEventListener('click', apply);
  article.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') apply();
  });
  return button;
}

/** The list as a markdown checklist, for "Download .md": one section per group, as the page shows it. */
export function listMarkdown(
  title: string,
  items: ListItem[],
  strings: ListStrings,
  language: string,
  today: string,
): string {
  // A title is text: characters markdown would read as syntax are escaped.
  const escape = (text: string) => text.replace(/([\\`*_[\]<>#|])/g, '\\$1').replace(/\s+/g, ' ');
  const lines = [`# ${escape(title)}`, ''];
  for (const group of groupItems(items, today)) {
    const name =
      group.kind === 'date'
        ? dayLabel(group.date ?? today, today, language)
        : strings.groups[group.kind];
    lines.push(`## ${name}`, '');
    for (const item of group.items) {
      const when = [
        group.kind === 'overdue' || group.kind === 'done' ? item.due : undefined,
        item.time,
      ]
        .filter((part) => part !== undefined)
        .join(' ');
      lines.push(
        `- [${item.done ? 'x' : ' '}] ${escape(item.title)}${when ? ` (${when})` : ''}${item.starred ? ' ★' : ''}`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
