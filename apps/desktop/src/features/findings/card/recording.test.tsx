import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Finding, FindingCardApi, FindingInput, Recording } from '@/lib/ipc/findings';
import { expectAccessible } from '@/test/a11y';
import { aFinding, aPicture } from '@/test/findings';
import { FindingCardView } from './FindingCardView';
import { KEEP_AFTER_MS, useFindingCard } from './useFindingCard';

const aRecording = (patch: Partial<Recording> = {}): Recording => ({
  ...{ version: 'one.mp4', ms: 12_000, bytes: 3 * 1024 * 1024 },
  ...patch,
});
const RECORDED = aPicture({ original: 'first.jpg', recording: aRecording() });
const cover = { kind: 'cover' as const, x1: 0.1, y1: 0.1, x2: 0.4, y2: 0.4 };

const drafted = (patch: Partial<Finding> = {}) =>
  aFinding({ state: 'draft', title: '', pictures: [RECORDED], ...patch });

/** An api that keeps what it is told, as Rust does. */
function makeApi(start: Finding) {
  let finding = start;
  const put = (next: Finding) => {
    finding = next;
    return Promise.resolve(next);
  };
  const api = {
    get: () => Promise.resolve(finding),
    save: vi.fn((_id: string, input: FindingInput) => {
      if (!input.draft && !input.title.trim()) {
        return Promise.reject({ code: 'invalid', field: 'title', reason: 'empty' });
      }
      const pictures = input.pictures.map((one) => {
        const known = finding.pictures.find(({ id }) => id === one.id);
        // Rust refuses a picture that is another one now.
        if (known?.original !== one.original) throw new Error('changed meanwhile');
        return { ...known, marks: one.marks };
      });
      return put({
        ...finding,
        title: input.title,
        pictures,
        state: input.draft ? 'draft' : 'open',
      });
    }),
    discard: vi.fn(() => Promise.resolve()),
    picture: () => Promise.resolve('data:image/png;base64,AA'),
    takeRecording: vi.fn<FindingCardApi['takeRecording']>(() =>
      put({
        ...finding,
        pictures: [
          { ...RECORDED, original: 'second.jpg', recording: aRecording({ version: 'two.mp4' }) },
        ],
      }),
    ),
    recording: vi.fn<FindingCardApi['recording']>(() => Promise.resolve(new Blob(['movie']))),
    cutRecording: vi.fn<FindingCardApi['cutRecording']>((_id, _version, cut) =>
      put({
        ...finding,
        pictures: finding.pictures.map((one) =>
          one.recording
            ? {
                ...one,
                original: 'cut.jpg',
                recording: aRecording({ version: 'cut.mp4', ms: cut.toMs - cut.fromMs }),
              }
            : one,
        ),
      }),
    ),
    removeRecording: vi.fn<FindingCardApi['removeRecording']>(() =>
      put({ ...finding, pictures: finding.pictures.map((one) => ({ ...one, recording: null })) }),
    ),
    projects: () => Promise.resolve([]),
    spaces: () => Promise.resolve([]),
    testing: () => Promise.resolve(null),
    uncovered: vi.fn<FindingCardApi['uncovered']>(() =>
      Promise.resolve({ uncovered: [], removed: false, recording: false }),
    ),
    makeRoom: () => Promise.resolve(),
    zoom: vi.fn<FindingCardApi['zoom']>(() => Promise.resolve({ at: 0, back: true })),
    close: vi.fn(() => Promise.resolve()),
  };
  return api as Partial<FindingCardApi> as FindingCardApi & typeof api;
}

