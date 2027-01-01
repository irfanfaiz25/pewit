import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import { RemindersBar } from './RemindersBar';
import { fakeReminders, reminder } from './testing';

const now = { date: '2026-12-16', time: '08:00' };

describe('RemindersBar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows nothing when there are no reminders', () => {
    const { container } = render(<RemindersBar reminders={fakeReminders()} now={now} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a reminder that fired, with snooze and done', async () => {
    const waiting = reminder({ id: 'a', title: 'Call vendor', state: 'notified' });
    const state = fakeReminders([waiting]);
    render(<RemindersBar reminders={state} now={now} />);
    expect(screen.getByText('Reminder: Call vendor')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Snooze Call vendor' }));
    await userEvent.click(screen.getByRole('menuitem', { name: '1 hour' }));
    expect(state.snooze).toHaveBeenCalledWith(waiting, 'one_hour');

    await userEvent.click(screen.getByRole('button', { name: 'Mark Call vendor done' }));
    expect(state.done).toHaveBeenCalledWith(waiting);
  });

  it('opens the todo a reminder is about; one on its own opens nothing', async () => {
    const onOpenTodo = vi.fn();
    const about = reminder({
      ...{ id: 'a', title: 'Call vendor', state: 'notified' },
      target: { kind: 'todo', id: 't1' },
    });
    const own = reminder({ id: 'b', title: 'Stand up', state: 'notified' });
    render(
      <RemindersBar reminders={fakeReminders([about, own])} now={now} onOpenTodo={onOpenTodo} />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^(Reminder: )?Call vendor$/ }));
    expect(onOpenTodo).toHaveBeenCalledWith('t1');
    expect(screen.queryByRole('button', { name: /^(Reminder: )?Stand up$/ })).toBeNull();
  });

  it('offers the three snooze lengths', async () => {
    render(<RemindersBar reminders={fakeReminders([reminder({ state: 'notified' })])} now={now} />);
    await userEvent.click(screen.getByRole('button', { name: 'Snooze Call vendor' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      '10 minutes',
      '1 hour',
      'Tomorrow morning',
    ]);
  });

  it('summarises a crowd of waiting reminders instead of filling the panel', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((id) =>
      reminder({ id, title: id, state: 'notified' }),
    );
    render(<RemindersBar reminders={fakeReminders(many)} now={now} />);
    expect(screen.getAllByRole('button', { name: /^Mark .* done$/ })).toHaveLength(2);
    expect(screen.getByText('and 3 more waiting')).toBeInTheDocument();
  });

  it('shows the next reminder in one line that opens the list, where one can be deleted', async () => {
    const first = reminder({ id: 'a', title: 'Call vendor', date: '2026-12-17' });
    const second = reminder({ id: 'b', title: 'Pay rent', date: '2026-12-20', repeat: 'daily' });
    const state = fakeReminders([first, second]);
    render(<RemindersBar reminders={state} now={now} />);

    const toggle = screen.getByRole('button', { name: 'Show all reminders' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Call vendor');
    expect(screen.queryByRole('list')).toBeNull();

    await userEvent.click(toggle);
    const list = screen.getByRole('list', { name: 'Upcoming reminders' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveTextContent('Every day');

    await userEvent.click(screen.getByRole('button', { name: 'Delete reminder Pay rent' }));
    expect(state.remove).toHaveBeenCalledWith(second);
  });

  it('can leave out the next reminder and still show the ones that fired', () => {
    const fired = reminder({ id: 'a', title: 'Call vendor', state: 'notified' });
    const later = reminder({ id: 'b', title: 'Pay rent' });
    const { rerender } = render(
      <RemindersBar reminders={fakeReminders([fired, later])} now={now} firedOnly />,
    );
    expect(screen.getByRole('button', { name: /^Mark .* done$/ })).toBeInTheDocument();
    expect(screen.queryByText(/Pay rent/)).toBeNull();
    rerender(<RemindersBar reminders={fakeReminders([later])} now={now} firedOnly />);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('offers to undo a delete', async () => {
    const gone = reminder({ title: 'Pay rent' });
    const state = fakeReminders([], { lastDeleted: gone });
    render(<RemindersBar reminders={state} now={now} />);
    expect(screen.getByText('Deleted reminder “Pay rent”')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(state.undoDelete).toHaveBeenCalled();
  });

  it('names a reminder without a title, and speaks Indonesian', async () => {
    await i18n.changeLanguage('id');
    render(
      <RemindersBar
        reminders={fakeReminders([reminder({ title: '', state: 'notified' })])}
        now={now}
      />,
    );
    expect(screen.getByText('Pengingat: (tanpa judul)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tunda/ })).toBeInTheDocument();
  });
});
