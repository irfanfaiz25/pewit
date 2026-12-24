import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Reminder, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { PanelSizeContext } from '@/features/panel/panelSize';
import { reminder } from '@/features/reminders/testing';
import { FocusTodoContext } from '@/features/timer/focusContext';
import { TodoRow } from './TodoRow';

const todo: Todo = {
  id: 't1',
  spaceId: 's1',
  title: 'Call vendor',
  notes: '',
  doneAt: null,
  dueDate: '2026-12-20',
  dueTime: '09:00',
  upNext: false,
  blocked: false,
  starred: false,
  seriesId: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
};
const now = { date: '2026-12-16', time: '08:00' };

function setup(onSave = vi.fn(() => Promise.resolve(true))) {
  void i18n.changeLanguage('en');
  render(
    <ul>
      <TodoRow todo={todo} now={now} onToggle={() => {}} onDelete={() => {}} onSave={onSave} />
    </ul>,
  );
  return onSave;
}

describe('TodoRow editing', () => {
  it('opens the form with the current values and saves the changes with Enter', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    const title = screen.getByRole('textbox', { name: 'Title' });
    expect(title).toHaveValue('Call vendor');
    expect(screen.getByLabelText('Due date')).toHaveValue('2026-12-20');

    await userEvent.clear(title);
    await userEvent.type(title, 'Call the vendor{Enter}');
    expect(onSave).toHaveBeenCalledWith(
      {
        title: 'Call the vendor',
        notes: '',
        dueDate: '2026-12-20',
        dueTime: '09:00',
      },
      null,
    );
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull());
  });

  it('clears the due date and its time together', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear due date' }));
    expect(screen.getByLabelText('Due time')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ dueDate: '', dueTime: '' }),
      null,
    );
  });

  it('Escape cancels without saving, and an empty title cannot be saved', async () => {
    const onSave = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Title' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Edit Call vendor' })).toBeInTheDocument();
  });

  it('stays open when saving fails', async () => {
    setup(vi.fn(() => Promise.resolve(false)));
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  });

  describe('in a narrow panel', () => {
    function narrow() {
      void i18n.changeLanguage('en');
      render(
        <PanelSizeContext.Provider value="narrow">
          <ul>
            <TodoRow
              todo={todo}
              now={now}
              onToggle={() => {}}
              onDelete={() => {}}
              onSave={() => Promise.resolve(true)}
            />
          </ul>
        </PanelSizeContext.Provider>,
      );
    }

    it('puts the due label under the title, in the same column', () => {
      narrow();
      const title = screen.getByRole('button', { name: 'Edit Call vendor' });
      const column = title.parentElement as HTMLElement;
      expect(column.className).toContain('flex-col');
      expect(column.querySelector('span.rounded-full')).not.toBeNull();
      expect(title.className).toContain('w-full');
    });

    it('lets the row grow in height instead of squeezing the title', () => {
      narrow();
      const row = screen.getByRole('listitem');
      expect(row.className).toContain('min-h-12');
      expect(row.className).not.toMatch(/(^|\s)h-12(\s|$)/);
    });

    it('still opens the editor from the title', async () => {
      narrow();
      await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
      expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    });
  });
});