function Card({ api }: { api: FindingCardApi }) {
  const card = useFindingCard(api, 'f1', (title) => ({ title, detail: '' }));
  return <FindingCardView card={card} problem={null} offer={null} api={api} />;
}
const show = async (api: FindingCardApi) => {
  const shown = render(<Card api={api} />);
  await screen.findByRole('textbox', { name: 'What did you find?' });
  return shown;
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const slider = (name: string) => screen.getByRole('slider', { name });
const title = () => screen.getByRole('textbox', { name: 'What did you find?' });

/** jsdom has no player: this one says what it was told. */
function fakePlayer() {
  const paused = new WeakMap<object, boolean>();
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: object) {
    return paused.get(this) ?? true;
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    paused.set(this, false);
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    paused.set(this, true);
    this.dispatchEvent(new Event('pause'));
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  fakePlayer();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  URL.createObjectURL = vi.fn(() => 'blob:movie');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

describe('a recording on the card', () => {
  it('is looked at first when it was just made, with what cannot be covered', async () => {
    const api = makeApi(drafted());
    const { container, unmount } = await show(api);
    expect(await screen.findByRole('button', { name: 'Play the recording' })).toBeVisible();
    expect(screen.getByText(/^Nothing in a recording can be covered/)).toBeVisible();
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(api.recording).toHaveBeenCalledExactlyOnceWith('f1', 'one.mp4');
    await expectAccessible(container);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:movie');
  });

  it('plays with a click or Space, and stops where it is cut', async () => {
    const { container } = await show(makeApi(drafted()));
    await screen.findByRole('button', { name: 'Play the recording' });
    const video = container.querySelector('video');
    if (!video) throw new Error('no player');
    await userEvent.click(button('Play the recording'));
    await userEvent.click(await screen.findByRole('button', { name: 'Pause the recording' }));
    fireEvent.keyDown(slider('Where it ends'), { key: 'ArrowLeft' });
    expect(video.currentTime).toBe(11.5);
    fireEvent.keyDown(screen.getByRole('main'), { key: ' ' });
    await screen.findByRole('button', { name: 'Pause the recording' });
    // From the start again, not from the picture of its end.
    expect(video.currentTime).toBe(0);
    video.currentTime = 11.6;
    await screen.findByRole('button', { name: 'Play the recording' });
    expect(video.currentTime).toBe(0);
  });

  it('is cut before it is saved, and the picture is the new first one', async () => {
    const api = makeApi(drafted());
    await show(api);
    for (let time = 0; time < 4; time += 1) {
      fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    }
    fireEvent.keyDown(slider('Where it ends'), { key: 'ArrowLeft' });
    expect(slider('Where it starts')).toHaveAttribute('aria-valuetext', '2 seconds');
    expect(screen.getByText('about 2.4 MB')).toBeVisible();
    await userEvent.type(title(), 'The cart is empty{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.cutRecording).toHaveBeenCalledExactlyOnceWith('f1', 'one.mp4', {
      fromMs: 2000,
      toMs: 11_500,
    });
    expect(api.save.mock.lastCall?.[1]).toMatchObject({
      draft: false,
      pictures: [{ original: 'cut.jpg' }],
    });
  });

  it('is not cut while there is nothing to save yet, nor when the ends are back', async () => {
    const api = makeApi(drafted());
    await show(api);
    const start = slider('Where it starts');
    fireEvent.keyDown(start, { key: 'ArrowRight' });
    await userEvent.type(title(), '{Enter}');
    await screen.findByRole('alert');
    expect(api.cutRecording).not.toHaveBeenCalled();
    fireEvent.keyDown(start, { key: 'ArrowLeft' });
    await userEvent.type(title(), 'Now{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.cutRecording).not.toHaveBeenCalled();
  });

  it('is cut when the person goes on to draw on its first picture', async () => {
    const api = makeApi(drafted());
    await show(api);
    fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    await userEvent.click(button('Mark first picture'));
    expect(await screen.findByRole('toolbar')).toBeVisible();
    expect(api.cutRecording).toHaveBeenCalledOnce();
    expect(screen.getByText(/^Recording 0:12, 3.0 MB, no sound$/)).toBeVisible();
    // The draft is kept with the picture there is now.
    await waitFor(() => expect(api.save.mock.lastCall?.[1].pictures[0]?.original).toBe('cut.jpg'), {
      timeout: KEEP_AFTER_MS * 3,
    });
  });

  it('says why it could not be cut, and stays', async () => {
    const api = makeApi(drafted());
    api.cutRecording.mockRejectedValue({ code: 'storage' });
    await show(api);
    fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    await userEvent.type(title(), 'Now{Enter}');
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(api.close).not.toHaveBeenCalled();
    expect(button('Save')).toBeEnabled();
  });

  it('is kept as a draft when the card is closed', async () => {
    const api = makeApi(drafted());
    await show(api);
    fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.discard).not.toHaveBeenCalled();
    expect(api.cutRecording).not.toHaveBeenCalled();
  });

  it('shows the picture first when the finding was saved, and says what a cover does not do', async () => {
    const api = makeApi(
      drafted({ state: 'open', title: 'Empty', pictures: [{ ...RECORDED, marks: [cover] }] }),
    );
    await show(api);
    expect(screen.getByRole('toolbar')).toBeVisible();
    expect(screen.getByText(/^The cover hides this picture only/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    expect(api.recording).not.toHaveBeenCalled();
    await userEvent.click(button('Play the recording'));
    expect(await screen.findByRole('slider', { name: 'Where it ends' })).toBeVisible();
  });

  it('is removed only after a second yes, and its picture stays', async () => {
    const api = makeApi(drafted({ state: 'open', title: 'Empty' }));
    const { container } = await show(api);
    await userEvent.click(button('Remove recording'));
    expect(button('Cancel')).toHaveFocus();
    await expectAccessible(container);
    await userEvent.click(button('Cancel'));
    expect(button('Remove recording')).toHaveFocus();
    expect(api.removeRecording).not.toHaveBeenCalled();
    await userEvent.click(button('Remove recording'));
    await userEvent.click(button('Remove'));
    expect(await screen.findByRole('button', { name: 'Record' })).toBeEnabled();
    expect(api.removeRecording).toHaveBeenCalledWith('f1', 'one.mp4');
    // A link may still play it.
    api.uncovered.mockResolvedValue({ uncovered: [], removed: false, recording: true });
    await userEvent.type(title(), '{Enter}');
    expect(await screen.findByText('The link still plays the old recording.')).toBeVisible();
  });

  it('is told about when the card is closed while a link still plays the old one', async () => {
    const api = makeApi(drafted({ state: 'open', title: 'Empty' }));
    api.uncovered.mockResolvedValue({ uncovered: [], removed: false, recording: true });
    const { unmount } = await show(api);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(api.close).toHaveBeenCalledOnce());
    expect(api.uncovered).not.toHaveBeenCalled();
    unmount();

    await show(api);
    await userEvent.click(button('Remove recording'));
    await userEvent.click(button('Remove'));
    await screen.findByRole('button', { name: 'Record' });
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByText('The link still plays the old recording.')).toBeVisible();
    expect(api.close).toHaveBeenCalledOnce();
    await userEvent.click(button('Later'));
    await waitFor(() => expect(api.close).toHaveBeenCalledTimes(2));
  });

  it('keeps the keys when the button that was used goes away', async () => {
    await show(makeApi(drafted()));
    await userEvent.click(button('Discard the recording'));
    await userEvent.click(button('Cancel'));
    expect(button('Discard the recording')).toHaveFocus();
    await userEvent.click(button('Mark first picture'));
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
    await userEvent.click(button('Play the recording'));
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('keeps what is covered on another picture while it is cut', async () => {
    const api = makeApi(
      drafted({ state: 'open', title: 'Empty', pictures: [RECORDED, aPicture({ id: 'p2' })] }),
    );
    let draw: NonNullable<Parameters<FindingCardApi['zoom']>[4]> = () => {};
    api.zoom.mockImplementation((_id, _title, _pictures, _at, drawn) => {
      if (drawn) draw = drawn;
      return new Promise(() => {});
    });
    const cut = api.cutRecording.getMockImplementation();
    api.cutRecording.mockImplementation((...asked) => {
      act(() => draw({ id: 'p2', step: { kind: 'marks', marks: [cover] } }));
      return cut?.(...asked) ?? Promise.reject(new Error('no cut'));
    });
    await show(api);
    await userEvent.click(button('Play the recording'));
    fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    await userEvent.click(button('Picture 2 of 2'));
    await userEvent.click(button('Zoom'));
    await userEvent.type(title(), '{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.save.mock.lastCall?.[1].pictures).toMatchObject([
      { original: 'cut.jpg' },
      { marks: [cover] },
    ]);
  });

  it('is not cut when the finding could not be saved', async () => {
    const api = makeApi(drafted());
    await show(api);
    await userEvent.type(title(), 'Now');
    fireEvent.keyDown(slider('Where it starts'), { key: 'ArrowRight' });
    api.save.mockRejectedValue({ code: 'not_found', entity: 'project' });
    await userEvent.type(title(), '{Enter}');
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(api.cutRecording).not.toHaveBeenCalled();
  });

  it('keeps only the covers of the one before', async () => {
    const box = { ...cover, kind: 'box' as const };
    const api = makeApi(
      drafted({ state: 'open', title: 'Empty', pictures: [{ ...RECORDED, marks: [box, cover] }] }),
    );
    await show(api);
    await userEvent.click(button('Play the recording'));
    await userEvent.click(await screen.findByRole('button', { name: 'Record again' }));
    await waitFor(() => expect(api.recording).toHaveBeenLastCalledWith('f1', 'two.mp4'));
    await userEvent.type(title(), '{Enter}');
    await waitFor(() => expect(api.close).toHaveBeenCalled());
    expect(api.save.mock.lastCall?.[1].pictures[0]?.marks).toEqual([cover]);
  });

  it('is made with Record, and shown right away', async () => {
    const api = makeApi(drafted({ pictures: [aPicture({ original: 'first.jpg' })] }));
    await show(api);
    await userEvent.click(button('Record'));
    expect(await screen.findByRole('button', { name: 'Record again' })).toBeEnabled();
    expect(api.recording).toHaveBeenLastCalledWith('f1', 'two.mp4');
    api.takeRecording.mockRejectedValueOnce('cancelled');
    await userEvent.click(button('Record again'));
    expect(screen.queryByRole('alert')).toBeNull();
    api.takeRecording.mockRejectedValueOnce('capture_failed');
    await userEvent.click(button('Record again'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be recorded/);
  });

  it('has no place beside six pictures', async () => {
    const pictures = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => aPicture({ id }));
    await show(makeApi(drafted({ pictures })));
    expect(button('Record')).toBeDisabled();
    await act(async () => {});
  });

  it('is named in the row of pictures', async () => {
    await show(makeApi(drafted({ pictures: [RECORDED, aPicture({ id: 'p2' })] })));
    expect(button('Picture 1 of 2, with a recording of 0:12')).toHaveTextContent('0:12');
    await userEvent.click(button('Picture 2 of 2'));
    expect(screen.getByRole('toolbar')).toBeVisible();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('says so when its file is gone', async () => {
    const api = makeApi(drafted());
    api.recording.mockRejectedValue({ code: 'not_found' });
    await show(api);
    expect(await screen.findByText('The recording is gone')).toBeVisible();
  });
});
