import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Timer } from '@/lib/ipc/timer';
import { expectAccessible } from '@/test/a11y';
import { TimerTab } from './TimerTab';

const ended = (over: Partial<Timer> = {}): Timer => ({
  kind: 'pomodoro',
  phase: 'focus',
  durationMs: 1_500_000,
  bankedMs: 1_500_000,
  runningSince: null,
  ended: true,
  round: 1,
  todo: { id: 't1', title: 'write report' },
  ...over,
});

function setup(timer: Timer | null) {
  const act = vi.fn();
  const onDone = vi.fn();
  const view = render(<TimerTab state={{ timer, act }} focusable onDone={onDone} />);
  return { act, onDone, view };
}

describe('TimerTab', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('starts a preset, or the minutes typed, and refuses a length out of range', async () => {
    const user = userEvent.setup();
    const { act } = setup(null);
    await user.click(screen.getByRole('button', { name: '15 min' }));
    expect(act).toHaveBeenLastCalledWith({
      do: 'start',
      kind: 'countdown',
      minutes: 15,
      todo: null,
    });
    const custom = screen.getByRole('textbox', { name: 'Minutes' });
    await user.type(custom, '9999');
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    await user.clear(custom);
    await user.type(custom, '7{Enter}');
    expect(act).toHaveBeenLastCalledWith({
      do: 'start',
      kind: 'countdown',
      minutes: 7,
      todo: null,
    });
  });

  it('after a focus offers the break, and ticking off the todo closes the timer', async () => {
    const user = userEvent.setup();
    const { act, onDone } = setup(ended());
    expect(screen.getByRole('status')).toHaveTextContent('Focus 1 · Time is up');
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start break' }));
    expect(act).toHaveBeenLastCalledWith({ do: 'next' });
    await user.click(screen.getByRole('button', { name: 'Mark todo done' }));
    expect(onDone).toHaveBeenCalledWith('t1');
    expect(act).toHaveBeenLastCalledWith({ do: 'stop' });
  });

  it('has no accessibility problems, empty and running', async () => {
    await expectAccessible(setup(null).view.container);
    await expectAccessible(setup(ended({ ended: false })).view.container);
  });
});
