import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type {
  BrowserPage,
  Finding,
  FindingCardApi,
  FindingInput,
  StillShown,
  TestingSession,
} from '@/lib/ipc/findings';
import { expectAccessible } from '@/test/a11y';
import { aMessage, aFinding, aPicture, aProject, aSession, aSpace } from '@/test/findings';
import type { PageOffer } from '../page';
import { FindingCardView } from './FindingCardView';
import { KEEP_AFTER_MS, useFindingCard } from './useFindingCard';

const words = (title: string, project: string | null) => ({
  title: project ? `Saved in ${project}` : 'Finding saved',
  detail: title,
});

function makeApi(finding: Finding) {
  return {
    get: vi.fn(() => Promise.resolve(finding)),
    save: vi.fn((_id: string, input: FindingInput) =>
      input.draft || input.title.trim()
        ? Promise.resolve({
            ...finding,
            ...input,
            pictures: input.pictures.map(({ id, original, marks }) =>
              aPicture({ id, original, marks }),
            ),
            title: input.title.trim(),
            state: input.draft ? ('draft' as const) : ('open' as const),
          })
        : Promise.reject({ code: 'invalid', field: 'title', reason: 'empty' }),
    ),
    reply: vi.fn((_id: string, text: string) =>
      Promise.resolve({
        ...finding,
        talk: [...finding.talk, aMessage({ id: 'r', from: 'tester', kind: 'reply', by: '', text })],
      }),
    ),
    discard: vi.fn(() => Promise.resolve()),
    picture: vi.fn<FindingCardApi['picture']>(() => Promise.resolve('data:image/png;base64,AA')),
    takePicture: vi.fn<FindingCardApi['takePicture']>(() => Promise.resolve(finding)),
    addPicture: vi.fn<FindingCardApi['addPicture']>(() => Promise.resolve(finding)),
    takeRecording: vi.fn<FindingCardApi['takeRecording']>(() => Promise.resolve(finding)),
    recording: vi.fn<FindingCardApi['recording']>(() => Promise.resolve(new Blob(['movie']))),
    cutRecording: vi.fn<FindingCardApi['cutRecording']>(() => Promise.resolve(finding)),
    removeRecording: vi.fn<FindingCardApi['removeRecording']>(() => Promise.resolve(finding)),
    projects: vi.fn(() =>
      Promise.resolve([
        aProject('p1', 'New checkout'),
        aProject('p2', 'Search'),
        aProject('p3', 'Garden', 'home'),
      ]),
    ),
    createProject: vi.fn((spaceId: string, name: string) =>
      Promise.resolve(aProject('p9', name, spaceId)),
    ),
    spaces: vi.fn(() => Promise.resolve([aSpace('work', 'Work'), aSpace('home', 'Home')])),
    uncovered: vi.fn(() =>
      Promise.resolve<StillShown>({ uncovered: [], removed: false, recording: false }),
    ),
    updateLinks: vi.fn(() => Promise.resolve()),
    makeRoom: vi.fn<FindingCardApi['makeRoom']>(() => Promise.resolve()),
    zoom: vi.fn<FindingCardApi['zoom']>((_id, _title, _pictures, at) =>
      Promise.resolve({ at, back: true }),
    ),
    close: vi.fn(() => Promise.resolve()),
    onLeave: vi.fn(() => Promise.resolve(() => {})),
    testing: vi.fn(() => Promise.resolve<TestingSession | null>(null)),
    openPermission: vi.fn(() => Promise.resolve()),
    browserPage: vi.fn((): Promise<BrowserPage> =>
      Promise.resolve({ access: 'allowed', address: 'https://shop.test/cart', title: 'Cart' }),
    ),
    openAutomation: vi.fn(() => Promise.resolve()),
  } satisfies FindingCardApi;
}

function Harness({
  api,
  problem = null,
  offer = null,
}: {
  api: FindingCardApi;
  problem?: 'permission' | 'picture' | null;
  offer?: PageOffer | null;
}) {
  const card = useFindingCard(api, 'f1', words);
  return <FindingCardView card={card} problem={problem} offer={offer} api={api} />;
}

const draft = (patch: Partial<Finding> = {}) =>
  aFinding({ state: 'draft', title: '', pictures: [aPicture()], ...patch });
const titleField = () => screen.findByRole('textbox', { name: 'What did you find?' });
const last = (api: ReturnType<typeof makeApi>) => api.save.mock.lastCall?.[1];

/** The picture on the screen is 400 by 200 points, at 0,0: half of its own size. */
beforeEach(async () => {
  await i18n.changeLanguage('en');
  // The events of a test have no real pointer to hold on to.
  Element.prototype.setPointerCapture = vi.fn();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    ...{ left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, x: 0, y: 0 },
    toJSON: () => ({}),
  });
  // jsdom has none: texts on a picture are measured without one.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

const canvas = () => screen.findByRole('group', { name: /The picture/ });
function drag(from: Element, start: [number, number], end: [number, number]) {
  const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
  fireEvent.pointerDown(from, at(start));
  fireEvent.pointerMove(from, at(end));
  fireEvent.pointerUp(from, at(end));
}

