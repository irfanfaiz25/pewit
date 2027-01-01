import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimerState } from '@/features/timer/useTimer';
import i18n from '@/lib/i18n';
import type { IslandKind, IslandMessage } from '@/lib/ipc/island';
import type { Timer } from '@/lib/ipc/timer';
import { expectAccessible } from '@/test/a11y';
import type { PrayerApi } from '@/lib/ipc/prayer';
import { ASHAR, aPrayerState } from '@/test/prayer';
import { IslandView } from './IslandView';

const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

const message = (patch: Partial<IslandMessage>): IslandMessage => ({
  id: 1,
  kind: 'agent_started',
  title: 'Claude started',
  detail: 'Unnamed Apps',
  findingId: null,
  prayer: null,
  ask: null,
  meeting: null,
  ramadan: null,
  later: false,
  reminderId: null,
  agent: null,
  stayMs: 2_800,
  ...patch,
});

function setup(
  patch: Partial<IslandMessage>,
  over: {
    shown?: boolean;
    still?: boolean;
    timer?: TimerState;
    undoFinding?: (id: string) => Promise<void>;
    prayer?: Partial<Pick<PrayerApi, 'mark' | 'later' | 'ramadan'>>;
  } = {},
) {
  const onOpen = vi.fn();
  const onDone = vi.fn();
  const api = {
    remindersDone: vi.fn(() => Promise.resolve()),
    remindersSnooze: vi.fn(() => Promise.resolve()),
  };
  const view = render(
    <IslandView
      message={message(patch)}
      shown={over.shown ?? true}
      reducedMotion={over.still ?? false}
      onOpen={onOpen}
      onUndoFinding={over.undoFinding}
      onDone={onDone}
      api={api as never}
      timer={over.timer}
      prayer={over.prayer as PrayerApi | undefined}
    />,
  );
  return { ...view, onOpen, onDone, api };
}

const ended = (over: Partial<Timer>): Timer => ({
  kind: 'countdown',
  phase: 'focus',
  durationMs: 120_000,
  bankedMs: 120_000,
  runningSince: null,
  ended: true,
  round: 1,
  todo: null,
  ...over,
});

