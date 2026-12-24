import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromBase64Url } from '../../format.mjs';
import {
  MAX_ITEMS,
  buildList,
  dayLabel,
  groupItems,
  hideDoneSwitch,
  listMarkdown,
  localDate,
  parseList,
  type ListItem,
} from '../../viewer/list';
import { parseShared } from '../../viewer/render';
import { enhanceTasks } from '../../viewer/tasks';
import { stringsFor } from '../../viewer/strings';

// A shared list of todos (13E, D-091): reading the payload, the groups and their order, the page, and the whole
// viewer against the version 3 vector.

const t = stringsFor('en');
const TODAY = '2027-01-04';
let next = 0;
const key = () => (next++).toString(16).padStart(16, '0');
const item = (title: string, extra: Partial<ListItem> = {}): ListItem => ({
  key: key(),
  title,
  done: false,
  starred: false,
  ...extra,
});
const titles = (items: ListItem[]) => items.map((i) => i.title);

const vector = JSON.parse(readFileSync(resolve(process.cwd(), 'vectors/v3.json'), 'utf8')) as {
  key: string;
  blob: string;
  plaintext: string;
};

describe('reading a list payload', () => {
  it('reads the vector made by Pewit', () => {
    const list = parseShared(vector.plaintext);
    expect(list?.kind).toBe('todos');
    if (list?.kind !== 'todos') return;
    expect(list.title).toBe('Office');
    expect(list.items).toEqual([
      {
        key: 'a1b2c3d4e5f60718',
        title: 'Send the report',
        due: '2027-01-04',
        time: '09:30',
        done: false,
        starred: true,
      },
      { key: '0f1e2d3c4b5a6978', title: 'Beli kopi ☕', done: true, starred: false },
    ]);
  });

  it('refuses what Pewit does not make', () => {
    const base = { v: 3, kind: 'todos', title: 'L', sharedAt: 1 };
    const good = { key: 'a'.repeat(16), title: 'A', done: false, starred: false };
    const bad: unknown[] = [
      { ...base, items: [] }, // empty
      { ...base, items: 'x' },
      { ...base, kind: 'doc', items: [good] },
      { ...base, v: 4, items: [good] },
      { ...base, items: [good, good] }, // a key twice
      { ...base, items: [{ ...good, key: 'short' }] },
      { ...base, items: [{ ...good, done: 'yes' }] },
      { ...base, items: [{ ...good, due: '2027-13-01' }] },
      { ...base, items: [{ ...good, time: '09:30' }] }, // a time without a date
      { ...base, items: [{ ...good, due: '2027-01-01', time: '25:00' }] },
      {
        ...base,
        items: Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({
          ...good,
          key: i.toString(16).padStart(16, '0'),
        })),
      },
    ];
    for (const payload of bad) expect(parseShared(JSON.stringify(payload))).toBeNull();
    expect(parseList({ ...base, items: [good] })?.items).toHaveLength(1);
  });
});