describe('the card of a finding', () => {
  it('says that it goes where testing is, and one choice changes only this one', async () => {
    const api = makeApi(draft({ projectId: 'p1' }));
    api.testing.mockResolvedValue(aSession());
    const { container } = render(<Harness api={api} />);
    const goes = await screen.findByRole('button', {
      name: 'Testing New checkout, 7. Where it goes: Work, New checkout',
    });
    expect(goes).toHaveTextContent('Testing New checkout, 7');
    await expectAccessible(container);
    await userEvent.click(goes);
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Search' }));
    expect(
      await screen.findByRole('button', { name: 'Where it goes: Work, Search' }),
    ).toHaveTextContent('Search');
  });

  it('names the project alone, and the Space only when the project does not say where it is', async () => {
    const goes = async (projectId: string | null, more: ReturnType<typeof aProject>[] = []) => {
      const api = makeApi(draft({ projectId }));
      const list = [aProject('p1', 'New checkout'), aProject('p2', 'Search'), ...more];
      api.projects.mockResolvedValue(list);
      const { unmount } = render(<Harness api={api} />);
      const button = await screen.findByRole('button', { name: /^Where it goes/ });
      const seen = [button.textContent.replace('▾', ''), button.title];
      unmount();
      return seen;
    };
    // The Space is its colour, and the tooltip names it.
    expect(await goes('p1')).toEqual(['New checkout', 'Where it goes: Work, New checkout']);
    expect((await goes(null))[0]).toBe('WorkNo project');
    expect((await goes('p1', [aProject('p8', 'New checkout', 'home')]))[0]).toBe(
      'WorkNew checkout',
    );
  });

  it('says nothing of a session that is over, or of another place', async () => {
    for (const session of [aSession({ endedAt: 5 }), aSession({ projectId: 'p2' })]) {
      const api = makeApi(draft({ projectId: 'p1' }));
      api.testing.mockResolvedValue(session);
      const { unmount } = render(<Harness api={api} />);
      await screen.findByRole('button', { name: 'Where it goes: Work, New checkout' });
      expect(screen.queryByText(/^Testing/)).toBeNull();
      unmount();
    }
  });

  it('starts in the sentence, and Enter saves, closes and says where it went', async () => {
    const api = makeApi(draft({ projectId: 'p1' }));
    render(<Harness api={api} />);
    const title = await titleField();
    await waitFor(() => expect(title).toHaveFocus());
    await screen.findByRole('button', { name: 'Where it goes: Work, New checkout' });
    await userEvent.type(title, 'The total is wrong{Enter}');
    await waitFor(() =>
      expect(api.close).toHaveBeenCalledWith('f1', {
        title: 'Saved in New checkout',
        detail: 'The total is wrong',
      }),
    );
    expect(last(api)).toMatchObject({
      title: 'The total is wrong',
      pictures: [{ id: 'p1', original: 'original.png', marks: [] }],
      draft: false,
    });
  });

  it('is urgent with the switch or ⌘U, also while typing, and keeps that in the draft', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const title = await titleField();
    const urgent = screen.getByRole('switch', { name: 'Urgent' });
    expect(urgent).toHaveAttribute('aria-checked', 'false');
    await userEvent.type(title, 'Cannot pay');
    await userEvent.keyboard('{Meta>}u{/Meta}');
    expect(urgent).toHaveAttribute('aria-checked', 'true');
    expect(title).toHaveValue('Cannot pay');
    await waitFor(() => expect(last(api)).toMatchObject({ urgent: true, draft: true }), {
      timeout: KEEP_AFTER_MS * 3,
    });
    await userEvent.click(urgent);
    expect(urgent).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(urgent);
    await userEvent.type(title, '{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(last(api)).toMatchObject({ title: 'Cannot pay', urgent: true, draft: false });
  });

  describe('what it should be', () => {
    const expected = () => screen.findByRole('textbox', { name: 'What it should be' });

    it('keeps its lines: ⇧Enter starts one, a paste keeps them, and Enter saves', async () => {
      const api = makeApi(draft());
      render(<Harness api={api} />);
      await userEvent.type(await titleField(), 'Paying fails');
      const field = await expected();
      await userEvent.type(field, '1. Pay{Shift>}{Enter}{/Shift}');
      await userEvent.paste('2. See the total\n3. Done');
      expect(field).toHaveValue('1. Pay\n2. See the total\n3. Done');
      expect(api.close).not.toHaveBeenCalled();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(api.close).toHaveBeenCalled());
      expect(last(api)).toMatchObject({
        draft: false,
        expected: '1. Pay\n2. See the total\n3. Done',
      });
    });

    it('says its keys while it is written in, and near the end how much is left', async () => {
      render(<Harness api={makeApi(draft())} />);
      const field = await expected();
      const seen = (text: RegExp) =>
        screen.queryAllByText(text).filter((node) => !node.classList.contains('sr-only'));
      expect(seen(/⇧Enter/)).toHaveLength(0);
      expect(field).toHaveAccessibleDescription('Enter saves, ⇧Enter starts a line');
      await userEvent.click(field);
      expect(seen(/⇧Enter/)).toHaveLength(1);
      fireEvent.change(field, { target: { value: 'x'.repeat(999) } });
      expect(field).toHaveAccessibleDescription('1 character left');
      expect(seen(/1 character left/)).toHaveLength(1);
      await userEvent.click(await titleField());
      expect(seen(/left/)).toHaveLength(0);
    });

    it('grows to six lines, scrolls after that, and asks for the room', async () => {
      const height = vi
        .spyOn(HTMLTextAreaElement.prototype, 'scrollHeight', 'get')
        .mockImplementation(function (this: HTMLTextAreaElement) {
          return 18 + 18 * this.value.split('\n').length;
        });
      const api = makeApi(draft({ pictures: [] }));
      render(<Harness api={api} problem="picture" />);
      const field = await expected();
      expect(field).toHaveStyle({ height: '36px', overflowY: 'hidden' });
      expect(api.makeRoom).not.toHaveBeenCalled();
      fireEvent.change(field, { target: { value: 'a\nb\nc' } });
      expect(field).toHaveStyle({ height: '72px' });
      expect(api.makeRoom).toHaveBeenLastCalledWith('f1', 2, true);
      fireEvent.change(field, { target: { value: 'a\n'.repeat(9) } });
      expect(field).toHaveStyle({ height: '126px', overflowY: 'auto' });
      expect(api.makeRoom).toHaveBeenLastCalledWith('f1', 5, true);
      height.mockRestore();
    });
  });

  it('says that a link still shows what was covered, and updates it before closing', async () => {
    const cover = { kind: 'cover' as const, x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };
    const api = makeApi(
      draft({ title: 'The total is wrong', pictures: [aPicture({ marks: [cover] })] }),
    );
    api.uncovered.mockResolvedValue({ uncovered: [1], removed: false, recording: false });
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '{Enter}');
    expect(
      await screen.findByText('Saved. The link still shows the picture without this cover.'),
    ).toBeInTheDocument();
    expect(api.close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Update link' }));
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.updateLinks).toHaveBeenCalledWith('f1');
  });

  it('takes an edit after that as something to save again, and never as a draft', async () => {
    const cover = { kind: 'cover' as const, x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };
    const api = makeApi(
      draft({ title: 'The total is wrong', pictures: [aPicture({ marks: [cover] })] }),
    );
    api.uncovered.mockResolvedValue({ uncovered: [1], removed: false, recording: false });
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '{Enter}');
    await screen.findByRole('button', { name: 'Later' });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await userEvent.type(await titleField(), ' now');
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, KEEP_AFTER_MS + 100));
    expect(last(api)).toMatchObject({ draft: false });
  });

  it('stays open and says why when the link could not be updated', async () => {
    const cover = { kind: 'cover' as const, x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };
    const api = makeApi(
      draft({ title: 'The total is wrong', pictures: [aPicture({ marks: [cover] })] }),
    );
    api.uncovered.mockResolvedValue({ uncovered: [1], removed: false, recording: false });
    api.updateLinks.mockRejectedValue({ code: 'offline' });
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Update link' }));
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(1));
    expect(api.close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(api.close).toHaveBeenCalled());
  });

  it('says what is missing and stays open when there is no sentence', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Write something first.');
    expect(api.close).not.toHaveBeenCalled();
  });

  it('saves once when Enter is pressed twice', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), 'Twice{Enter}{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalledTimes(1));
    expect(api.save.mock.calls.filter(([, input]) => !input.draft)).toHaveLength(1);
  });

  it('throws an untouched draft away on Esc, and keeps one with words', async () => {
    const empty = makeApi(draft());
    const view = render(<Harness api={empty} />);
    await userEvent.type(await titleField(), '{Escape}');
    await waitFor(() => expect(empty.close).toHaveBeenCalledWith('f1'));
    expect(empty.discard).toHaveBeenCalledWith('f1');
    view.unmount();

    const written = makeApi(draft());
    render(<Harness api={written} />);
    await userEvent.type(await titleField(), 'Half a sen{Escape}');
    await waitFor(() => expect(written.close).toHaveBeenCalledWith('f1'));
    expect(written.discard).not.toHaveBeenCalled();
    expect(last(written)).toMatchObject({ title: 'Half a sen', draft: true });
  });

  it('keeps the words when they cannot be stored on Esc', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    await titleField();
    api.save.mockRejectedValue({ code: 'storage' });
    await userEvent.type(await titleField(), 'Disk is full{Escape}');
    expect(await screen.findByRole('alert')).toHaveTextContent('could not save');
    expect(api.close).not.toHaveBeenCalled();
    expect(await titleField()).toHaveValue('Disk is full');
  });

  it('keeps the draft while the person writes, but never saves an edited finding by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = makeApi(draft());
      const view = render(<Harness api={api} />);
      fireEvent.change(await titleField(), { target: { value: 'Typing' } });
      await act(() => vi.advanceTimersByTimeAsync(KEEP_AFTER_MS + 10));
      expect(api.save).toHaveBeenCalledTimes(1);
      expect(last(api)).toMatchObject({ title: 'Typing', draft: true });
      await act(() => vi.advanceTimersByTimeAsync(KEEP_AFTER_MS * 3));
      expect(api.save).toHaveBeenCalledTimes(1);
      view.unmount();

      const saved = makeApi(aFinding());
      render(<Harness api={saved} />);
      fireEvent.change(await titleField(), { target: { value: 'Changed' } });
      await act(() => vi.advanceTimersByTimeAsync(KEEP_AFTER_MS * 3));
      expect(saved.save).not.toHaveBeenCalled();
      fireEvent.keyDown(await titleField(), { key: 'Escape' });
      await waitFor(() => expect(saved.close).toHaveBeenCalledWith('f1'));
      expect(saved.save).not.toHaveBeenCalled();
      expect(saved.discard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes quietly after an edit', async () => {
    const api = makeApi(aFinding());
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '!{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalledWith('f1', undefined));
  });

  it('draws with the chosen tool, ignores a click, and goes back and forward', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const picture = await canvas();
    drag(picture, [40, 40], [41, 41]);
    expect(screen.queryByRole('button', { name: 'Box 1' })).toBeNull();
    drag(picture, [40, 40], [200, 100]);
    expect(await screen.findByRole('button', { name: 'Box 1' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Cover/ }));
    drag(picture, [200, 100], [400, 300]);
    expect(await screen.findByRole('button', { name: 'Cover 1' })).toBeInTheDocument();

    fireEvent.keyDown(picture, { key: 'z', metaKey: true });
    expect(screen.queryByRole('button', { name: 'Cover 1' })).toBeNull();
    fireEvent.keyDown(picture, { key: 'z', metaKey: true, shiftKey: true });
    expect(screen.getByRole('button', { name: 'Cover 1' })).toBeInTheDocument();

    await userEvent.type(await titleField(), 'Drawn{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(last(api)?.pictures[0]?.marks).toEqual([
      { kind: 'box', x1: 0.1, y1: 0.2, x2: 0.5, y2: 0.5 },
      { kind: 'cover', x1: 0.5, y1: 0.5, x2: 1, y2: 1 },
    ]);
  });

  it('moves and resizes a mark with the pointer', async () => {
    const mark = { kind: 'box' as const, x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 };
    const api = makeApi(draft({ pictures: [aPicture({ marks: [mark] })] }));
    render(<Harness api={api} />);
    drag(await screen.findByRole('button', { name: 'Box 1' }), [50, 30], [90, 50]);
    drag(screen.getByTestId('handle-x2-y2'), [160, 80], [200, 100]);
    await userEvent.type(await titleField(), 'Moved{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    const saved = last(api)?.pictures[0]?.marks[0];
    expect(saved?.x1).toBeCloseTo(0.2);
    expect(saved?.y1).toBeCloseTo(0.2);
    expect(saved?.x2).toBeCloseTo(0.5);
    expect(saved?.y2).toBeCloseTo(0.5);
  });

  it('does all of it with the keyboard', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    await canvas();
    screen.getByRole('button', { name: 'Arrow' }).focus();
    await userEvent.keyboard('{Enter}');
    const mark = await screen.findByRole('button', { name: 'Arrow 1' });
    await waitFor(() => expect(mark).toHaveFocus());
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowDown}{/Shift}');
    // Typing goes on in the sentence.
    await userEvent.keyboard('Look here{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    const saved = last(api);
    expect(saved?.title).toBe('Look here');
    expect(saved?.pictures[0]?.marks[0]?.x1).toBeCloseTo(0.36);
    expect(saved?.pictures[0]?.marks[0]?.y2).toBeCloseTo(0.66);
  });

  const at = (kind: 'number' | 'text', x: number, y: number) => ({
    kind,
    x1: x,
    y1: y,
    x2: x,
    y2: y,
  });
  const marksOf = (api: ReturnType<typeof makeApi>) => last(api)?.pictures[0]?.marks;
  const field = () => screen.queryByRole('textbox', { name: 'Text on the picture' });

  it('puts numbers with a click, each the next one, and counts again when asked', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const picture = await canvas();
    await userEvent.click(screen.getByRole('button', { name: /^Number, counts/ }));
    for (const x of [100, 200, 300]) drag(picture, [x, 100], [x, 100]);
    const again = () => screen.queryByRole('button', { name: 'Number again from 1' });
    expect(again()).toBeNull();
    act(() => screen.getByRole('button', { name: 'Number 2' }).focus());
    await userEvent.keyboard('{Backspace}');
    // The others keep their numbers until it is asked for.
    expect(screen.getByRole('button', { name: 'Number 3' })).toBeInTheDocument();
    await userEvent.click(again() as HTMLElement);
    expect(screen.queryByRole('button', { name: 'Number 3' })).toBeNull();
    expect(again()).toBeNull();

    await userEvent.type(await titleField(), 'Counted{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(marksOf(api)).toEqual([
      { ...at('number', 0.25, 0.5), number: 1 },
      { ...at('number', 0.75, 0.5), number: 2 },
    ]);
  });

  it('writes a text where the picture is clicked; its Enter and Esc are not those of the card', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const picture = await canvas();
    await userEvent.click(screen.getByRole('button', { name: 'Text' }));
    drag(picture, [40, 40], [40, 40]);
    expect(field()).toHaveFocus();
    await userEvent.keyboard('Should be 10%{Enter}');
    const mark = await screen.findByRole('button', { name: 'Text: Should be 10%' });
    await waitFor(() => expect(mark).toHaveFocus());
    expect(api.close).not.toHaveBeenCalled();

    // Enter opens it again, and Esc leaves it as it was.
    await userEvent.keyboard('{Enter}');
    expect(field()).toHaveValue('Should be 10%');
    await userEvent.keyboard(' or not{Escape}');
    expect(field()).toBeNull();
    expect(screen.getByRole('button', { name: 'Text: Should be 10%' })).toBeInTheDocument();

    // Going somewhere else keeps what was written, as one step to undo.
    fireEvent.doubleClick(screen.getByRole('button', { name: /^Text: / }));
    await userEvent.clear(field() as HTMLElement);
    await userEvent.type(field() as HTMLElement, 'Other');
    await userEvent.click(await titleField());
    expect(screen.getByRole('button', { name: 'Text: Other' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Text: Should be 10%' })).toBeInTheDocument();

    await userEvent.type(await titleField(), 'Written{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(marksOf(api)).toEqual([{ ...at('text', 0.1, 0.2), text: 'Should be 10%' }]);
  });

  it('looks closely at the pictures with the marks they have now, saved or not', async () => {
    const cover = { kind: 'cover' as const, x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 };
    const pictures = [aPicture(), aPicture({ id: 'p2', marks: [cover] })];
    const api = makeApi(draft({ title: 'Total', pictures }));
    render(<Harness api={api} />);
    const title = await titleField();
    // In a field Space is a space.
    await userEvent.type(title, ' x');
    expect(api.zoom).not.toHaveBeenCalled();
    drag(await canvas(), [40, 40], [200, 120]);
    api.zoom.mockResolvedValueOnce({ at: 1, back: true });
    act(() => screen.getByRole('main').focus());
    await userEvent.keyboard(' ');
    const [id, sentence, list, start] = api.zoom.mock.lastCall ?? [];
    expect([id, sentence, start]).toEqual(['f1', 'Total x', 0]);
    expect(list?.map(({ name }) => name)).toEqual(['Picture 1 of 2', 'Picture 2 of 2']);
    const marks = list?.map(({ look }) => (look.kind === 'drawing' ? look.picture.marks : null));
    expect(marks).toEqual([[expect.objectContaining({ kind: 'box' })], [cover]]);
    // What is drawn there comes back at once, on its own picture, with the same way back.
    const there = { kind: 'arrow' as const, x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.4 };
    const drawn = api.zoom.mock.lastCall?.[4];
    act(() => drawn?.({ id: 'p2', step: { kind: 'marks', marks: [cover, there] } }));
    // The one that was looked at last stays on show, and the button does the same.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Picture 2 of 2/ })).toHaveAttribute(
        'aria-current',
        'true',
      ),
    );
    expect(document.querySelectorAll('.mark')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Zoom' }));
    expect(api.zoom.mock.lastCall?.[3]).toBe(1);
    expect(api.zoom.mock.lastCall?.[2][1]?.look).toMatchObject({
      ...{ picture: { marks: [cover, there] }, past: [[cover]], next: [] },
    });
    act(() => api.zoom.mock.lastCall?.[4]?.({ id: 'p2', step: { kind: 'undo' } }));
    expect(document.querySelectorAll('.mark')).toHaveLength(1);
    await waitFor(() => expect(last(api)?.pictures[1]?.marks).toEqual([cover]), { timeout: 2000 });
  });

  it('never takes a cover away when a mark is dragged while a text is open', async () => {
    const text = { ...at('text', 0.1, 0.2), text: 'Old' };
    const box = { kind: 'box' as const, x1: 0.3, y1: 0.3, x2: 0.5, y2: 0.5 };
    const cover = { kind: 'cover' as const, x1: 0.6, y1: 0.6, x2: 0.9, y2: 0.9 };
    const api = makeApi(draft({ pictures: [{ ...aPicture(), marks: [text, box, cover] }] }));
    render(<Harness api={api} />);
    await canvas();
    fireEvent.doubleClick(await screen.findByRole('button', { name: /^Text: / }));
    await userEvent.clear(field() as HTMLElement);
    drag(document.querySelector('[data-kind="box"]') as Element, [160, 80], [200, 120]);
    await userEvent.type(await titleField(), 'Written{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(marksOf(api)).toEqual([box, cover]);
  });

  it('puts no text when nothing is written, and keeps what is written when the card is saved', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const picture = await canvas();
    await userEvent.type(await titleField(), 'Half written');
    await userEvent.click(screen.getByRole('button', { name: 'Text' }));
    drag(picture, [40, 40], [40, 40]);
    await userEvent.keyboard('{Enter}');
    expect(field()).toBeNull();
    expect(await titleField()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    drag(picture, [40, 40], [40, 40]);
    await userEvent.keyboard('Here');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(marksOf(api)).toEqual([{ ...at('text', 0.1, 0.2), text: 'Here' }]);
  });

  it('puts numbers and texts with the keyboard, and moves them', async () => {
    const api = makeApi(draft());
    const { container } = render(<Harness api={api} />);
    await canvas();
    screen.getByRole('button', { name: /^Number, counts/ }).focus();
    await userEvent.keyboard('{Enter}');
    const number = await screen.findByRole('button', { name: 'Number 1' });
    await waitFor(() => expect(number).toHaveFocus());
    // Shift has nothing to resize, so it moves too.
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowDown}{/Shift}');
    screen.getByRole('button', { name: 'Text' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('Here{Enter}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Text: Here' })).toHaveFocus());
    await expectAccessible(container);
    await userEvent.keyboard('Pointed{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    const [one, two] = marksOf(api) ?? [];
    expect(one?.x1).toBeCloseTo(0.51);
    expect(one?.y1).toBeCloseTo(0.51);
    expect(two?.text).toBe('Here');
  });

  it('draws a cover under everything else, as in the file', async () => {
    const box = { x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };
    const marks = [
      { ...at('number', 0.2, 0.2), number: 1 },
      { ...box, kind: 'cover' as const },
    ];
    render(<Harness api={makeApi(draft({ pictures: [aPicture({ marks })] }))} />);
    const picture = await canvas();
    const kinds = [...picture.querySelectorAll<SVGElement>('.mark')].map((one) => one.dataset.kind);
    expect(kinds).toEqual(['cover', 'number']);
  });

  it('removes the mark that has the focus', async () => {
    const mark = { kind: 'box' as const, x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 };
    const api = makeApi(draft({ pictures: [aPicture({ marks: [mark] })] }));
    render(<Harness api={api} />);
    const box = await screen.findByRole('button', { name: 'Box 1' });
    act(() => box.focus());
    await userEvent.keyboard('{Backspace}');
    expect(screen.queryByRole('button', { name: 'Box 1' })).toBeNull();
    expect(await titleField()).toHaveFocus();
  });

  it('chooses a project, also of another Space', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: /^Where it goes: Work/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Home' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Garden' }));
    await userEvent.type(await titleField(), 'Weeds{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(last(api)).toMatchObject({ spaceId: 'home', projectId: 'p3' });
  });

  it('makes a project in place; its Enter and Esc are not those of the card', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const openNew = async () => {
      await userEvent.click(await screen.findByRole('button', { name: /^Where it goes: Work/ }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'New project…' }));
    };
    await openNew();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name of the project' }), 'x{Escape}');
    expect(api.close).not.toHaveBeenCalled();
    await openNew();
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Name of the project' }),
      'Loyalty{Enter}',
    );
    await screen.findByRole('button', { name: 'Where it goes: Work, Loyalty' });
    expect(api.createProject).toHaveBeenCalledWith('work', 'Loyalty');
    expect(api.close).not.toHaveBeenCalled();
  });

  it('can be written without a picture, and says why there is none', async () => {
    const api = makeApi(draft({ pictures: [] }));
    render(<Harness api={api} problem="permission" />);
    await titleField();
    expect(screen.getByRole('alert')).toHaveTextContent('macOS must allow Pewit');
    expect(screen.queryByRole('toolbar')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open System Settings' }));
    expect(api.openPermission).toHaveBeenCalled();
  });

  it('still works when the file of the picture is gone, or the finding is', async () => {
    const api = makeApi(aFinding({ pictures: [aPicture()] }));
    api.picture.mockRejectedValue({ code: 'storage' });
    const view = render(<Harness api={api} />);
    expect(await screen.findByText('The picture is gone')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Box' })).toBeDisabled();
    view.unmount();

    const none = makeApi(aFinding());
    none.get.mockRejectedValue({ code: 'not_found', entity: 'finding' });
    render(<Harness api={none} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(none.close).toHaveBeenCalledWith('f1');
  });

  it('is accessible in both languages', async () => {
    const api = makeApi(
      draft({ pictures: [aPicture({ marks: [{ kind: 'box', x1: 0, y1: 0, x2: 1, y2: 1 }] })] }),
    );
    const { container } = render(<Harness api={api} problem="picture" />);
    await canvas();
    await expectAccessible(container);
    await act(() => i18n.changeLanguage('id'));
    expect(screen.getByRole('button', { name: 'Simpan' })).toBeInTheDocument();
  });
});

describe('where a finding was seen', () => {
  const address = () => screen.findByRole('textbox', { name: 'Address of the page' });
  const ask: PageOffer = { browser: 'dia', access: 'ask' };
  const fill = () => screen.findByRole('button', { name: 'Fill in from Dia' });
  const seen = { address: 'https://shop.test/cart', pageTitle: 'Cart', system: 'macOS 26.2' };

  it('shows what was noted, and saves it as the person leaves it', async () => {
    const api = makeApi(draft(seen));
    const { container } = render(<Harness api={api} />);
    expect(await address()).toHaveValue('https://shop.test/cart');
    expect(screen.getByText('Cart · macOS 26.2')).toBeInTheDocument();
    await expectAccessible(container);
    await userEvent.type(await address(), '?step=2');
    await userEvent.click(
      screen.getByRole('button', { name: 'Do not keep the title and the system' }),
    );
    expect(screen.queryByText(/macOS/)).toBeNull();
    await userEvent.type(await titleField(), 'Wrong{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(last(api)).toMatchObject({
      address: 'https://shop.test/cart?step=2',
      pageTitle: '',
      system: '',
    });
  });

  it('is no reason to keep an untouched draft, but an address the person wrote is', async () => {
    const noted = makeApi(draft(seen));
    const view = render(<Harness api={noted} />);
    await userEvent.type(await titleField(), '{Escape}');
    await waitFor(() => expect(noted.discard).toHaveBeenCalled());
    view.unmount();

    const typed = makeApi(draft());
    render(<Harness api={typed} />);
    await userEvent.type(await address(), 'shop.test/a{Escape}');
    await waitFor(() => expect(typed.close).toHaveBeenCalled());
    expect(typed.discard).not.toHaveBeenCalled();
    expect(last(typed)).toMatchObject({ address: 'shop.test/a', draft: true });
  });

  it('asks the browser only after a click, and fills in the address', async () => {
    const api = makeApi(draft({ system: 'macOS 26.2' }));
    render(<Harness api={api} offer={ask} />);
    await fill();
    expect(api.browserPage).not.toHaveBeenCalled();
    await userEvent.click(await fill());
    expect(api.browserPage).toHaveBeenCalledWith('dia');
    expect(await address()).toHaveValue('https://shop.test/cart');
    expect(screen.getByText('Cart · macOS 26.2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Fill in/ })).toBeNull();
  });

  it('keeps an address the person wrote while macOS was asking', async () => {
    const api = makeApi(draft());
    let answer: (page: BrowserPage) => void = () => {};
    api.browserPage.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<Harness api={api} offer={ask} />);
    await userEvent.click(await fill());
    expect(await fill()).toBeDisabled();
    await userEvent.type(await address(), 'mine');
    await act(async () => answer({ access: 'allowed', address: 'https://a.test/', title: '' }));
    expect(await address()).toHaveValue('mine');
  });

  it('leads to System Settings when the answer was no, and can still be saved', async () => {
    const api = makeApi(draft());
    api.browserPage.mockResolvedValue({ access: 'denied', address: '', title: '' });
    render(<Harness api={api} offer={ask} />);
    await userEvent.click(await fill());
    await userEvent.click(await screen.findByRole('button', { name: 'Open System Settings' }));
    expect(api.openAutomation).toHaveBeenCalled();
    expect(await address()).toHaveAttribute('placeholder', 'Dia is not allowed; paste the address');
    await userEvent.type(await titleField(), 'Wrong{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
  });

  it('gives up quietly when the browser does not answer', async () => {
    const api = makeApi(draft());
    api.browserPage.mockRejectedValue(new Error('no'));
    render(<Harness api={api} offer={ask} />);
    await userEvent.click(await fill());
    await waitFor(() => expect(screen.queryByRole('button', { name: /Fill in/ })).toBeNull());
    expect(await address()).toHaveValue('');
  });

  it('shows what was written and replies at once, without saving or closing the card', async () => {
    const asked = aMessage({ text: 'Which card?\n<b>Visa</b> https://shop.test' });
    const api = makeApi(aFinding({ talk: [asked], waiting: true }));
    const { container } = render(<Harness api={api} />);
    const title = await titleField();
    expect(screen.getByRole('listitem')).toHaveTextContent('Dina asks');
    // Only ever text, whatever it says.
    expect(container.querySelector('li b, li a')).toBeNull();
    await userEvent.clear(title);
    await userEvent.type(title, 'Not saved yet');
    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const field = screen.getByRole('textbox', { name: 'Your reply' });
    expect(field).toHaveFocus();
    // Its keys are its own: Esc closes the field and not the card.
    await userEvent.type(field, 'x{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Your reply' })).toBeNull();
    expect(api.close).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your reply' }),
      'Mastercard{Shift>}{Enter}{/Shift}only{Enter}',
    );
    await waitFor(() => expect(api.reply).toHaveBeenCalledWith('f1', 'Mastercard\nonly'));
    expect(await screen.findByText('You replied')).toBeInTheDocument();
    expect(title).toHaveValue('Not saved yet');
    expect(api.save).not.toHaveBeenCalled();
    expect(api.close).not.toHaveBeenCalled();
  });
});

