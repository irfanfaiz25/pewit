import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeriesBadge, SeriesRule, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { RepeatButton } from '../open/RepeatButton';
import { TodoRow } from '../TodoRow';
import { DatesCalendar } from './DatesCalendar';

const todo = (patch: Partial<Todo> = {}): Todo => ({
  id: 't1',
  spaceId: 's1',
  title: 'Water the plants',
  notes: '',
  doneAt: null,
  // A Monday.
  dueDate: '2026-12-21',
  dueTime: null,
  upNext: false,
  blocked: false,
  starred: false,
  seriesId: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});
const now = { date: '2026-12-16', time: '08:00' };

function row(
  item: Todo,
  options: { badge?: SeriesBadge; onSkip?: () => void; onDelete?: () => void } = {},
) {
  render(
    <ul>
      <TodoRow
        todo={item}
        now={now}
        onToggle={() => {}}
        onDelete={options.onDelete ?? (() => {})}
        onOpen={() => {}}
        repeat={options.badge}
        onSkip={options.onSkip}
      />
    </ul>,
  );
}

/** The repeat of a todo that is due on Monday the 21st, as the open todo has it. */
function Repeats({
  start,
  onChange,
}: {
  start: SeriesRule | null;
  onChange: (rule: SeriesRule | null) => void;
}) {
  const [rule, setRule] = useState(start);
  return (
    <RepeatButton
      rule={rule}
      date="2026-12-21"
      today="2026-12-16"
      onChange={(next) => {
        setRule(next);
        onChange(next);
      }}
    />
  );
}

async function openRepeat(start: SeriesRule | null = null) {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Repeats start={start} onChange={onChange} />);
  await user.click(screen.getByRole('button', { name: /^Repeat/ }));
  return { user, onChange };
}

const chosen: SeriesRule = {
  kind: 'dates',
  dates: ['2026-12-18', '2026-12-21', '2026-12-25'],
};

describe('the repeat of an open todo', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('makes a todo repeat every week on its own weekday, stored with every choice', async () => {
    const { user, onChange } = await openRepeat();
    await user.click(screen.getByRole('button', { name: 'Every week' }));
    const weekly = { kind: 'weekly', days: 1, start: '2026-12-21', end: null };
    expect(onChange).toHaveBeenLastCalledWith(weekly);
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Thursday' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...weekly, days: 1 | 8 });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ends' }), 'after');
    expect(onChange).toHaveBeenLastCalledWith({ ...weekly, days: 1 | 8, end: { after: 3 } });
  });

  it('does not store a weekly repeat without a day, and says what is missing', async () => {
    const { user, onChange } = await openRepeat();
    await user.click(screen.getByRole('button', { name: 'Every week' }));
    onChange.mockClear();
    await user.click(screen.getByRole('button', { name: 'Monday' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows how it repeats, and stops it with "Does not repeat"', async () => {
    const { user, onChange } = await openRepeat(chosen);
    expect(screen.getByRole('button', { name: 'On chosen dates' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Does not repeat' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('repeat on the row', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows "2/3" with a spoken text, or only the mark for a repeat without an end', () => {
    row(todo({ seriesId: 'r1' }), {
      badge: { todoId: 't1', seriesId: 'r1', index: 2, total: 3 },
    });
    expect(screen.getByText('2 of 3 in a repeat')).toBeInTheDocument();
    expect(screen.getByText('2/3')).toBeInTheDocument();
  });

  it('offers "Skip this one", and its delete says it deletes the repeat', async () => {
    const user = userEvent.setup();
    const onSkip = vi.fn();
    row(todo({ seriesId: 'r1' }), {
      badge: { todoId: 't1', seriesId: 'r1', index: null, total: null },
      onSkip,
    });
    expect(screen.getByText('Repeats')).toBeInTheDocument();
    await user.hover(screen.getByText('Water the plants'));
    await user.click(screen.getByRole('button', { name: 'More for “Water the plants”' }));
    expect(screen.getByRole('menuitem', { name: /Delete the repeat/ })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Skip this one' }));
    expect(onSkip).toHaveBeenCalled();
  });
});

describe('DatesCalendar', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('picks dates with a click or the keyboard, never in the past', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<DatesCalendar dates={['2026-12-18']} onChange={onChange} today="2026-12-16" />);
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /December 18, 2026/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /December 15, 2026/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /December 21, 2026/ }));
    expect(onChange).toHaveBeenLastCalledWith(['2026-12-18', '2026-12-21']);

    // The arrows move the one tab stop; Page Down goes to the next month.
    screen.getByRole('button', { name: /December 18, 2026/ }).focus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /December 25, 2026/ })).toHaveFocus(),
    );
    await user.keyboard('{PageDown}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /January 25, 2027/ })).toHaveFocus(),
    );
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(['2026-12-18', '2027-01-25']);

    // Going back into the past stops at the first day that can still be picked.
    await user.keyboard('{PageUp}{PageUp}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /December 25, 2026/ })).toHaveFocus(),
    );
  });
});
