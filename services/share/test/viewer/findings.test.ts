import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  findingsView,
  findingStrings,
  parseFindings,
  picturesOf,
  stateName,
} from '../../viewer/findings';

const read = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../vectors/${name}`), 'utf8')) as {
    plaintext: string;
  };
const vector = read('v4.json');
const added = read('v4-more.json');
const list = () => {
  const read = parseFindings(vector.plaintext);
  if (!read) throw new Error('the vector must be readable');
  return read;
};
const changed = (patch: (data: Record<string, unknown>) => void) => {
  const data = JSON.parse(vector.plaintext) as Record<string, unknown>;
  patch(data);
  return parseFindings(JSON.stringify(data));
};
const first = (data: Record<string, unknown>) =>
  (data['items'] as Record<string, unknown>[])[0] as Record<string, unknown>;

describe('a shared list of findings', () => {
  it('reads exactly what Pewit makes', () => {
    const { title, items, answers, preparing } = list();
    expect([title, answers, preparing]).toEqual(['Office / New checkout', true, false]);
    expect(items[0]).toMatchObject({
      title: 'Totalnya salah ☕',
      round: 2,
      project: 'New checkout',
    });
    expect(items[0]?.picture).toEqual({ file: 'EBESExQVFhcYGRobHB0eHw', width: 1600, height: 900 });
    expect(items[1]).toMatchObject({ state: 'fixed', by: 'Budi', picture: null, note: '' });
  });

  it('reads what came after beta.20, and nothing of it in a list from before', () => {
    const now = parseFindings(added.plaintext);
    expect(now?.replies).toBe(true);
    const item = now?.items[0];
    expect(item?.urgent).toBe(true);
    expect(item && picturesOf(item).map(({ width }) => width)).toEqual([1600, 800, 640]);
    expect(item?.talk.map(({ from, kind, text }) => [from, kind, text])).toEqual([
      ['developer', 'question', 'Which city?\nI tried Solo.'],
      ['tester', 'reply', 'Any city.'],
    ]);
    expect(item?.talk.map(({ id }) => id)).toEqual(['MDEyMzQ1Njc4OTo7PD0-Pw', null]);
    expect(list().replies).toBe(false);
    for (const old of [...list().items, now?.items[1]])
      expect(old).toMatchObject({ more: [], urgent: false, talk: [] });
  });

  it('says urgent in words, until it is done', () => {
    const view = (state: string, language: string) => {
      const shown = changed((data) => Object.assign(first(data), { urgent: true, state }));
      if (!shown) throw new Error('it is a valid list');
      const load = () => new Promise<string>(() => {});
      return findingsView(shown, { language, load }).article.querySelector('.urgent')?.textContent;
    };
    expect([view('open', 'en'), view('fixed', 'id'), view('done', 'en')]).toEqual([
      'Urgent',
      'Mendesak',
      undefined,
    ]);
  });

  it('refuses pictures Pewit does not make, and skips a message it does not know', () => {
    const picture = { file: 'x', width: 1, height: 1 };
    const more = (value: unknown, also: object = {}) =>
      changed((data) => Object.assign(first(data), { more: value }, also));
    expect(more([picture])?.items[0]?.more).toEqual([picture]);
    for (const wrong of ['x', [null], [{ ...picture, file: '../x' }], Array(6).fill(picture)])
      expect(more(wrong)).toBeNull();
    // Without a first one there is nothing after it.
    expect(more([picture], { picture: undefined })).toBeNull();

    const message = { from: 'tester', kind: 'reply', text: 'a', at: 1 };
    const talk = (value: unknown) => changed((data) => (first(data)['talk'] = value));
    const kinds = [
      { ...message, kind: 'praise' },
      { ...message, kind: 'question' },
      { ...message, from: 'robot' },
      { ...message, text: 7 },
      null,
    ];
    expect(talk([...kinds, message])?.items[0]?.talk).toHaveLength(1);
    expect(talk('x')).toBeNull();
    const many = Array.from({ length: 9 }, (_, at) => ({ ...message, at }));
    expect(talk(many)?.items[0]?.talk.map(({ at }) => at)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('refuses what it does not know instead of showing half of it', () => {
    expect(parseFindings('nonsense')).toBeNull();
    expect(changed((data) => (data['v'] = 5))).toBeNull();
    expect(changed((data) => (first(data)['state'] = 'draft'))).toBeNull();
    expect(changed((data) => (first(data)['title'] = 7))).toBeNull();
    expect(changed((data) => (first(data)['note'] = ['x']))).toBeNull();
    expect(
      changed((data) => (first(data)['picture'] = { file: '../x', width: 1, height: 1 })),
    ).toBeNull();
    expect(changed((data) => (data['items'] = [first(data), first(data)]))).toBeNull();
  });

  it('reads which answer the list has in it already', () => {
    expect(list().items[0]?.seen).toBeNull();
    expect(changed((data) => (first(data)['seen'] = 'ab12'))?.items[0]?.seen).toBe('ab12');
    expect(changed((data) => (first(data)['seen'] = 7))).toBeNull();
  });

  it('shows text as text, whatever was typed', () => {
    const hostile = changed((data) => {
      first(data)['title'] = '<img src=x onerror=alert(1)>';
      first(data)['address'] = 'javascript:alert(1)';
    });
    if (!hostile) throw new Error('it is a valid list');
    const { article } = findingsView(hostile, {
      language: 'en',
      load: () => new Promise(() => {}),
    });
    expect(article.querySelector('h2')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(article.querySelectorAll('a, script')).toHaveLength(0);
    expect(article.querySelectorAll('img')).toHaveLength(1);
  });

  it('puts the picture in, or says that it could not', async () => {
    const load = vi.fn(() => Promise.resolve('data:image/png;base64,AA'));
    const { article } = findingsView(list(), { language: 'en', load });
    await vi.waitFor(() =>
      expect(article.querySelector('img')?.src).toBe('data:image/png;base64,AA'),
    );
    expect(load).toHaveBeenCalledWith('EBESExQVFhcYGRobHB0eHw');
    const lost = findingsView(list(), { language: 'id', load: () => Promise.reject(new Error()) });
    await vi.waitFor(() =>
      expect(lost.article.textContent).toContain('Gambar tidak dapat dibuka.'),
    );
  });

  it('keeps a quiet place while a picture is on its way, and after it failed none', async () => {
    let settle: { there: (address: string) => void; lost: () => void } | undefined;
    const load = () =>
      new Promise<string>((there, lost) => (settle = { there, lost: () => lost(new Error()) }));
    const { article } = findingsView(list(), { language: 'en', load });
    const figure = article.querySelector('figure');
    const busy = () => figure?.getAttribute('aria-busy');
    expect(busy()).toBe('true');
    settle?.lost();
    await vi.waitFor(() => expect(busy()).toBe('false'));
    article.querySelector<HTMLButtonElement>('.again')?.click();
    expect(busy()).toBe('true');
    settle?.there('data:image/png;base64,AA');
    await vi.waitFor(() => expect(busy()).toBe('false'));
    expect(figure?.classList.contains('ready')).toBe(true);
  });

  it('shows several pictures one at a time, all of them small, and goes round', async () => {
    const shown = parseFindings(added.plaintext);
    if (!shown) throw new Error('the vector must be readable');
    const load = vi.fn((file: string) => Promise.resolve(`data:image/png;base64,${file}`));
    const { article } = findingsView(shown, { language: 'en', load });
    const [first] = shown.items;
    const files = first ? picturesOf(first).map(({ file }) => file) : [];
    const large = () => article.querySelector<HTMLImageElement>('.step.now img');
    const small = [...article.querySelectorAll<HTMLButtonElement>('.strip button')];
    const place = () => article.querySelector('.turn span')?.textContent;
    const beside = (name: string) =>
      article.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)?.click();
    await vi.waitFor(() => expect(article.querySelectorAll('.strip img')).toHaveLength(3));
    // In their order, the large one first.
    expect(load.mock.calls.map(([file]) => file)).toEqual(files);
    expect(large()?.src).toContain(files[0]);
    expect(place()).toBe('1 of 3');
    beside('Previous picture');
    expect(place()).toBe('3 of 3');
    expect(large()?.src).toContain(files[2]);
    expect(small.map((one) => one.getAttribute('aria-current'))).toEqual([null, null, 'true']);
    beside('Next picture');
    expect(place()).toBe('1 of 3');
    small[1]?.click();
    expect(large()?.alt).toMatch(/^Picture 2 of 3, /);
    // One picture has nothing of this.
    const one = findingsView(list(), { language: 'en', load }).article;
    expect(one.querySelector('.steps, .strip, .turn')).toBeNull();
  });

  it('links to a web address, and lets a picture be tried again', async () => {
    const place = (address: string) => {
      const one = changed((data) => (first(data)['address'] = address));
      if (!one) throw new Error('it is a valid list');
      return findingsView(one, { language: 'en', load: () => new Promise(() => {}) }).article;
    };
    const link = place('https://shop.test/cart#/orders/7').querySelector('a');
    expect([link?.href, link?.rel, link?.target]).toEqual([
      'https://shop.test/cart#/orders/7',
      'noopener noreferrer',
      '_blank',
    ]);
    for (const other of ['data:text/html,x', 'shop.test', 'https://', ' https://shop.test'])
      expect(place(other).querySelector('a')).toBeNull();

    const load = vi
      .fn(() => Promise.resolve('data:image/png;base64,AA'))
      .mockRejectedValueOnce(new Error('offline'));
    const { article } = findingsView(list(), { language: 'en', load });
    await vi.waitFor(() => expect(article.querySelector('.again')).not.toBeNull());
    article.querySelector<HTMLButtonElement>('.again')?.click();
    await vi.waitFor(() => expect(article.querySelector('figure.ready img')).not.toBeNull());
  });

  it('names a state in words, also a returned one and who fixed it', () => {
    const t = findingStrings('en');
    const [returned, fixed] = list().items;
    if (!returned || !fixed) throw new Error('two items');
    expect(stateName(returned, t)).toBe('Returned');
    expect(stateName(fixed, t)).toBe('Fixed by Budi');
    expect(stateName({ ...fixed, state: 'done' }, t)).toBe('Done');
  });
});