describe('several pictures', () => {
  const box = { kind: 'box' as const, x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 };
  const cover = { ...box, kind: 'cover' as const };
  const step = (at: number, patch = {}) =>
    aPicture({ id: `p${at}`, original: `o${at}`, version: `v${at}`, ...patch });
  const steps = (count: number) => Array.from({ length: count }, (_, at) => step(at + 1));
  const thumb = (at: number, count: number) =>
    screen.findByRole('button', { name: `Picture ${at} of ${count}` });
  const ids = (api: ReturnType<typeof makeApi>) => last(api)?.pictures.map((one) => one.id);
  const save = async (api: ReturnType<typeof makeApi>) => {
    await userEvent.type(await titleField(), 'Paying fails{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
  };

  it('has no strip with one picture, only a way to add and to remove', async () => {
    render(<Harness api={makeApi(draft())} />);
    expect(await screen.findByRole('button', { name: 'Add picture' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove picture' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Pictures of this finding' })).toBeNull();
  });

  it('adds one from the screen, shows it, and goes on in the sentence', async () => {
    const api = makeApi(draft());
    api.takePicture.mockResolvedValue(draft({ pictures: [step(1), step(2)] }));
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), 'Half');
    await userEvent.click(screen.getByRole('button', { name: 'Add picture' }));
    expect(await thumb(2, 2)).toHaveAttribute('aria-current', 'true');
    expect(api.takePicture).toHaveBeenCalledWith('f1', []);
    await waitFor(() => expect(screen.getByDisplayValue('Half')).toHaveFocus());
    await save(api);
    expect(ids(api)).toEqual(['p1', 'p2']);
  });

  it('never writes a draft without a picture that is on its way', async () => {
    const api = makeApi(draft());
    let arrive: (finding: Finding) => void = () => {};
    api.takePicture.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), 'Typing');
    await userEvent.click(screen.getByRole('button', { name: 'Add picture' }));
    // Neither by itself, nor with Enter or Esc.
    await userEvent.type(await titleField(), '{Enter}{Escape}');
    await new Promise((resolve) => setTimeout(resolve, KEEP_AFTER_MS + 100));
    expect(api.save).not.toHaveBeenCalled();
    expect(api.close).not.toHaveBeenCalled();
    await act(async () => arrive(draft({ pictures: [step(1), step(2)] })));
    await waitFor(() => expect(ids(api)).toEqual(['p1', 'p2']), { timeout: KEEP_AFTER_MS * 3 });
  });

  it('says why one was not taken, and nothing when the person let it go', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const add = await screen.findByRole('button', { name: 'Add picture' });
    api.takePicture.mockRejectedValueOnce('cancelled');
    await userEvent.click(add);
    await waitFor(() => expect(add).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    api.takePicture.mockRejectedValueOnce('permission_denied');
    await userEvent.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent('macOS must allow Pewit');
  });

  it('takes dropped and pasted files until there are six, and says what did not fit', async () => {
    const api = makeApi(draft({ pictures: steps(4) }));
    let stored = 4;
    api.addPicture.mockImplementation(() => Promise.resolve(draft({ pictures: steps(++stored) })));
    render(<Harness api={api} />);
    await thumb(4, 4);
    const png = (name: string) => new File(['x'], name, { type: 'image/png' });
    fireEvent.drop(screen.getByRole('main'), {
      dataTransfer: { types: ['Files'], files: [png('a')] },
    });
    await thumb(5, 5);
    fireEvent.paste(document, { clipboardData: { files: [png('b'), png('c')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('up to 6 pictures');
    expect(api.addPicture).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Picture 6 of 6, full')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add picture' })).toBeNull();
  });

  it('lets words from Excel or Word be words in a field, but takes a picture copied in Finder', async () => {
    const api = makeApi(draft());
    render(<Harness api={api} />);
    const files = [new File(['x'], 'a.png', { type: 'image/png' })];
    const paste = async (html: string) =>
      fireEvent.paste(await titleField(), {
        clipboardData: { files, getData: (type: string) => (type === 'text/html' ? html : 'a') },
      });
    await paste('<table><tr><td>a</td></tr></table>');
    expect(api.addPicture).not.toHaveBeenCalled();
    await paste('');
    await waitFor(() => expect(api.addPicture).toHaveBeenCalledTimes(1));
  });

  it('keeps marks and their way back with each picture', async () => {
    const api = makeApi(draft({ pictures: [step(1), step(2)] }));
    render(<Harness api={api} />);
    drag(await canvas(), [40, 40], [200, 100]);
    await screen.findByRole('button', { name: 'Box 1' });
    await userEvent.click(await thumb(2, 2));
    expect(screen.queryByRole('button', { name: 'Box 1' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /^Cover/ }));
    drag(await canvas(), [0, 0], [400, 200]);
    await save(api);
    expect(last(api)?.pictures.map((one) => one.marks.map((mark) => mark.kind))).toEqual([
      ['box'],
      ['cover'],
    ]);
    // Only the one on show is read in full.
    const full = api.picture.mock.calls.filter(([, size]) => size === 'plain');
    expect(full.map(([id]) => id)).toEqual(['p1', 'p2']);
  });

  it('goes through, moves and removes them with the keyboard', async () => {
    const api = makeApi(draft({ pictures: steps(3) }));
    render(<Harness api={api} />);
    (await thumb(1, 3)).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(await thumb(2, 3)).toHaveFocus();
    expect(await thumb(2, 3)).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(await thumb(3, 3)).toHaveFocus();
    expect(screen.getByText('The picture is now 3 of 3')).toBeInTheDocument();
    await userEvent.keyboard('{Backspace}');
    expect(screen.getByText('Picture 3 removed.')).toBeInTheDocument();
    const undo = screen.getAllByRole('button', { name: 'Undo' }).at(-1);
    expect(undo).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await thumb(3, 3);
    await save(api);
    expect(ids(api)).toEqual(['p1', 'p3', 'p2']);
  });

  it('moves one with a drag, or with the buttons', async () => {
    const api = makeApi(draft({ pictures: steps(3) }));
    render(<Harness api={api} />);
    const item = async (at: number) => (await thumb(at, 3)).closest('li') as HTMLElement;
    const dataTransfer = { setData: vi.fn(), effectAllowed: '', types: ['text/plain'], files: [] };
    fireEvent.dragStart(await item(3), { dataTransfer });
    fireEvent.dragOver(await item(1), { dataTransfer });
    fireEvent.drop(await item(1), { dataTransfer });
    expect(screen.getByRole('button', { name: 'Move left' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Move right' }));
    await save(api);
    expect(ids(api)).toEqual(['p3', 'p2', 'p1']);
  });

  it('a draft keeps what can still be brought back; saving lets it go', async () => {
    const api = makeApi(draft({ pictures: steps(2) }));
    render(<Harness api={api} />);
    await thumb(1, 2);
    await userEvent.click(screen.getByRole('button', { name: 'Remove picture' }));
    await userEvent.type(await titleField(), 'x');
    await waitFor(() => expect(last(api)).toMatchObject({ draft: true, title: 'x' }), {
      timeout: KEEP_AFTER_MS * 3,
    });
    expect(ids(api)).toEqual(['p1', 'p2']);
    await save(api);
    expect(ids(api)).toEqual(['p2']);
    expect(api.uncovered).toHaveBeenCalled();
  });

  it('makes room with one that was removed, which cannot be brought back then', async () => {
    const api = makeApi(aFinding({ pictures: steps(6) }));
    api.takePicture.mockResolvedValue(aFinding({ pictures: [...steps(6).slice(1), step(7)] }));
    render(<Harness api={api} />);
    await thumb(1, 6);
    await userEvent.click(screen.getByRole('button', { name: 'Remove picture' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add picture' }));
    await thumb(6, 6);
    expect(api.takePicture).toHaveBeenCalledWith('f1', ['p1']);
    expect(screen.queryByText(/removed\./)).toBeNull();
  });

  it('Esc keeps a draft that got a picture here, and one with several', async () => {
    const api = makeApi(draft({ pictures: [] }));
    api.takePicture.mockResolvedValue(draft({ pictures: [step(1)] }));
    const view = render(<Harness api={api} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add picture' }));
    await canvas();
    await userEvent.type(await titleField(), '{Escape}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.discard).not.toHaveBeenCalled();
    view.unmount();

    const two = makeApi(draft({ pictures: steps(2) }));
    render(<Harness api={two} />);
    await userEvent.type(await titleField(), '{Escape}');
    await waitFor(() => expect(two.close).toHaveBeenCalled());
    expect(two.discard).not.toHaveBeenCalled();
  });

  it.each([
    [
      { uncovered: [2], removed: false, recording: false },
      'Saved. The link still shows picture 2 without this cover.',
    ],
    [
      { uncovered: [1, 3], removed: true, recording: false },
      'Saved. The link still shows pictures 1 and 3 without these covers. It also shows a picture you removed.',
    ],
    [
      { uncovered: [], removed: true, recording: false },
      'Saved. The link still shows a picture you removed.',
    ],
  ])('says which picture a link still shows: %j', async (still, sentence) => {
    const api = makeApi(aFinding({ pictures: [step(1), step(2, { marks: [cover] }), step(3)] }));
    api.uncovered.mockResolvedValue(still);
    render(<Harness api={api} />);
    await userEvent.type(await titleField(), '!{Enter}');
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(api.close).not.toHaveBeenCalled();
  });

  it('is accessible in both languages', async () => {
    const { container } = render(<Harness api={makeApi(draft({ pictures: steps(6) }))} />);
    await thumb(1, 6);
    await userEvent.click(screen.getByRole('button', { name: 'Remove picture' }));
    await expectAccessible(container);
    await act(() => i18n.changeLanguage('id'));
    expect(screen.getByText('Gambar 1 dihapus.')).toBeInTheDocument();
    await expectAccessible(container);
  });
});
