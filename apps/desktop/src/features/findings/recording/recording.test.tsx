import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Area, ChooseAreaApi, RecordingNow, Taking } from '@/lib/ipc/record';
import { expectAccessible } from '@/test/a11y';
import { ChooseArea } from './ChooseArea';
import { RecordBar } from './RecordBar';
import { TakingHint } from './TakingHint';

const AREA: Area = { x: 100, y: 100, width: 300, height: 200 };

function chooser(area: Area | null) {
  let elsewhere = () => {};
  return {
    start: () => Promise.resolve({ area, maxMs: 30_000, hint: null }),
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

  it('starts with an area, which the keys move, resize and start', async () => {
    const { api, container } = await show(AREA);
    expect(screen.getByText('300 × 200')).toBeVisible();
    expect(screen.getByText('up to 30 s, no sound')).toBeVisible();
    await expectAccessible(container);
    press('ArrowRight');
    press('ArrowDown', { shiftKey: true });
    press('Enter');
    expect(api.choose).toHaveBeenCalledExactlyOnceWith({ ...AREA, x: 110, height: 210 });
    // Now it is only a frame.
    expect(screen.queryByRole('button')).toBeNull();
    press('Escape');
    press('Enter');
    expect(api.choose).toHaveBeenCalledOnce();
  });

  it('draws another one, moves it, and ignores a slip of the hand', async () => {
    const { api } = await show(AREA);
    drag(screen.getByRole('main'), [400, 400], [600, 500]);
    expect(api.here).toHaveBeenCalledOnce();
    drag(screen.getByRole('main'), [10, 10], [14, 12]);
    expect(screen.getByText('200 × 100')).toBeVisible();
    drag(screen.getByTestId('record-area'), [450, 450], [440, 430]);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(api.choose).toHaveBeenCalledWith({ x: 390, y: 380, width: 200, height: 100 });
  });

  it('stays on its display after a click on another one', async () => {
    const { api } = await show(null);
    drag(screen.getByRole('main'), [10, 10], [12, 11]);
    expect(api.here).not.toHaveBeenCalled();
    drag(screen.getByRole('main'), [10, 10], [300, 200]);
    expect(api.here).toHaveBeenCalledOnce();
  });

  it('has none after one was started on another display, and Esc cancels', async () => {
    const { api } = await show(AREA);
    act(() => api.elsewhere());
    expect(screen.getByText('Drag to choose what to record')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    press('Enter');
    expect(api.choose).not.toHaveBeenCalled();
    press('Escape');
    expect(api.choose).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('leaves Enter on Cancel to the button', async () => {
    const { api } = await show(AREA);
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
