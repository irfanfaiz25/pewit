import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { expectAccessible } from '@/test/a11y';
import { calendar, event, NOW } from './fixtures';
import { NextUpCard } from './NextUpCard';

describe('NextUpCard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows nothing while it is off, or the permission is missing, or not known yet', () => {
    for (const state of [
      null,
      { enabled: false, access: 'not_determined' as const },
      { enabled: true, access: 'denied' as const },
    ]) {
      const { container, unmount } = render(
        <NextUpCard calendar={calendar({ state })} focusable />,
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('takes no room when nothing is coming', () => {
    const { container } = render(<NextUpCard calendar={calendar()} focusable />);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists the events with how soon they start and a Join button only where there is a link', async () => {
    const user = userEvent.setup();
    const join = vi.fn(() => Promise.resolve());
    render(
      <NextUpCard
        calendar={calendar({
          join,
          events: [
            event({ id: 'a', title: 'Design review', startMs: NOW + 12 * 60_000 }),
            event({ id: 'b', title: 'Standup', startMs: NOW - 60_000, canJoin: false }),
            event({ id: 'c', title: '', startMs: NOW + 30 * 60_000, canJoin: false }),
          ],
        })}
        focusable
      />,
    );
    // The coming one is the card: "Next up · in 12 min", its title and a Join button.
    expect(screen.getByText(/Next up · in 12 min/)).toBeInTheDocument();
    expect(screen.getByText('Design review')).toBeInTheDocument();
    // The others are rows: one is on now, one has no title.
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.getByText('Untitled event')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Join Design review' }));
    expect(join).toHaveBeenCalledWith('a');
  });

  it('shows a later event by its clock time', () => {
    render(
      <NextUpCard
        calendar={calendar({ events: [event({ startMs: NOW + 3 * 60 * 60_000 })] })}
        focusable
      />,
    );
    expect(screen.queryByText(/in \d+ min/)).toBeNull();
    expect(screen.getByText('Next up')).toBeInTheDocument();
  });

  it('says "Happening now" for a meeting that has started', () => {
    render(
      <NextUpCard
        calendar={calendar({ events: [event({ startMs: NOW - 5 * 60_000, canJoin: false })] })}
        focusable
      />,
    );
    expect(screen.getByText('Happening now')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the button out of the tab order while the panel is closed', () => {
    render(<NextUpCard calendar={calendar({ events: [event()] })} focusable={false} />);
    expect(screen.getByRole('button', { name: /Join/ })).toHaveAttribute('tabindex', '-1');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <NextUpCard calendar={calendar({ events: [event()] })} focusable />,
    );
    await expectAccessible(container);
  });
});
