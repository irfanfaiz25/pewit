import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { Reminder } from '@/lib/ipc/data';
import { expectAccessible } from '@/test/a11y';
import { HomeCards, type HomeSummary } from './HomeCards';

const now = { date: '2026-12-19', time: '10:00' };

const reminder = {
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

describe('HomeCards', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says what is next, and how much there is of each thing', () => {
    setup({ nextReminder: reminder });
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
    const { container } = setup({ nextReminder: reminder });
    await expectAccessible(container);
  });
});
