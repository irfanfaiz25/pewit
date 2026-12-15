import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { ReminderDraft } from './draft';
import { ReminderField } from './ReminderField';

const now = { date: '2026-12-16', time: '08:10' };
const draft: ReminderDraft = { date: '2026-12-17', time: '09:00', repeat: 'none', repeatDays: 0 };

describe('ReminderField', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('adds a reminder that starts from the todo, and takes it away again', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ReminderField
        draft={null}
        onChange={onChange}
        now={now}
        due={{ date: '2026-12-20', time: '14:30' }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add a reminder' }));
    expect(onChange).toHaveBeenCalledWith({
      date: '2026-12-20',
      time: '14:30',
      repeat: 'none',
      repeatDays: 0,
    });

    rerender(<ReminderField draft={draft} onChange={onChange} now={now} />);
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-12-17');
    expect(screen.getByLabelText('Reminder time')).toHaveValue('09:00');
    await userEvent.click(screen.getByRole('button', { name: 'Remove reminder' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('changes the repeat, and a weekly one has days to choose', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<ReminderField draft={draft} onChange={onChange} now={now} />);
    expect(screen.queryByRole('button', { name: 'Monday' })).toBeNull();

    await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'weekly');
    // 17 December 2026 is a Thursday, so the first reminder is not skipped.
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, repeat: 'weekly', repeatDays: 8 });

    rerender(
      <ReminderField
        draft={{ ...draft, repeat: 'weekly', repeatDays: 8 }}
        onChange={onChange}
        now={now}
      />,
    );
    expect(screen.getByRole('button', { name: 'Thursday' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Monday' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...draft, repeat: 'weekly', repeatDays: 9 });
  });

  it('names the weekdays in the language of the app', async () => {
    await i18n.changeLanguage('id');
    render(
      <ReminderField
        draft={{ ...draft, repeat: 'weekly', repeatDays: 1 }}
        onChange={vi.fn()}
        now={now}
      />,
    );
    expect(screen.getByRole('button', { name: 'Senin' })).toHaveAttribute('aria-pressed', 'true');
  });
});
