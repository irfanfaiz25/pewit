import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, SeriesBadge, SeriesRule, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import type { TodoFields } from '../TodoEditor';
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

function api(rule: SeriesRule | null = null) {
  return {
    seriesGet: vi.fn(() =>
      rule
        ? Promise.resolve({
            id: 'r1',
            spaceId: 's1',
            title: 'Water the plants',
            notes: '',
            dueTime: null,
            rule,
            createdAt: 0,
            updatedAt: 0,
          })
        : Promise.reject(new Error('none')),
    ),
    stepsList: vi.fn(() => Promise.resolve([])),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } as unknown as DataApi;
}

function row(
  item: Todo,
  options: {
    rule?: SeriesRule | null;
    badge?: SeriesBadge;
    onSkip?: () => void;
    onDelete?: () => void;
  } = {},
) {
  const onSave = vi.fn<(fields: TodoFields, reminder: unknown) => Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  render(
    <ul>
      <TodoRow
        todo={item}
        now={now}
        onToggle={() => {}}
        onDelete={options.onDelete ?? (() => {})}
        onSave={onSave}
        api={api(options.rule ?? null)}
        repeat={options.badge}
        onSkip={options.onSkip}
      />
    </ul>,
  );
  return onSave;
}

const chosen: SeriesRule = {
  kind: 'dates',
  dates: ['2026-12-18', '2026-12-21', '2026-12-25'],
};

describe('repeat in the todo editor', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('makes a todo repeat every week on its own weekday', async () => {
    const user = userEvent.setup();
    const onSave = row(todo());
    await user.click(screen.getByRole('button', { name: 'Edit Water the plants' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Repeat' }), 'weekly');
    expect(screen.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Thursday' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ends' }), 'after');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        repeat: { kind: 'weekly', days: 1 | 8, start: '2026-12-21', end: { after: 3 } },
      }),
      null,
    );
  });

  it('cannot be saved with a weekly repeat without a day', async () => {
    const user = userEvent.setup();
    row(todo());
    await user.click(screen.getByRole('button', { name: 'Edit Water the plants' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Repeat' }), 'weekly');
    await user.click(screen.getByRole('button', { name: 'Monday' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('asks whether an edit is for this one or the next ones too, and hands the answer back', async () => {
    const user = userEvent.setup();
    const onSave = row(todo({ seriesId: 'r1' }), { rule: chosen });
    await user.click(screen.getByRole('button', { name: 'Edit Water the plants' }));
    expect(await screen.findByRole('combobox', { name: 'Repeat' })).toHaveValue('dates');
    await user.type(screen.getByRole('textbox', { name: 'Title' }), ' well');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    const ask = screen.getByRole('group', { name: /Change only this one/ });
    expect(within(ask).getByRole('button', { name: 'This and the next ones' })).toHaveFocus();
    await user.click(within(ask).getByRole('button', { name: 'This one' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Water the plants well', scope: 'one' }),
      null,
    );
    expect(onSave.mock.calls[0]?.[0]).not.toHaveProperty('repeat');
  });

  it('does not ask when only the repeat changes, and stops it with "Does not repeat"', async () => {
    const user = userEvent.setup();
    const onSave = row(todo({ seriesId: 'r1' }), { rule: chosen });
    await user.click(screen.getByRole('button', { name: 'Edit Water the plants' }));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Repeat' }), 'none');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ repeat: null }), null),
    );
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