describe('IslandView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it("shows the started agent's own mark, Claude's or Codex's", () => {
    const claude = setup({ agent: 'claude' });
    expect(claude.container.querySelector('svg[data-agent="claude"]')).not.toBeNull();
    expect(claude.container.querySelector('.lapwing')).toBeNull();
    claude.unmount();
    const codex = setup({ agent: 'codex', title: 'Codex started' });
    expect(codex.container.querySelector('svg[data-agent="codex"]')).not.toBeNull();
  });

  it('asks when Ramadan starts, with the day and the one after it as answers', async () => {
    const ramadan = vi.fn(() => Promise.resolve(aPrayerState()));
    const question = {
      kind: 'ramadan',
      title: 'Fasting Monday?',
      ramadan: '2027-02-08',
    } as const;
    const first = setup(question, { prayer: { ramadan } });
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(ramadan).toHaveBeenLastCalledWith('2027-02-08', null);
    await waitFor(() => expect(first.onDone).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(ramadan).toHaveBeenLastCalledWith('2027-02-09', null);
  });

  it('asks about a prayer with Later while it would ask again, else with Close', async () => {
    const prayer = {
      mark: vi.fn(() => Promise.resolve(null as never)),
      later: vi.fn(() => Promise.resolve()),
    };
    const question = {
      kind: 'prayer_ask',
      title: 'Prayed Asr yet?',
      detail: 'Maghrib at 18:14, in 30 minutes',
      ask: ASHAR,
    } as const;
    const first = setup({ ...question, later: true }, { prayer });
    await expectAccessible(first.container);
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(prayer.later).toHaveBeenCalledWith('ashar');
    await waitFor(() => expect(first.onDone).toHaveBeenCalledTimes(1));
    first.unmount();
    const last = setup(question, { prayer });
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(last.onDone).toHaveBeenCalledTimes(1);
    expect(prayer.mark).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(prayer.mark).toHaveBeenCalledWith('ashar', true);
    await waitFor(() => expect(last.onDone).toHaveBeenCalledTimes(2));
    await userEvent.click(screen.getByRole('button', { name: /^Open the Prayer times tab/ }));
    expect(last.onOpen).toHaveBeenCalledTimes(1);
  });

  it('brings the bird and a burst only when the agents finish or a timer runs out', () => {
    for (const kind of ['agent_finished', 'timer'] as const) {
      const view = setup({ kind });
      expect(view.container.querySelector('.lapwing')).toHaveAttribute('data-moment', 'hop');
      expect(view.container.querySelectorAll('.toast-bit').length).toBeGreaterThan(0);
      view.unmount();
    }
    const others: IslandKind[] = ['copied', 'reminder', 'checkin', 'update', 'agent'];
    for (const kind of others) {
      const view = setup({ kind });
      expect(view.container.querySelector('.lapwing')).toBeNull();
      expect(view.container.querySelector('.toast-glyph')).not.toBeNull();
      view.unmount();
    }
  });

  it('runs a ring out around the art over the time it stays, and holds it while the pointer is on it', () => {
    const { container } = setup({});
    const ring = container.querySelector<HTMLElement>('.island-art .island-ring');
    expect(ring?.style.getPropertyValue('--stay')).toBe(`${2_800}ms`);
    // Both halves, so the ring is whole when the message comes in.
    expect(ring?.querySelectorAll('.island-ring-left')).toHaveLength(2);
    fireEvent.pointerEnter(container.firstElementChild as HTMLElement);
    expect(ring).toHaveAttribute('data-held', 'true');
    fireEvent.pointerLeave(container.firstElementChild as HTMLElement);
    expect(ring).toHaveAttribute('data-held', 'false');
  });

  it('is ember only when it needs the person', () => {
    const tone = (kind: IslandKind) => {
      const view = setup({ kind });
      const found = view.container.querySelector('.island-ring');
      const value = found?.getAttribute('data-tone');
      view.unmount();
      return value;
    };
    for (const kind of ['reminder', 'timer', 'checkin', 'agent'] as const)
      expect(tone(kind)).toBe('ember');
    for (const kind of ['copied', 'agent_started', 'agent_finished', 'update', 'track'] as const)
      expect(tone(kind)).toBe('paper');
  });

  it('holds still before the island has opened, and under Reduce Motion', () => {
    for (const over of [{ shown: false }, { still: true }]) {
      const view = setup({ kind: 'reminder' }, over);
      expect(view.container.querySelector('.toast-orb')).toHaveAttribute('data-still', 'true');
      expect(view.container.querySelector('.island-ring')).toBeNull();
      view.unmount();
    }
  });

  it('snoozes or finishes a reminder, then lets the message go', async () => {
    const user = userEvent.setup();
    const { api, onDone } = setup({ kind: 'reminder', reminderId: 'r1' });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(api.remindersDone).toHaveBeenCalledWith('r1');
    expect(onDone).toHaveBeenCalled();
  });

  it('offers more time or closing for a countdown, and the break after a focus', async () => {
    const user = userEvent.setup();
    const act = vi.fn();
    const countdown = setup({ kind: 'timer' }, { timer: { timer: ended({}), act } });
    await user.click(screen.getByRole('button', { name: '+5 min' }));
    expect(act).toHaveBeenLastCalledWith({ do: 'extend', minutes: 5 });
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(act).toHaveBeenLastCalledWith({ do: 'stop' });
    expect(countdown.onDone).toHaveBeenCalledTimes(2);
    countdown.unmount();
    setup({ kind: 'timer' }, { timer: { timer: ended({ kind: 'pomodoro' }), act } });
    await user.click(screen.getByRole('button', { name: 'Start break' }));
    expect(act).toHaveBeenLastCalledWith({ do: 'next' });
  });

  it('offers no timer button once the timer has moved on', () => {
    setup({ kind: 'timer' }, { timer: { timer: null, act: vi.fn() } });
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('opens what it is about, from the words or from its button', async () => {
    const user = userEvent.setup();
    const { onOpen } = setup({ kind: 'update', title: 'Update available' });
    await user.click(screen.getByRole('button', { name: 'View' }));
    await user.click(screen.getByRole('button', { name: 'Open Settings to install the update' }));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('opens what is ready to check', async () => {
    const { onOpen } = setup({ kind: 'findings_ready', title: '3 findings ready to check' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Check' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('opens what a developer wrote', async () => {
    const { onOpen } = setup({ kind: 'findings_answered', title: 'Dina asks', detail: 'Total' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reply' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('takes back a finding that was just saved', async () => {
    const undo = vi.fn(() => Promise.resolve());
    const { onDone } = setup(
      { kind: 'finding', title: 'Saved in New checkout', findingId: 'f1' },
      { undoFinding: undo },
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledWith('f1');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('takes a click anywhere on the island, and its buttons stay on top of that', () => {
    setup({ kind: 'finding', findingId: 'f1' }, { undoFinding: () => Promise.resolve() });
    const words = screen.getByRole('button', { name: /^Open Findings/ });
    // What it is stretched over is the island, so nothing between them may be positioned.
    expect(words).toHaveClass('after:absolute', 'after:inset-0');
    expect(words).not.toHaveClass('relative');
    expect(words.parentElement).toHaveClass('relative');
    expect(screen.getByRole('button', { name: 'Undo' }).parentElement).toHaveClass('relative');
  });

  it('keeps names and roles, and hides the art from VoiceOver', async () => {
    const { container } = setup({ kind: 'agent_finished' });
    await expectAccessible(container);
    expect(container.querySelector('.lapwing')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('stops every motion under Reduce Motion in the CSS', () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(
      css.slice(css.indexOf('.toast-orb')),
    )?.[1];
    for (const part of ['.island-ring-left', '.toast-orb', '.toast-glyph']) {
      expect(block).toContain(part);
    }
  });
});
