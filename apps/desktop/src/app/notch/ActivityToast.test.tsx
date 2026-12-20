import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { IslandMessage } from '@/lib/ipc/island';
import { expectAccessible } from '@/test/a11y';
import { ActivityToast } from './ActivityToast';
import { IslandView } from './IslandView';

const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

/** How long the island keeps the message (Rust decides; the page only draws the line). */
const STAY_MS = 2_800;

const message = (patch: Partial<IslandMessage>): IslandMessage => ({
  id: 1,
  kind: 'agent_started',
  title: 'Claude started',
  detail: 'Unnamed Apps',
  reminderId: null,
  stayMs: STAY_MS,
  ...patch,
});

describe('ActivityToast', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the bird perking up and pecking when an agent starts, in a bubble with the words', () => {
    const { container } = render(
      <ActivityToast message={message({})} shown reducedMotion={false} onOpen={vi.fn()} />,
    );
    const bird = container.querySelector('.lapwing');
    expect(bird).toHaveAttribute('data-moment', 'perk');
    expect(bird).toHaveAttribute('data-loop', 'peck');
    expect(
      screen.getByRole('button', { name: 'Open the panel: Claude started' }),
    ).toHaveTextContent('Claude startedUnnamed Apps');
    expect(container.querySelector('.pill-ambience')).toHaveAttribute('data-tone', 'work');
    // The line under it shrinks over the time the message stays.
    const line = container.querySelector<HTMLElement>('.island-count i');
    expect(line?.style.getPropertyValue('--stay')).toBe(`${STAY_MS}ms`);
    expect(css).toMatch(
      /\.island-count i \{[^}]*animation: island-count var\(--stay\) linear forwards/,
    );
  });

  it('keeps names and roles, and hides the art from VoiceOver', async () => {
    const { container } = render(
      <ActivityToast message={message({})} shown reducedMotion={false} onOpen={vi.fn()} />,
    );
    await expectAccessible(container);
    expect(container.querySelector('.lapwing')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('.island-count')).toHaveAttribute('aria-hidden', 'true');
    expect(
      container.querySelector('.pill-ambience')?.closest('[aria-hidden="true"]'),
    ).not.toBeNull();
  });

  it('hops and shows a check when the work is done', () => {
    const { container } = render(
      <ActivityToast
        message={message({
          kind: 'agent_finished',
          title: 'An agent finished',
          detail: 'Your turn',
        })}
        shown
        reducedMotion={false}
        onOpen={vi.fn()}
      />,
    );
    const bird = container.querySelector('.lapwing');
    expect(bird).toHaveAttribute('data-moment', 'hop');
    expect(bird).not.toHaveAttribute('data-loop');
    expect(container.querySelector('.pill-ambience')).toHaveAttribute('data-tone', 'done');
    expect(container.querySelector('.island-count')).toHaveAttribute('data-tone', 'done');
  });

  it('waits for the island to open, holds the line while the pointer is on it, and opens on a click', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { container, rerender } = render(
      <ActivityToast message={message({})} shown={false} reducedMotion={false} onOpen={onOpen} />,
    );
    // Still growing: the bird holds its pose and no line runs yet.
    expect(container.querySelector('.lapwing')).toHaveAttribute('data-still', 'true');
    expect(container.querySelector('.island-count')).toBeNull();
    rerender(<ActivityToast message={message({})} shown reducedMotion={false} onOpen={onOpen} />);
    const line = container.querySelector<HTMLElement>('.island-count i');
    expect(line?.style.animationPlayState).toBe('running');
    fireEvent.pointerEnter(container.firstElementChild as HTMLElement);
    expect(line?.style.animationPlayState).toBe('paused');
    fireEvent.pointerLeave(container.firstElementChild as HTMLElement);
    expect(line?.style.animationPlayState).toBe('running');
    await user.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('draws the pose only, with no line, under Reduce Motion', () => {
    const { container } = render(
      <ActivityToast message={message({})} shown reducedMotion onOpen={vi.fn()} />,
    );
    expect(container.querySelector('.lapwing')).toHaveAttribute('data-still', 'true');
    expect(container.querySelector('.lapwing')).not.toHaveAttribute('data-moment');
    expect(container.querySelector('.island-count')).toBeNull();
  });

  it('is what the island draws for these two kinds, and nothing else uses it', () => {
    const api = { remindersDone: vi.fn(), remindersSnooze: vi.fn() };
    const started = render(
      <IslandView
        message={message({})}
        shown
        reducedMotion={false}
        onOpen={vi.fn()}
        onDone={vi.fn()}
        api={api as never}
      />,
    );
    expect(started.container.querySelector('.lapwing')).not.toBeNull();
    started.unmount();
    const copied = render(
      <IslandView
        message={message({ kind: 'copied', title: 'Copied', detail: '' })}
        shown
        reducedMotion={false}
        onOpen={vi.fn()}
        onDone={vi.fn()}
        api={api as never}
      />,
    );
    expect(copied.container.querySelector('.lapwing')).toBeNull();
  });

  it('stops every new motion under Reduce Motion in the CSS', () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(
      css.slice(css.indexOf("/* Home's agent banner")),
    )?.[1];
    for (const part of [
      '.home-line::after',
      '.home-orb .home-ring',
      '.home-dot',
      '.island-count i',
    ]) {
      expect(block).toContain(part);
    }
  });
});
