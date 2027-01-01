import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Mark } from '@/lib/ipc/findings';
import type { ZoomApi, ZoomShown } from '@/lib/ipc/zoom';
import { expectAccessible } from '@/test/a11y';
import { ZoomView } from './ZoomView';

const NAMES = ['When it was found', 'Now', 'Picture 3'];

const COVER: Mark = { kind: 'cover', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 };
/** Opened from a card: pictures of 5,120 by 2,880, shown as copies of 2,560, the first with a cover. */
const DRAWINGS: ZoomShown['pictures'] = [[COVER], []].map((now, at) => ({
  name: `Picture ${at + 1}`,
  drawing: { width: 5120, height: 2880, past: at === 0 ? [[]] : [], now, next: [] },
}));

function setup(
  patch: Partial<ZoomApi> = {},
  pictures: ZoomShown['pictures'] = NAMES.map((name) => ({ name, drawing: null })),
) {
  const picture = vi.fn((at: number) => Promise.resolve(`data:image/png;base64,P${at}`));
  const api = {
    shown: vi.fn(() => Promise.resolve({ title: 'The total is wrong', pictures, at: 0 })),
    picture,
    draw: vi.fn<ZoomApi['draw']>(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    ...patch,
  } satisfies ZoomApi;
  const { draw } = api;
  return {
    api,
    picture,
    steps: () => vi.mocked(draw).mock.calls,
    ...render(<ZoomView api={api} />),
  };
}

/** The picture of this name, loaded: a test page does not do that by itself. */
async function loaded(name: string) {
  const image = await screen.findByRole('img', { name });
  await waitFor(() => expect(image).toHaveAttribute('src'));
  Object.defineProperties(image, {
    naturalWidth: { value: 2560, configurable: true },
    naturalHeight: { value: 1440, configurable: true },
  });
  fireEvent.load(image);
  return image;
}
const status = () => screen.getByRole('status');

beforeEach(async () => {
  // The events of a test have no real pointer to hold on to.
  Element.prototype.setPointerCapture = vi.fn();
  await i18n.changeLanguage('en');
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
});

describe('the viewer', () => {
  it('says which picture it is and how large, and follows the keys', async () => {
    const { container } = setup();
    await loaded('When it was found');
    expect(status()).toHaveTextContent('When it was found, 50%');
    expect(screen.getByRole('main', { name: 'Pictures of “The total is wrong”' })).toHaveFocus();
    await userEvent.keyboard('{Meta>}={/Meta}');
    expect(status()).toHaveTextContent('75%');
    await userEvent.keyboard('0');
    expect(status()).toHaveTextContent('50%');
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(status()).toHaveTextContent('100%');
    await userEvent.click(screen.getByRole('button', { name: 'Show all of it' }));
    expect(status()).toHaveTextContent('50%');
    await expectAccessible(container);
  });

  it('goes through the pictures and around, and closes at the one on show', async () => {
    const { api, picture } = setup();
    await loaded('When it was found');
    await userEvent.keyboard('+{ArrowRight}');
    // Another picture starts with all of it.
    await loaded('Now');
    expect(status()).toHaveTextContent('Now, 50%');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    await loaded('Picture 3');
    expect(picture.mock.calls.map(([at]) => at)).toEqual([0, 1, 0, 2]);
    await userEvent.keyboard('{Escape}');
    expect(api.close).toHaveBeenCalledWith(2, true);
  });

  it('closes with Space, but not when that is for a button', async () => {
    const { api } = setup();
    await loaded('When it was found');
    act(() => screen.getByRole('button', { name: 'Zoom in' }).focus());
    await userEvent.keyboard(' ');
    expect(status()).toHaveTextContent('75%');
    expect(api.close).not.toHaveBeenCalled();
    act(() => screen.getByRole('main').focus());
    await userEvent.keyboard(' ');
    expect(api.close).toHaveBeenCalledWith(0, true);
  });

  it('does not stay on top when the person goes on somewhere else, and takes no keyboard back', async () => {
    const { api } = setup();
    await loaded('When it was found');
    fireEvent.blur(window);
    expect(api.close).toHaveBeenCalledWith(0, false);
  });

  it('says so when a picture cannot be opened, and the others still can', async () => {
    const picture = vi.fn((at: number) =>
      at === 0 ? Promise.reject({ code: 'not_found' }) : Promise.resolve('data:image/png;base64,A'),
    );
    setup({ picture });
    expect(await screen.findByText('The picture is gone')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    await loaded('Now');
    expect(screen.queryByText('The picture is gone')).toBeNull();
  });

  it('closes when there is nothing to show, and has no way to another picture with one', async () => {
    const { api, unmount } = setup({ shown: vi.fn(() => Promise.reject({ code: 'not_found' })) });
    await waitFor(() => expect(api.close).toHaveBeenCalledWith(0, true));
    unmount();
    setup({}, [{ name: 'Picture', drawing: null }]);
    await loaded('Picture');
    expect(screen.queryByRole('button', { name: 'Next picture' })).toBeNull();
    await userEvent.keyboard('{ArrowRight}');
    expect(status()).toHaveTextContent('Picture, 50%');
  });
});

describe('drawing in the viewer', () => {
  const tool = (name: RegExp | string) => screen.getByRole('button', { name });
  const canvas = () => document.querySelector('.mark-canvas') as SVGElement;
  const marks = () => document.querySelectorAll('.mark');
  /** The room is 1280 by 720, and all of the picture fits in it. */
  const drag = (from: [number, number], to: [number, number], on: Element = canvas()) => {
    const at = ([clientX, clientY]: [number, number]) => ({
      clientX,
      clientY,
      button: 0,
      pointerId: 1,
    });
    fireEvent.pointerDown(on, at(from));
    fireEvent.pointerMove(on, at(to));
    fireEvent.pointerUp(on, at(to));
  };

  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1280, 720),
    );
  });

  it('is only for pictures from a card', async () => {
    setup();
    await loaded('When it was found');
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(canvas()).toBeNull();
  });

  it('puts a mark where the pointer is, also when zoomed, and tells the card at once', async () => {
    const { api, container, steps } = setup({}, DRAWINGS);
    await loaded('Picture 1');
    expect(marks()).toHaveLength(1);
    // No tool yet: it only looks, and cannot be drawn on by accident.
    expect(tool('Move the picture')).toHaveAttribute('aria-pressed', 'true');
    drag([128, 72], [640, 360]);
    expect(api.draw).not.toHaveBeenCalled();

    fireEvent.click(tool(/^Box/), { detail: 1 });
    drag([128, 72], [640, 360]);
    await waitFor(() => expect(api.draw).toHaveBeenCalledTimes(1));
    const box = { kind: 'box', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 };
    expect(api.draw).toHaveBeenLastCalledWith(0, { kind: 'marks', marks: [COVER, box] });

    // At 100% the room shows the middle half of the copy.
    await userEvent.keyboard('++');
    expect(status()).toHaveTextContent('100%');
    drag([0, 0], [640, 360]);
    await waitFor(() => expect(api.draw).toHaveBeenCalledTimes(2));
    const [, step] = steps().at(-1) ?? [];
    expect(step?.kind === 'marks' && step.marks[2]).toEqual({
      ...{ kind: 'box', x1: 0.25, y1: 0.25, x2: 0.5, y2: 0.5 },
    });
    await expectAccessible(container);
  });

  it('goes back past what was done on the card, and keeps each picture to itself', async () => {
    const { steps } = setup({}, DRAWINGS);
    await loaded('Picture 1');
    await userEvent.keyboard('{Meta>}z{/Meta}');
    expect(marks()).toHaveLength(0);
    await userEvent.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}');
    expect(marks()).toHaveLength(1);
    await waitFor(() =>
      expect(steps()).toEqual([
        [0, { kind: 'undo' }],
        [0, { kind: 'redo' }],
      ]),
    );
    await userEvent.keyboard('{ArrowRight}');
    await loaded('Picture 2');
    expect(marks()).toHaveLength(0);
    expect(tool('Undo')).toBeDisabled();
    await userEvent.keyboard('{ArrowLeft}');
    await loaded('Picture 1');
    expect(marks()).toHaveLength(1);
  });

  it('moves the picture while Space is down, and only closes with it when there is no tool', async () => {
    const { api } = setup({}, DRAWINGS);
    await loaded('Picture 1');
    fireEvent.click(tool(/^Arrow/), { detail: 1 });
    const idle = () => document.querySelector('.mark-drawing')?.hasAttribute('data-idle');
    expect(idle()).toBe(false);
    fireEvent.keyDown(window, { key: ' ' });
    expect(idle()).toBe(true);
    fireEvent.keyUp(window, { key: ' ' });
    expect(idle()).toBe(false);
    expect(api.close).not.toHaveBeenCalled();
    fireEvent.click(tool('Move the picture'), { detail: 1 });
    fireEvent.keyDown(window, { key: ' ' });
    expect(api.close).toHaveBeenCalledWith(0, true);
  });

  it('keeps a text whose letters are keys here, and gives it to the card before it closes', async () => {
    const told: string[] = [];
    const { api } = setup(
      {
        draw: vi.fn(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          told.push('draw');
        }),
        close: vi.fn(() => Promise.resolve(void told.push('close'))),
      },
      DRAWINGS,
    );
    await loaded('Picture 1');
    fireEvent.click(tool('Text'), { detail: 1 });
    drag([640, 360], [640, 360]);
    const field = screen.getByRole('textbox', { name: 'Text on the picture' });
    await userEvent.type(field, '10 + 0 - 5');
    expect(status()).toHaveTextContent('50%');
    // The person goes to another app: the field is left first, then the window.
    fireEvent.blur(field);
    fireEvent.blur(window);
    await waitFor(() => expect(told).toEqual(['draw', 'close']));
    expect(api.draw).toHaveBeenCalledWith(0, {
      kind: 'marks',
      marks: [COVER, expect.objectContaining({ kind: 'text', text: '10 + 0 - 5' })],
    });
  });

  it('says so when a mark did not reach the card', async () => {
    setup({ draw: vi.fn(() => Promise.reject({ code: 'not_found' })) }, DRAWINGS);
    await loaded('Picture 1');
    await userEvent.keyboard('{Meta>}z{/Meta}');
    expect(await screen.findByRole('alert')).toHaveTextContent('did not reach the card');
  });
});
