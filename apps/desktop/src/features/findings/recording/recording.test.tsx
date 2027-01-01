import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Area, ChooseAreaApi, RecordingNow, Taking } from '@/lib/ipc/record';
import { expectAccessible } from '@/test/a11y';
import { ChooseArea } from './ChooseArea';
import { RecordBar } from './RecordBar';
import { TakingHint } from './TakingHint';

const AREA: Area = { x: 100, y: 100, width: 300, height: 200 };

const WINDOWS: Area[] = [
  { x: 500, y: 300, width: 200, height: 200 },
  { x: 400, y: 200, width: 500, height: 400 },
];

function chooser(suggested: Area | null) {
  let elsewhere = () => {};
  return {
    start: () => Promise.resolve({ suggested, windows: WINDOWS, maxMs: 30_000, hint: null }),
    here: vi.fn(() => Promise.resolve()),
    choose: vi.fn<ChooseAreaApi['choose']>(() => Promise.resolve()),
    onElsewhere: (callback: () => void) => {
      elsewhere = callback;
      return Promise.resolve(() => {});
    },
    elsewhere: () => elsewhere(),
  };
}
const drag = (from: Element, start: [number, number], end: [number, number]) => {
  const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
  fireEvent.pointerDown(from, at(start));
  fireEvent.pointerMove(from, at(end));
  fireEvent.pointerUp(from, at(end));
};
const press = (key: string, more = {}) => fireEvent.keyDown(document.body, { key, ...more });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  Element.prototype.setPointerCapture = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe('choosing what is recorded', () => {
  const show = async (area: Area | null) => {
    const api = chooser(area);
    const shown = render(<ChooseArea api={api} />);
    await act(async () => {});
    return { api, ...shown };
  };

  const root = () => screen.getByRole('main');
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('records what was drawn after a short count, also inside the window in front', async () => {
    vi.useFakeTimers();
    const { api, container } = await show(AREA);
    expect(screen.getByText('Drag, or click a window')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    fireEvent.pointerDown(root(), { clientX: 150, clientY: 150, button: 0 });
    // It is seen from the first points on, with its size.
    fireEvent.pointerMove(root(), { clientX: 170, clientY: 160 });
    expect(container.querySelector('.record-size')).toHaveTextContent('20 × 10');
    fireEvent.pointerMove(root(), { clientX: 350, clientY: 250 });
    fireEvent.pointerUp(root(), { clientX: 350, clientY: 250 });
    expect(api.here).toHaveBeenCalledOnce();
    expect(screen.getByText('starts in 3 s')).toBeVisible();
    await wait(1000);
    expect(screen.getByText('starts in 2 s')).toBeVisible();
    await wait(1000);
    expect(api.choose).not.toHaveBeenCalled();
    await wait(1000);
    expect(api.choose).toHaveBeenCalledExactlyOnceWith({ x: 150, y: 150, width: 200, height: 100 });
    // Now it is only a frame.
    expect(screen.queryByRole('button')).toBeNull();
    press('Escape');
    await wait(5000);
    expect(api.choose).toHaveBeenCalledOnce();
  });

  it('chooses the window that is clicked, the one in front first', async () => {
    const { api, container } = await show(null);
    fireEvent.pointerMove(root(), { clientX: 550, clientY: 350 });
    expect(container.querySelector('[data-window]')).toHaveStyle({ left: '500px' });
    drag(root(), [550, 350], [551, 351]);
    expect(screen.getByText('200 × 200')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(api.choose).toHaveBeenCalledExactlyOnceWith(WINDOWS[0]);
  });

  it('lights no window under its own buttons', async () => {
    const { container } = await show(null);
    const lit = () => container.querySelector('[data-window]');
    fireEvent.pointerMove(root(), { clientX: 550, clientY: 350 });
    expect(lit()).not.toBeNull();
    fireEvent.pointerMove(screen.getByRole('button', { name: 'Cancel' }), {
      clientX: 550,
      clientY: 350,
    });
    expect(lit()).toBeNull();
  });

  it('waits once the area is changed', async () => {
    vi.useFakeTimers();
    const { api } = await show(null);
    drag(root(), [10, 10], [210, 110]);
    drag(screen.getByTestId('record-area'), [50, 50], [60, 80]);
    await wait(10_000);
    expect(api.choose).not.toHaveBeenCalled();
    press('Enter');
    expect(api.choose).toHaveBeenCalledWith({ x: 20, y: 40, width: 200, height: 100 });
  });

  it('chooses nothing with a click beside an area, or where nothing is, or one too small', async () => {
    const { api } = await show(null);
    drag(root(), [10, 10], [12, 11]);
    expect(api.here).not.toHaveBeenCalled();
    drag(root(), [10, 10], [40, 30]);
    expect(screen.queryByTestId('record-area')).toBeNull();
    drag(root(), [10, 10], [210, 110]);
    drag(root(), [550, 350], [550, 350]);
    expect(screen.queryByTestId('record-area')).toBeNull();
  });

  it('can be done with the keys: the window in front, moved, resized and started', async () => {
    vi.useFakeTimers();
    const { api, container } = await show(AREA);
    press('Enter');
    expect(screen.getByText('300 × 200')).toBeVisible();
    expect(screen.getByText('up to 30 s, no sound')).toBeVisible();
    await wait(10_000);
    expect(api.choose).not.toHaveBeenCalled();
    vi.useRealTimers();
    await expectAccessible(container);
    press('ArrowRight');
    press('ArrowDown', { shiftKey: true });
    press('Enter');
    expect(api.choose).toHaveBeenCalledExactlyOnceWith({ ...AREA, x: 110, height: 210 });
  });

  it('has none, and no count, after one was started on another display, and Esc cancels', async () => {
    vi.useFakeTimers();
    const { api } = await show(null);
    drag(root(), [10, 10], [210, 110]);
    act(() => api.elsewhere());
    expect(screen.getByText('Drag, or click a window')).toBeVisible();
    await wait(10_000);
    press('Enter');
    expect(api.choose).not.toHaveBeenCalled();
    press('Escape');
    expect(api.choose).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('leaves Enter on Cancel to the button', async () => {
    const { api } = await show(AREA);
    press('Enter');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Enter' });
    expect(api.choose).not.toHaveBeenCalled();
  });
});

describe('the hint about the keys', () => {
  it('says which one it is, also after a key', async () => {
    let press: (taking: Taking) => void = () => {};
    const api = {
      now: vi.fn(() => Promise.resolve<Taking | null>('picture')),
      onChanged: (callback: typeof press) => {
        press = callback;
        return Promise.resolve(() => {});
      },
    };
    const { container } = render(<TakingHint api={api} />);
    const now = () => container.querySelector('[aria-current]')?.textContent;
    await act(async () => {});
    expect(now()).toBe('1Picture');
    act(() => press('recording'));
    expect(now()).toBe('2Recording');
    expect(screen.queryByRole('button')).toBeNull();
    await expectAccessible(container);
  });

  it('is not there once the person has begun', async () => {
    const api = { now: () => Promise.resolve(null), onChanged: () => Promise.resolve(() => {}) };
    const { container } = render(<TakingHint api={api} />);
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the bar beside it', () => {
  it('counts by itself, stops at the most, and ends once it is told', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let tell: (now: RecordingNow | null) => void = () => {};
    const api = {
      now: () => Promise.resolve(null),
      end: vi.fn(() => Promise.resolve()),
      onChanged: (callback: typeof tell) => {
        tell = callback;
        return Promise.resolve(() => {});
      },
    };
    render(<RecordBar api={api} />);
    await act(async () => {});
    const stop = screen.getByRole('button', { name: 'Stop recording' });
    expect(stop).toBeDisabled();
    act(() => tell({ ms: 400, maxMs: 30_000, finishing: false }));
    expect(screen.getByText('0:00 / 0:30')).toBeVisible();
    act(() => vi.advanceTimersByTime(700));
    expect(screen.getByText('0:01 / 0:30')).toBeVisible();
    for (let time = 0; time < 3; time += 1) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('0:04 / 0:30')).toBeVisible();
    for (let time = 0; time < 40; time += 1) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('0:30 / 0:30')).toBeVisible();
    fireEvent.click(stop);
    expect(api.end).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Discard the recording' }));
    expect(api.end).toHaveBeenLastCalledWith(false);
    act(() => tell({ ms: 30_000, maxMs: 30_000, finishing: true }));
    expect(stop).toBeDisabled();
  });
});