describe('the groups of a list', () => {
  it('orders the groups by due date against the reader’s today, then no date, then done', () => {
    const items = [
      item('none'),
      item('later', { due: '2027-01-20' }),
      item('soon', { due: '2027-01-06' }),
      item('tomorrow', { due: '2027-01-05' }),
      item('today', { due: TODAY }),
      item('late', { due: '2027-01-01' }),
      item('done', { done: true, due: '2027-01-01' }),
    ];
    const groups = groupItems(items, TODAY);
    expect(groups.map((g) => g.kind)).toEqual([
      'overdue',
      'today',
      'tomorrow',
      'date',
      'date',
      'none',
      'done',
    ]);
    expect(groups.filter((g) => g.kind === 'date').map((g) => g.date)).toEqual([
      '2027-01-06',
      '2027-01-20',
    ]);
    expect(groups.at(-1)?.items.map((i) => i.title)).toEqual(['done']);
    // The same list read a day later: today's todo is now overdue.
    expect(groupItems(items, '2027-01-05')[0]?.items.map((i) => i.title)).toEqual([
      'late',
      'today',
    ]);
  });

  it('puts starred todos first, then by time, then in the order Pewit sent', () => {
    const items = [
      item('plain'),
      item('late time', { due: TODAY, time: '17:00' }),
      item('star', { due: TODAY, starred: true }),
      item('early time', { due: TODAY, time: '08:00' }),
      item('plain today', { due: TODAY }),
      item('star early', { due: TODAY, time: '07:00', starred: true }),
    ];
    const today = groupItems(items, TODAY).find((g) => g.kind === 'today');
    expect(titles(today?.items ?? [])).toEqual([
      'star early',
      'star',
      'early time',
      'late time',
      'plain today',
    ]);
  });

  it('orders an overdue group by day first, and crosses a month and a year', () => {
    const items = [
      item('b', { due: '2026-12-31' }),
      item('a', { due: '2026-11-02', starred: true }),
    ];
    expect(titles(groupItems(items, '2027-01-01')[0]?.items ?? [])).toEqual(['a', 'b']);
    expect(groupItems([item('x', { due: '2027-01-01' })], '2026-12-31')[0]?.kind).toBe('tomorrow');
  });

  it('says a day in the reader’s language, with the year only when it is another year', () => {
    expect(dayLabel('2027-01-06', TODAY, 'en-US')).toBe('Wednesday, January 6');
    expect(dayLabel('2028-01-06', TODAY, 'en-US')).toContain('2028');
    expect(dayLabel('2027-01-06', TODAY, 'id')).toBe('Rabu, 6 Januari');
  });

  it('works out today in the reader’s own time zone', () => {
    expect(localDate(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
    expect(localDate(new Date(2027, 0, 5, 0, 1))).toBe('2027-01-05');
  });
});

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(name: string) {
    return this.data.get(name) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(name: string) {
    this.data.delete(name);
  }
  setItem(name: string, value: string) {
    this.data.set(name, value);
  }
  [name: string]: unknown;
}

describe('the list page', () => {
  const page = (items: ListItem[], storage: Storage | null = null) => {
    const article = buildList(items, t.list, 'en-US', TODAY);
    document.body.replaceChildren(article);
    enhanceTasks(article, 'LINK', storage, t, Date.now(), 'all');
    return article;
  };
  const boxes = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.box')];

  it('shows a heading per group and every title as text, never as markup', () => {
    const article = page([
      item('<img src=x onerror=alert(1)>', { due: TODAY }),
      item('**bold**', { starred: true }),
    ]);
    expect([...article.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      'Today',
      'No date',
    ]);
    expect(article.querySelector('img')).toBeNull();
    expect(article.querySelector('li .words')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(article.querySelector('strong')).toBeNull();
    expect(article.querySelector('.star')?.getAttribute('aria-label')).toBe('Starred');
  });

  it('shows one count for the whole list and keeps the reader’s ticks under each item’s key', () => {
    const storage = new MemoryStorage();
    const a = item('A', { key: 'aaaaaaaaaaaaaaaa', due: TODAY });
    const b = item('B', { key: 'bbbbbbbbbbbbbbbb' });
    const done = item('C', { key: 'cccccccccccccccc', done: true });
    let article = page([a, b, done], storage);
    expect(article.querySelectorAll('.progress')).toHaveLength(1);
    expect(article.querySelector('.progress')?.textContent).toBe('1 of 3 done');
    boxes(article)[1]?.click(); // B
    expect(article.querySelector('.progress')?.textContent).toBe('2 of 3 done');
    // An update that moves B to today keeps its tick: it is matched by its key, not its place.
    article = page([{ ...b, due: TODAY }, a, done], storage);
    const ticked = [...article.querySelectorAll<HTMLElement>('li.task')].find(
      (li) => li.querySelector('.words')?.textContent === 'B',
    );
    expect(ticked?.querySelector('.box')?.classList.contains('done')).toBe(true);
  });

  it('hides the done todos and the reader’s ticks on demand, and a group left empty', () => {
    const article = page([item('A', { due: TODAY }), item('B'), item('C', { done: true })]);
    const button = hideDoneSwitch(article, t.list);
    document.body.append(button);
    const visible = () =>
      [...article.querySelectorAll<HTMLElement>('li.task')]
        .filter((li) => !li.hidden)
        .map((li) => li.querySelector('.words')?.textContent);
    expect(visible()).toEqual(['A', 'B', 'C']);
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(visible()).toEqual(['A', 'B']);
    expect(article.querySelector<HTMLElement>('section.group-done')?.hidden).toBe(true);
    // Ticking A while hiding hides it and its group at once.
    article.querySelector<HTMLElement>('.box')?.click();
    expect(visible()).toEqual(['B']);
    expect(article.querySelector<HTMLElement>('section.group-today')?.hidden).toBe(true);
    button.click();
    expect(visible()).toEqual(['A', 'B', 'C']);
  });

  it('downloads as a markdown checklist with the groups and escaped titles', () => {
    const text = listMarkdown(
      'Office *',
      [
        item('Send [report]', { due: TODAY, time: '09:30', starred: true }),
        item('Old', { done: true, due: '2027-01-01' }),
      ],
      t.list,
      'en-US',
      TODAY,
    );
    expect(text).toBe(
      '# Office \\*\n\n## Today\n\n- [ ] Send \\[report\\] (09:30) ★\n\n## Done\n\n- [x] Old (2027-01-01)\n',
    );
  });
});

describe('a list link in the viewer', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { language: 'en-US' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 4, 10, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the vector as a checklist page', async () => {
    document.body.innerHTML = '<main id="app"><p id="status">Opening…</p></main>';
    history.replaceState(null, '', `/d/AAAAAAAAAAAAAAAAAAAAAA#${vector.key}`);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(fromBase64Url(vector.blob))),
    );
    vi.resetModules();
    await import('../../viewer/main');
    await vi.waitFor(() => expect(document.getElementById('status')).toBeNull());

    expect(document.querySelector('h1.title')?.textContent).toBe('Office');
    expect(document.title).toBe('Office');
    expect(document.querySelector('.meta')?.textContent).toContain('2 to-dos');
    expect([...document.querySelectorAll('article.list h2')].map((h) => h.textContent)).toEqual([
      'Today',
      'Done',
    ]);
    expect(document.querySelector('.progress')?.textContent).toBe('1 of 2 done');
    expect(document.querySelector('.tools .hide-done')?.textContent).toBe('Hide done');
    expect(document.querySelector('.tools .export-markdown')).not.toBeNull();
    // A list has no contents column and no row of docs.
    expect(document.querySelector('nav.bundle')).toBeNull();
    expect(document.querySelector('.with-toc')).toBeNull();
  });
});