describe('TodoRow reminder', () => {
  const linked = reminder({
    id: 'r1',
    target: { kind: 'todo', id: 't1' },
    date: '2026-12-17',
    time: '09:00',
  });

  function setupWithReminder(existing?: Reminder) {
    void i18n.changeLanguage('en');
    const onSave = vi.fn(() => Promise.resolve(true));
    render(
      <ul>
        <TodoRow
          todo={todo}
          reminder={existing}
          now={now}
          onToggle={() => {}}
          onDelete={() => {}}
          onSave={onSave}
        />
      </ul>,
    );
    return onSave;
  }

  it('shows when the reminder is set, for everyone, not only by color', () => {
    setupWithReminder(linked);
    expect(screen.getByText('Reminder Tomorrow 9:00 AM')).toBeInTheDocument();
  });

  it('shows no reminder when there is none, or when the todo is done', () => {
    setupWithReminder();
    expect(screen.queryByText(/^Reminder /)).toBeNull();
  });

  it('adds a reminder from the form and hands it back with the todo', async () => {
    const onSave = setupWithReminder();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a reminder' }));
    // It starts from the due date and time of the todo.
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-12-20');
    expect(screen.getByLabelText('Reminder time')).toHaveValue('09:00');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: 'Call vendor' }), {
      date: '2026-12-20',
      time: '09:00',
      repeat: 'none',
      repeatDays: 0,
    });
  });

  it('opens with the reminder it has, and removing it hands back null', async () => {
    const onSave = setupWithReminder(linked);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    expect(screen.getByLabelText('Reminder date')).toHaveValue('2026-12-17');
    await userEvent.click(screen.getByRole('button', { name: 'Remove reminder' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith(expect.anything(), null);
  });

  it('cannot be saved with a weekly repeat that has no day', async () => {
    setupWithReminder(linked);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Call vendor' }));
    await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'weekly');
    await userEvent.click(screen.getByRole('button', { name: 'Thursday' })); // the chosen day off
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(() => Promise.resolve()) }));

describe('TodoRow links', () => {
  const linked: Todo = {
    ...todo,
    title: 'Read https://pewit.app/docs today',
    notes: 'and www.example.com',
  };

  function renderLinked(onToggle = vi.fn()) {
    void i18n.changeLanguage('en');
    render(
      <ul>
        <TodoRow
          todo={linked}
          now={now}
          onToggle={() => {}}
          onDelete={() => {}}
          onSave={() => Promise.resolve(true)}
          selection={{ selected: false, onToggle }}
        />
      </ul>,
    );
    return onToggle;
  }

  it('opens a link on Cmd+click, selects elsewhere, and edits on a plain click', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const onToggle = renderLinked();
    const link = screen.getByText('https://pewit.app/docs');
    expect(link).toHaveAttribute('data-href', 'https://pewit.app/docs');

    const user = userEvent.setup();
    await user.keyboard('{Meta>}');
    await user.click(link);
    expect(invoke).toHaveBeenCalledWith('open_link', { link: 'https://pewit.app/docs' });
    expect(onToggle).not.toHaveBeenCalled();
    await user.click(screen.getByText('today', { exact: false }));
    expect(onToggle).toHaveBeenCalledWith(false);
    await user.keyboard('{/Meta}');

    await user.click(link);
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
  });

  it('lists the links of the title and notes in the menu, for the keyboard', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    renderLinked();
    const user = userEvent.setup();
    // Tab to the row: its actions are made when the focus reaches it.
    await user.tab();
    await user.click(screen.getByRole('button', { name: /More for/ }));
    await user.click(screen.getByRole('menuitem', { name: /Open link…/ }));
    await user.click(screen.getByRole('menuitem', { name: 'example.com' }));
    expect(invoke).toHaveBeenCalledWith('open_link', { link: 'https://www.example.com/' });
  });
});

describe('TodoRow focus (D-138)', () => {
  const row = (focus?: (todo: { id: string; title: string }) => void) =>
    render(
      <FocusTodoContext.Provider value={focus}>
        <TodoRow
          todo={todo}
          now={now}
          onToggle={() => {}}
          onDelete={() => {}}
          onSave={() => Promise.resolve(true)}
        />
      </FocusTodoContext.Provider>,
    );
  const openMenu = async () => {
    await userEvent.hover(screen.getByRole('button', { name: /^Edit/ }));
    await userEvent.click(screen.getByRole('button', { name: /^More for/ }));
  };

  it('offers "Focus on this" only where a panel can show the timer', async () => {
    await i18n.changeLanguage('en');
    const focus = vi.fn();
    const first = row(focus);
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Focus on this/ }));
    expect(focus).toHaveBeenCalledWith({ id: todo.id, title: todo.title });
    first.unmount();

    row();
    await openMenu();
    expect(screen.queryByRole('menuitem', { name: /Focus on this/ })).not.toBeInTheDocument();
  });
});
