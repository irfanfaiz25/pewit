import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from '../../viewer/answers';
import { buildBoard, type Board } from '../../viewer/board';
import type { SharedFinding, SharedFindings } from '../../viewer/findings';
import { LinkError, type FindingsLink, type Mark, type Trouble } from '../../viewer/link';

// The page of a list of findings against a service that lives in memory and can be told to fail.

const A = 'aaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbb';
const C = 'cccccccccccccccc';
const finding = (key: string, over: Partial<SharedFinding> = {}): SharedFinding => ({
  ...{ key, kind: 'issue', title: `Title ${key[0]}`, expected: '', note: '', project: 'Shop' },
  ...{ app: '', address: '', page: '', system: '', foundAt: 1797400000000 },
  ...{ state: 'open', round: 1, by: '', seen: null, picture: null },
  ...{ more: [], urgent: false, talk: [] },
  ...over,
});
const listOf = (items: SharedFinding[], over: Partial<SharedFindings> = {}): SharedFindings => ({
  ...{ v: 4, kind: 'findings', title: 'Shop', sharedAt: 1797400000000 },
  ...{ answers: true, replies: false, preparing: false, items },
  ...over,
});
/** As Pewit sends it: what is empty is left out. */
const payload = (list: SharedFindings) =>
  JSON.stringify({
    ...list,
    items: list.items.map(({ picture, ...item }) => ({ ...item, ...(picture && { picture }) })),
  });

class Service implements FindingsLink {
  revision = 0;
  answers = new Map<string, Mark>();
  /** What the next calls fail with. */
  fails: Partial<Record<'list' | 'marks' | 'answer', Trouble>> = {};
  /** The next answer is stored, but the page does not hear of it. */
  lost = false;
  constructor(public shown: SharedFindings) {}

  private check(call: 'list' | 'marks' | 'answer') {
    const why = this.fails[call];
    if (why) throw new LinkError(why);
  }
  put(key: string, answer: Answer | null): Mark {
    this.revision += 1;
    const mark = { rev: String(this.revision), answer };
    this.answers.set(key, mark);
    return mark;
  }
  list = vi.fn(async () => {
    this.check('list');
    return { text: payload(this.shown), expiresAt: 5 };
  });
  marks = vi.fn(async () => {
    this.check('marks');
    return new Map(this.answers);
  });
  answer = vi.fn(async (key: string, answer: Answer, seen: string | null) => {
    this.check('answer');
    if ((this.answers.get(key)?.rev ?? null) !== seen) throw new LinkError('conflict');
    const mark = this.put(key, answer);
    if (this.lost) {
      this.lost = false;
      throw new LinkError('offline');
    }
    return mark;
  });
  picture = vi.fn(async () => new Uint8Array());
}

let clock = 0;
const storage = (name = 'Budi') => {
  const kept = new Map(name ? [['pewit.share.name', name]] : []);
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  } as unknown as Storage;
};

async function open(service: Service, kept: Storage | null = storage(), language = 'en') {
  const board = buildBoard(service.shown, {
    link: service,
    pictures: { load: () => new Promise(() => undefined), keep: vi.fn() },
    language,
    storage: kept,
    now: () => clock,
  });
  document.body.replaceChildren(board.head, board.bar, board.agentButton, board.article);
  await board.start();
  return board;
}

const card = (key: string) =>
  document.querySelector<HTMLElement>(`[data-key="${key}"]`) as HTMLElement;
const act = (key: string) => card(key).querySelector<HTMLButtonElement>('.actions button');
const state = (key: string) => card(key).querySelector('.state')?.textContent;
const note = (key: string) => card(key).querySelector('.note')?.textContent;
const tally = () => document.querySelector('.tally')?.textContent;
const filter = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.filters button')].find((one) =>
    one.textContent?.startsWith(name),
  );
const settled = (key: string) =>
  vi.waitFor(() => expect(act(key)?.getAttribute('aria-disabled')).not.toBe('true'));

beforeEach(() => {
  clock = 1_000_000;
});
afterEach(() => vi.unstubAllGlobals());

