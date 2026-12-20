import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Reminder } from '@/lib/ipc/data';
import { expectAccessible } from '@/test/a11y';
import type { HomeUsage } from '@/features/usage/homeUsage';
import { HomeCards, type HomeSummary } from './HomeCards';

const now = { date: '2026-12-19', time: '10:00' };

const reminder0 = {
  id: 'r1',
  title: 'Send the invoice',
  date: '2026-12-19',
  time: '15:30',
} as Reminder;

function setup(patch: Partial<HomeSummary> = {}, focusable = true) {
  const onOpenTab = vi.fn();
  const summary: HomeSummary = { nextReminder: null, today: 3, notes: 5, docs: 2, ...patch };
  const view = render(
    <HomeCards summary={summary} now={now} onOpenTab={onOpenTab} focusable={focusable} />,
  );
  return { onOpenTab, ...view };
}

const usage: HomeUsage = {
  percent: 7,
  account: null,
  level: 'ok',
  usedFiveHour: 70_000,
  tokensToday: 3_300_000,
  days: [0, 0, 400_000, 900_000, 600_000, 1_500_000, 3_300_000],
};

describe('HomeCards with agent usage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  function withUsage(patch: Partial<HomeUsage> = {}, summary: Partial<HomeSummary> = {}) {
    const onOpenTab = vi.fn();
    const view = render(
      <HomeCards
        summary={{ nextReminder: null, today: 2, notes: 1, docs: 1, ...summary }}
        now={now}
        onOpenTab={onOpenTab}
        focusable
        usage={{ ...usage, ...patch }}
      />,
    );
    return { onOpenTab, ...view };
  }

  it('shows the 5 hour limit as a ring, the tokens of the day with the week as bars, and notes with docs', () => {
    const { container } = withUsage();
    expect(screen.getByRole('img', { name: '5 hour limit: 7% used' })).toBeInTheDocument();
    expect(screen.getByText('7%')).toBeInTheDocument();
    expect(screen.getByText('3.3M')).toBeInTheDocument();
    const bars = container.querySelectorAll<HTMLElement>('.home-bar');
    expect(bars).toHaveLength(7);
    // The tallest bar is today's, the quietest day keeps a stub so the row never looks broken.
    expect(bars[6]?.style.height).toBe('100%');
    expect(bars[6]).toHaveAttribute('data-today', 'true');
    expect(bars[0]?.style.height).toBe('8%');
    expect(screen.getByText('Notes · Docs')).toBeInTheDocument();
    expect(container.querySelector('.home-gauge')).toHaveStyle({ '--p': '7' });
  });

  it('fills a segment for each todo of the day, up to five, or names the next reminder instead', () => {
    const many = withUsage({}, { today: 9 });
    expect(many.container.querySelectorAll('.home-segment[data-filled]')).toHaveLength(5);
    many.unmount();
    const two = withUsage();
    expect(two.container.querySelectorAll('.home-segment[data-filled]')).toHaveLength(2);
    expect(two.container.querySelectorAll('.home-segment')).toHaveLength(5);
    two.unmount();
    const reminder = withUsage({}, { nextReminder: { ...reminder0 } as Reminder });
    expect(reminder.container.querySelector('.home-segment')).toBeNull();
    expect(screen.getByText(/Send the invoice/)).toBeInTheDocument();
  });

  it('says the tokens of the window when no percentage is known', () => {
    withUsage({ percent: null, level: 'none', usedFiveHour: 4_200 });
    expect(
      screen.getByRole('img', { name: '4.2k tokens in the last 5 hours' }),
    ).toBeInTheDocument();
    expect(screen.getByText('4.2k')).toBeInTheDocument();
  });

  it('keeps names and roles with usage on, in English and Indonesian', async () => {
    const { container } = withUsage({ account: 'AIF' });
    await expectAccessible(container);
    expect(screen.getByRole('img', { name: '5 hour limit of AIF: 7% used' })).toBeInTheDocument();
    await i18n.changeLanguage('id');
    expect(await screen.findByText('Token hari ini')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Limit 5 jam AIF: 7% terpakai' })).toBeInTheDocument();
  });

  it('still opens the todo, note and doc tabs', async () => {
    const user = userEvent.setup();
    const { onOpenTab } = withUsage();
    await user.click(screen.getByRole('button', { name: 'Open Today: 2 todos' }));
    await user.click(screen.getByRole('button', { name: 'Open Notes: 1' }));
    await user.click(screen.getByRole('button', { name: 'Open Docs: 1' }));
    expect(onOpenTab.mock.calls).toEqual([['todos'], ['notes'], ['docs']]);
  });
});

describe('HomeCards', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says what is next, and how much there is of each thing', () => {
    setup({ nextReminder: reminder0 });
    expect(screen.getByText('Send the invoice')).toBeInTheDocument();
    expect(screen.getByText(/15:30|3:30/)).toBeInTheDocument();
    expect(screen.getByText('3 todos')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('stays quiet when no reminder is coming', () => {
    setup();
    expect(screen.getByText('None coming')).toBeInTheDocument();
  });

  it('opens the tab of a card', async () => {
    const { onOpenTab } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open Notes: 5' }));
    await user.click(screen.getByRole('button', { name: 'Open Docs: 2' }));
    await user.click(screen.getByRole('button', { name: 'Open Today: 3 todos' }));
    expect(onOpenTab.mock.calls).toEqual([['notes'], ['docs'], ['todos']]);
  });

  it('keeps its buttons out of the tab order while the panel is closed', () => {
    setup({}, false);
    for (const button of screen.getAllByRole('button'))
      expect(button).toHaveAttribute('tabindex', '-1');
  });

  it('is accessible', async () => {
    const { container } = setup({ nextReminder: reminder0 });
    await expectAccessible(container);
  });
});
