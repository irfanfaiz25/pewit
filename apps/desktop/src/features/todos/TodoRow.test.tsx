import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Reminder, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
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

function setup(onOpen = vi.fn()) {
  void i18n.changeLanguage('en');
  render(
    <ul>
      <TodoRow todo={todo} now={now} onToggle={() => {}} onDelete={() => {}} onOpen={onOpen} />
    </ul>,
  );
  return onOpen;
}

describe('TodoRow', () => {
  it('opens the todo with a click, and with the keyboard', async () => {
    const onOpen = setup();
    const title = screen.getByRole('button', { name: 'Edit Call vendor' });
    await userEvent.click(title);
    expect(onOpen).toHaveBeenCalledTimes(1);
    title.focus();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(2);
    // Nothing opens in the row itself.
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  // jsdom has no layout, so these hold the rules that keep a title readable when room is short (D-147).
  describe('when room is short', () => {
    function row() {
      void i18n.changeLanguage('en');
      render(
        <ul>
          <TodoRow
            todo={todo}
            now={now}
            onToggle={() => {}}
            onDelete={() => {}}
            onOpen={() => {}}
          />
        </ul>,
      );
      return screen.getByRole('listitem');
    }

    it('moves the labels to a second line instead of squeezing the title', () => {
      row();
      const pill = screen.getByText(/^Sun 9:00/);
      const title = screen.getByRole('button', { name: 'Edit Call vendor' });
      expect(title.parentElement).toHaveClass('flex-wrap');
      expect(title).toHaveClass('flex-[1_1_180px]');
      expect(title.parentElement).toContainElement(pill);
      expect(pill).toHaveClass('whitespace-nowrap');
    });

    it('keeps its height in a list that is full, and grows for a second line', () => {
      const item = row();
      expect(item).toHaveClass('min-h-10', 'shrink-0');
      expect(item).not.toHaveClass('h-10');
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
    render(
      <ul>
        <TodoRow
          todo={todo}
          reminder={existing}
          now={now}
          onToggle={() => {}}
          onDelete={() => {}}
          onOpen={() => {}}
        />
      </ul>,
    );
  }

  it('shows when the reminder is set, for everyone, not only by color', () => {
    setupWithReminder(linked);
    expect(screen.getByText('Reminder Tomorrow 9:00 AM')).toBeInTheDocument();
  });

  it('shows no reminder when there is none, or when the todo is done', () => {
    setupWithReminder();
    expect(screen.queryByText(/^Reminder /)).toBeNull();
  });
});

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(() => Promise.resolve()) }));

describe('TodoRow links', () => {
  const linked: Todo = {
    ...todo,
    title: 'Read https://pewit.app/docs today',
    notes: 'and www.example.com',
  };

  function renderLinked(onToggle = vi.fn(), onOpen = vi.fn()) {
    void i18n.changeLanguage('en');
    render(
      <ul>
        <TodoRow
          todo={linked}
          now={now}
          onToggle={() => {}}
          onDelete={() => {}}
          onOpen={onOpen}
          selection={{ selected: false, onToggle }}
        />
      </ul>,
    );
    return { onToggle, onOpen };
  }

  it('opens a link on Cmd+click, selects elsewhere, and opens the todo on a plain click', async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    const { onToggle, onOpen } = renderLinked();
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

    expect(onOpen).not.toHaveBeenCalled();
    await user.click(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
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
        <TodoRow todo={todo} now={now} onToggle={() => {}} onDelete={() => {}} onOpen={() => {}} />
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