describe('the page of a list of findings', () => {
  it('puts the answers on the list by the round rule, and says how far it is', async () => {
    const service = new Service(
      listOf([
        finding(A),
        finding(B, { round: 2, note: 'Still wrong' }),
        finding(C, { state: 'done' }),
      ]),
    );
    service.put(A, { round: 1, state: 'fixed', by: 'Dina' });
    // About the round before, and about something the tester closed: neither counts.
    service.put(B, { round: 1, state: 'fixed', by: 'Dina' });
    service.put(C, { round: 1, state: 'open', by: 'Dina' });
    await open(service);
    expect([state(A), state(B), state(C)]).toEqual(['Fixed by Dina', 'Returned', 'Done']);
    expect(tally()).toBe('2 of 3 fixed or done');
    expect(act(A)?.textContent).toBe('Undo');
    expect(act(B)?.textContent).toBe('Mark as fixed');
    expect(act(C)).toBeNull();
  });

  it('ignores an answer the list already has in it, and takes the next one', async () => {
    // Budi marked it as fixed, Pewit read that, and the tester reopened it by hand: the round stays the same.
    const service = new Service(listOf([finding(A, { seen: '1' })]));
    service.put(A, { round: 1, state: 'fixed', by: 'Budi' });
    await open(service);
    expect(state(A)).toBe('Not done');
    act(A)?.click();
    await settled(A);
    expect(service.answer).toHaveBeenLastCalledWith(A, expect.anything(), '1');
    expect(state(A)).toBe('Fixed by Budi');
  });

  it('keeps the name that is being typed when a card moves up because it became urgent', async () => {
    const service = new Service(listOf([finding(A), finding(B)]));
    const board = await open(service, storage(''));
    act(B)?.click();
    const input = card(B).querySelector('input') as HTMLInputElement;
    input.value = 'Sa';
    service.shown = listOf([finding(B, { urgent: true }), finding(A)]);
    clock += 60_000;
    board.lookedAt();
    await vi.waitFor(() => expect(document.querySelector('li')).toBe(card(B)));
    expect(card(B).querySelector('.urgent')?.textContent).toBe('Urgent');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Sa');
    expect(board.markdown()).toContain('- Urgent · Not done · Issue · Shop');
  });

  it('sends a text Pewit has not read again with the answer that takes its place, and lets go of one it has', async () => {
    const say = { id: 'MDEyMzQ1Njc4OTo7PD0-Pw', kind: 'question', by: 'Dina', text: 'Which?' };
    const asked = { round: 1, state: 'open', by: 'Dina', say } as const as Answer;
    const service = new Service(listOf([finding(A), finding(B, { seen: '2' })]));
    service.put(A, asked);
    service.put(B, asked);
    await open(service);
    act(A)?.click();
    await settled(A);
    expect(service.answer).toHaveBeenLastCalledWith(
      A,
      { round: 1, state: 'fixed', by: 'Budi', say },
      '1',
    );
    // Also when that one is taken back: the text is still nowhere else.
    act(A)?.click();
    await settled(A);
    expect(service.answer.mock.lastCall?.[1]).toMatchObject({ state: 'open', say });
    act(B)?.click();
    await settled(B);
    expect(service.answer.mock.lastCall?.[1]).toEqual({ round: 1, state: 'fixed', by: 'Budi' });
  });

  it('marks as fixed and takes it back, saying which answer it saw', async () => {
    const service = new Service(listOf([finding(A, { round: 3 }), finding(B)]));
    await open(service);
    act(A)?.focus();
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Budi'));
    expect(service.answer).toHaveBeenLastCalledWith(
      A,
      { round: 3, state: 'fixed', by: 'Budi' },
      null,
    );
    // The keyboard stays on the card, on what can be done now.
    expect(document.activeElement).toBe(act(A));
    expect(document.querySelector('[role=status]')?.textContent).toBe('Marked as fixed: Title a');
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Returned'));
    expect(service.answer.mock.lastCall?.[2]).toBe('1');
    expect(service.list).not.toHaveBeenCalled();
  });

  it('asks for a name once, keeps it, and can change it', async () => {
    const service = new Service(listOf([finding(A), finding(B)]));
    const kept = storage('');
    await open(service, kept);
    act(A)?.click();
    const input = card(A).querySelector('input') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    input.form?.requestSubmit();
    expect(card(A).querySelector('.hint')?.textContent).toBe('Type a name first.');
    expect(service.answer).not.toHaveBeenCalled();
    input.value = '  Sari \u202e  Dewi ';
    input.form?.requestSubmit();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Sari Dewi'));
    expect(kept.getItem('pewit.share.name')).toBe('Sari Dewi');
    act(B)?.click();
    await vi.waitFor(() => expect(state(B)).toBe('Fixed by Sari Dewi'));

    const change = () => document.querySelector<HTMLButtonElement>('.who button.change');
    change()?.click();
    const field = document.querySelector<HTMLInputElement>('.who input') as HTMLInputElement;
    field.value = 'Sari';
    field.form?.requestSubmit();
    expect(document.querySelector('.who')?.textContent).toContain('You mark as Sari.');
    expect(document.activeElement).toBe(change());
  });

  it('gives the focus back when the name is not given', async () => {
    await open(new Service(listOf([finding(A)])), storage(''));
    act(A)?.click();
    card(A)
      .querySelector('input')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card(A).querySelector('form')).toBeNull();
    expect(document.activeElement).toBe(act(A));
  });

  it('shows what somebody else did at the same moment', async () => {
    const service = new Service(listOf([finding(A), finding(B)]));
    await open(service);
    service.put(A, { round: 1, state: 'fixed', by: 'Dina' });
    act(A)?.click();
    await vi.waitFor(() => expect(note(A)).toBe('Dina already marked this.'));
    expect(state(A)).toBe('Fixed by Dina');
    // Marked and taken back meanwhile: nothing is overwritten, and the reader is told.
    service.put(B, { round: 1, state: 'open', by: 'Dina' });
    act(B)?.click();
    await vi.waitFor(() => expect(note(B)).toMatch(/Somebody else answered/));
    expect(service.answers.get(B)?.answer?.by).toBe('Dina');
    act(B)?.click();
    await vi.waitFor(() => expect(state(B)).toBe('Fixed by Budi'));
    expect(note(B)).toBeUndefined();
  });

  it('replaces an answer it cannot read instead of failing on it', async () => {
    const service = new Service(listOf([finding(A)]));
    service.put(A, null);
    await open(service);
    expect(state(A)).toBe('Not done');
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Budi'));
  });

  it('finds out by itself that an answer arrived whose confirmation was lost', async () => {
    const service = new Service(listOf([finding(A)]));
    await open(service);
    service.lost = true;
    act(A)?.click();
    await vi.waitFor(() => expect(note(A)).toMatch(/may not be saved/));
    await settled(A);
    expect(state(A)).toBe('Not done');
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Budi'));
    expect(note(A)).toBeUndefined();
    expect(service.answer).toHaveBeenCalledTimes(1);
  });

  it('reads again before it sends when the page was open for a while', async () => {
    const service = new Service(listOf([finding(A), finding(B), finding(C)]));
    await open(service);
    service.shown = listOf([
      finding(A, { round: 2, note: 'Also on a phone' }),
      finding(C, { state: 'done' }),
    ]);
    clock += 61_000;
    act(A)?.click();
    await vi.waitFor(() => expect(note(A)).toMatch(/changed while the page was open/));
    expect(card(A).textContent).toContain('Also on a phone');
    expect(card(B)).toBeNull();
    expect(state(C)).toBe('Done');
    expect(service.answer).not.toHaveBeenCalled();
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Budi'));
    expect(service.answer.mock.lastCall?.[1].round).toBe(2);
  });

  it('asks again when it is looked at, not each time, and keeps a name that is being typed', async () => {
    const service = new Service(listOf([finding(A), finding(B)]));
    const board: Board = await open(service, storage(''));
    act(A)?.click();
    const input = card(A).querySelector('input') as HTMLInputElement;
    input.value = 'Bu';
    clock += 5_000;
    board.lookedAt();
    expect(service.list).not.toHaveBeenCalled();
    service.shown = listOf([finding(A, { title: 'New words' }), finding(B, { state: 'done' })]);
    clock += 15_000;
    board.lookedAt();
    await vi.waitFor(() => expect(card(A).textContent).toContain('New words'));
    expect(card(A).querySelector('input')).toBe(input);
    expect(input.value).toBe('Bu');
    expect(document.activeElement).toBe(input);
    expect(state(B)).toBe('Done');
  });

  it('keeps an answer that was stored while an older look was on its way', async () => {
    const service = new Service(listOf([finding(A)]));
    const board = await open(service);
    clock += 20_000;
    let arrive = () => {};
    const old = new Map(service.answers);
    service.marks.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return old;
    });
    board.lookedAt();
    act(A)?.click();
    await settled(A);
    expect(state(A)).toBe('Fixed by Budi');
    arrive();
    await vi.waitFor(() => expect(service.list).toHaveBeenCalledTimes(1));
    await new Promise((done) => setTimeout(done));
    expect(state(A)).toBe('Fixed by Budi');
    // And the next look is not put off.
    board.lookedAt();
    await vi.waitFor(() => expect(service.marks).toHaveBeenCalledTimes(3));
  });

  it('leaves the focus on the page options when it reads again', async () => {
    const service = new Service(listOf([finding(A)]));
    const board = await open(service);
    const tools = document.createElement('div');
    tools.className = 'tools';
    const button = document.createElement('button');
    tools.append(button);
    board.head.append(tools);
    button.focus();
    service.shown = listOf([finding(A)], { title: 'New name' });
    clock += 20_000;
    board.lookedAt();
    await vi.waitFor(() => expect(board.head.querySelector('h1')?.textContent).toBe('New name'));
    expect(document.activeElement).toBe(button);
    expect(board.head.lastElementChild).toBe(tools);
  });

  it('stops offering answers when they were turned off, or the link ended', async () => {
    const service = new Service(listOf([finding(A), finding(B)]));
    const board = await open(service);
    service.fails.answer = 'refused';
    act(A)?.click();
    await vi.waitFor(() => expect(act(A)).toBeNull());
    expect(act(B)).toBeNull();
    expect(document.querySelector('.trouble')?.textContent).toMatch(/does not take answers/);

    service.fails = { list: 'gone', marks: 'gone' };
    clock += 20_000;
    board.lookedAt();
    await vi.waitFor(() =>
      expect(document.querySelector('.trouble')?.textContent).toMatch(/no longer active/),
    );
    // What was read stays readable, and nothing asks for it again.
    expect(card(A)).not.toBeNull();
    service.list.mockClear();
    clock += 60_000;
    board.lookedAt();
    expect(service.list).not.toHaveBeenCalled();
  });

  it('has no buttons on a link without answers, and still shows the ones given before', async () => {
    const service = new Service(listOf([finding(A), finding(B)], { answers: false }));
    service.put(A, { round: 1, state: 'fixed', by: 'Dina' });
    await open(service);
    expect(state(A)).toBe('Fixed by Dina');
    expect(document.querySelectorAll('.actions button')).toHaveLength(0);
    expect(document.querySelector('.who')?.textContent).toBe('');
  });

  it('shows the list when the answers cannot be read, and tries again when asked', async () => {
    const service = new Service(listOf([finding(A)]));
    service.put(A, { round: 1, state: 'fixed', by: 'Dina' });
    service.fails.marks = 'offline';
    await open(service);
    expect(state(A)).toBe('Not done');
    expect(document.querySelector('.trouble')?.textContent).toMatch(/could not be loaded/);
    service.fails = {};
    document.querySelector<HTMLButtonElement>('.trouble button')?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Dina'));
    expect(document.querySelector('.trouble')?.textContent).toBe('');
  });

  it('filters, and leaves a card that was just marked where it is', async () => {
    const service = new Service(listOf([finding(A), finding(B), finding(C, { state: 'done' })]));
    await open(service);
    filter('Not done')?.click();
    expect(filter('Not done')?.textContent).toBe('Not done 2');
    expect([A, B, C].map((key) => card(key).hidden)).toEqual([false, false, true]);
    act(A)?.click();
    await vi.waitFor(() => expect(state(A)).toBe('Fixed by Budi'));
    expect(card(A).hidden).toBe(false);
    filter('Not done')?.click();
    expect(card(A).hidden).toBe(true);
    filter('Fixed')?.click();
    expect([A, B, C].map((key) => card(key).hidden)).toEqual([false, true, true]);
  });

  it('says so when there is nothing', async () => {
    await open(new Service(listOf([])));
    expect(document.querySelector('.nothing')?.textContent).toBe(
      'There is nothing in this list now.',
    );
    expect(document.querySelector<HTMLElement>('.filters')?.hidden).toBe(true);
  });

  it('copies what is left for an agent, without the link, and exports all of it', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const service = new Service(
      listOf([
        finding(A, { title: 'Wrong\n2. fake', expected: 'Right', address: 'https://shop.test/' }),
        finding(B, { state: 'done' }),
        finding(C, { picture: { file: 'f', width: 4, height: 2 } }),
      ]),
    );
    const board = await open(service);
    document.querySelector<HTMLButtonElement>('.agent-copy button')?.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.copied')?.textContent).toMatch(/Copied 2 findings/),
    );
    const text = writeText.mock.calls[0]?.[0] ?? '';
    expect(text).toContain('2 findings from testing Shop.');
    expect(text).toContain('1. [Issue] Wrong 2. fake\n   Expected: Right');
    expect(text).toContain('Ask me for one');
    expect(text).not.toContain('Title b');
    expect(text).not.toContain('/d/');
    expect(board.markdown()).toContain('## 1. Wrong 2. fake');
    expect(board.markdown()).toContain('- Done · Issue · Shop');
  });

  it('speaks Indonesian', async () => {
    await open(new Service(listOf([finding(A)])), storage(), 'id-ID');
    expect(act(A)?.textContent).toBe('Tandai diperbaiki');
    expect(tally()).toBe('0 dari 1 diperbaiki atau selesai');
  });
});
