import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { fakeReminders } from '@/features/reminders/testing';
import { LIST_PAGE } from './pagedList';
import { TodoSection } from './TodoSection';
import type { TodoListView } from './todoListing';
import type { Workspace } from './useWorkspace';

const item = (id: string, doneAt: number | null = null): Todo => ({
  id,
  spaceId: 's',
  title: id,
  notes: '',
  doneAt,
  dueDate: null,
  dueTime: null,
  upNext: false,
  blocked: false,
  starred: false,
  seriesId: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
});

function setup(
  view: TodoListView = 'open',
  todos = [item('a'), item('b'), item('c')],
  overdue = 0,
  extra: Partial<Workspace> = {},
  reveal?: (index: number, node: ReactNode) => ReactNode,
) {
  void i18n.changeLanguage('en');
  const move = vi.fn();
  const postpone = vi.fn();
  const carryOver = vi.fn(() => Promise.resolve(overdue));
  const workspace = {
    todos,
    counts: { today: 0, overdue, upcoming: 0, open: todos.length, done: 0 },
    view,
    loading: false,
    error: null,
    lastUndo: null,
    sort: 'manual',
    starredOnly: false,
    stepCounts: new Map(),
    repeatBadges: new Map(),
    skip: vi.fn(),
    stepsToTasks: vi.fn(() => Promise.resolve(true)),
    spaces: [
      {
        id: 's',
        name: 'Work',
        color: 'sage',
        position: 1,
        archived: false,
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'h',
        name: 'Home',
        color: 'sky',
        position: 2,
        archived: false,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
    move,
    postpone,
    carryOver,
    setDone: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    undo: vi.fn(),
    bulk: vi.fn(() => Promise.resolve(true)),
    duplicate: vi.fn(() => Promise.resolve(null)),
    setFlag: vi.fn(),
    setSort: vi.fn(),
    setStarredOnly: vi.fn(),
    quickAdd: vi.fn(),
    selectView: vi.fn(),
    ...extra,
  } as unknown as Workspace;
  const api = {
    todosParse: vi.fn(() =>
      Promise.resolve({ title: '', dueDate: null, dueTime: null, remind: true }),
    ),
    remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
    stepsList: vi.fn(() =>
      Promise.resolve([
        {
          id: 'st',
          todoId: 'a',
          title: 'only step',
          doneAt: null,
          position: 1024,
          createdAt: 0,
          updatedAt: 0,
        },
      ]),
    ),
    stepsSetDone: vi.fn(() => Promise.resolve({})),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
  render(
    <TodoSection
      workspace={workspace}
      reminders={fakeReminders()}
      api={api as unknown as DataApi}
      now={{ date: '2026-12-16', time: '08:00' }}
      reveal={reveal}
    />,
  );
  return { move, workspace, postpone, carryOver };
}

/** The rows a pointer can drag. */
const movable = () => [...document.querySelectorAll('[data-movable]')];

describe('TodoSection reordering', () => {
  it('Alt+ArrowDown moves a todo after the next one and announces it', async () => {
    const { move, workspace } = setup();
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(move).toHaveBeenCalledWith(workspace.todos[0], 'b');
    expect(await screen.findByText('Moved a to 2 of 3')).toBeInTheDocument();
  });

  it('Alt+ArrowUp on the first todo does nothing', async () => {
    const { move } = setup();
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(move).not.toHaveBeenCalled();
  });

  it('keeps focus on the moved todo', async () => {
    setup();
    const button = screen.getByRole('button', { name: 'Edit c' });
    button.focus();
    await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
    await waitFor(() => expect(button).toHaveFocus());
  });

  /** Rows of 40 px under each other, as jsdom has no layout. */
  const layRows = () => {
    const rows = [...document.querySelectorAll<HTMLElement>('ul li')];
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new DOMRect(0, index * 40, 300, 40);
    });
    return rows;
  };
  const drag = (row: HTMLElement | undefined, by: number) => {
    if (!row) throw new Error('expected a row');
    const title = row.querySelector('[data-todo-title]') as HTMLElement;
    fireEvent.pointerDown(title, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 100 + by, pointerId: 1 });
    return title;
  };
  const release = () => fireEvent.pointerUp(window, { pointerId: 1 });

  it('dragging a row makes the others step aside, and dropping it moves the todo', async () => {
    const { move, workspace } = setup();
    const rows = layRows();
    drag(rows[0], 70);
    expect(rows.map((row) => row.style.transform)).toEqual([
      'translateY(70px)',
      'translateY(-40px)',
      'translateY(-40px)',
    ]);
    release();
    await waitFor(() => expect(move).toHaveBeenCalledWith(workspace.todos[0], 'c'));
    expect(rows.map((row) => row.style.transform)).toEqual(['', '', '']);
    expect(await screen.findByText('Moved a to 3 of 3')).toBeInTheDocument();
  });

  it('works where the panel wraps every row to animate it in, as the notch does', async () => {
    const { move, workspace } = setup('open', undefined, 0, {}, (_index, node) => (
      <div>{node}</div>
    ));
    drag(layRows()[0], 70);
    release();
    await waitFor(() => expect(move).toHaveBeenCalledWith(workspace.todos[0], 'c'));
  });

  it('a drag to the top puts the todo first', async () => {
    const { move, workspace } = setup();
    drag(layRows()[2], -75);
    release();
    await waitFor(() => expect(move).toHaveBeenCalledWith(workspace.todos[2], null));
  });

  it('a press that hardly moves is a click, and the end of a drag is not', async () => {
    const { move } = setup();
    const rows = layRows();
    const title = drag(rows[0], 70);
    release();
    fireEvent.click(title);
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
    await waitFor(() => expect(move).toHaveBeenCalledTimes(1));

    drag(rows[1], 2);
    expect(rows[1]).not.toHaveAttribute('data-dragging');
    release();
    await userEvent.click(screen.getByRole('button', { name: 'Edit b' }));
    expect(screen.queryByRole('button', { name: 'Edit b' })).toBeNull();
    expect(move).toHaveBeenCalledTimes(1);
  });

  it('Esc puts the row back and keeps the panel open', () => {
    const { move } = setup();
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const rows = layRows();
    drag(rows[0], 70);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    window.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
    expect(rows.map((row) => row.style.transform)).toEqual(['', '', '']);
    release();
    expect(move).not.toHaveBeenCalled();
  });

  it('does not start on a checkbox, or with a key that selects', () => {
    setup();
    const rows = layRows();
    const box = screen.getAllByRole('checkbox')[0] as HTMLElement;
    fireEvent.pointerDown(box, { clientX: 5, clientY: 5, button: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 5, clientY: 90, pointerId: 1 });
    expect(rows[0]).not.toHaveAttribute('data-dragging');
    release();
  });

  it('marks the moved todo as landed for a moment', async () => {
    setup();
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    const row = screen.getByRole('button', { name: 'Edit a' }).closest('li');
    expect(row).toHaveAttribute('data-landed');
    await waitFor(() => expect(row).not.toHaveAttribute('data-landed'));
  });

  it('cannot be reordered in the other views, or for done todos', async () => {
    const other = setup('today');
    expect(movable().length > 0).toBe(false);
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(other.move).not.toHaveBeenCalled();
  });
});

describe('TodoSection done todos', () => {
  it('are not draggable', () => {
    setup('open', [item('a'), item('b', 100)]);
    expect(movable()).toHaveLength(1);
  });
});

describe('TodoSection postponing', () => {
  it('the row button and Alt+ArrowRight push a todo to tomorrow, Alt+Shift next Monday', async () => {
    const { postpone, workspace } = setup();
    // The row's actions are made when the pointer first reaches it.
    await userEvent.hover(screen.getByRole('button', { name: 'Edit a' }));
    await userEvent.click(screen.getByRole('button', { name: /Move “a” to tomorrow/ }));
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[0], 'tomorrow');

    screen.getByRole('button', { name: 'Edit b' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[1], 'tomorrow');
    await userEvent.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[1], 'next_week');
  });

  it('Alt+ArrowLeft and the menu bring a todo that is not due today to today', async () => {
    const { postpone, workspace } = setup();
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[0], 'today');

    await userEvent.hover(screen.getByRole('button', { name: 'Edit b' }));
    await userEvent.click(screen.getAllByRole('button', { name: /^More for/ })[1] as HTMLElement);
    await userEvent.click(screen.getByRole('menuitem', { name: /Move to today/ }));
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[1], 'today');
  });

  it('offers to move the overdue todos to today, and says how many moved', async () => {
    const { carryOver } = setup('today', [item('a')], 3);
    expect(screen.getByText('3 todos are overdue')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move to today' }));
    expect(carryOver).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Moved 3 todos to today')).toBeInTheDocument();
  });

  it('shows no offer when nothing is overdue or in the Upcoming and Done views', () => {
    setup('open', [item('a')], 0);
    expect(screen.queryByRole('button', { name: 'Move to today' })).toBeNull();
    document.body.innerHTML = '';
    setup('upcoming', [item('a')], 2);
    expect(screen.queryByRole('button', { name: 'Move to today' })).toBeNull();
  });
});

describe('TodoSection by time', () => {
  const due = (id: string, dueDate: string, dueTime: string | null = null): Todo => ({
    ...item(id),
    dueDate,
    dueTime,
  });
  const byTime = [
    due('late', '2026-12-15'),
    due('early', '2026-12-16', '07:30'),
    due('next', '2026-12-16', '09:00'),
    item('some day'),
  ];
  const rows = () =>
    screen.getAllByRole('listitem').map((row) => row.textContent?.replace(/\s/g, ' '));

  it('puts the now line between what is late and what comes, with the offer on it', async () => {
    const { carryOver } = setup('open', byTime, 1, { sort: 'due' });
    expect(rows()).toEqual([
      expect.stringMatching(/^Yesterday.*late/),
      expect.stringMatching(/^7:30 AM.*early/),
      expect.stringMatching(/^Now, 8:00 AM/),
      expect.stringMatching(/^9:00 AM.*next/),
      expect.stringMatching(/^Anytime.*some day/),
    ]);
    // The line says it, so the bar above the list does not.
    expect(screen.queryByText('1 todo is overdue')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Move to today' }));
    expect(carryOver).toHaveBeenCalledTimes(1);
  });

  it('has no now line in another order, where the bar makes the offer', () => {
    setup('open', byTime, 1, { sort: 'alphabetical' });
    expect(screen.queryByText('Now, 8:00 AM')).toBeNull();
    expect(screen.getByText('1 todo is overdue')).toBeInTheDocument();
  });
});

describe('TodoSection managing todos', () => {
  it('can be reordered in any sort, but not while filtered', async () => {
    const sorted = setup('open', undefined, 0, { sort: 'alphabetical' });
    expect(movable()).toHaveLength(3);
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(sorted.move).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '';

    const { move } = setup('open', undefined, 0, { starredOnly: true });
    expect(movable().length > 0).toBe(false);
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(move).not.toHaveBeenCalled();
  });

  it('S stars, ⌘D duplicates and ⌫ deletes the focused todo', async () => {
    const { workspace } = setup();
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('s');
    expect(workspace.setFlag).toHaveBeenCalledWith(workspace.todos[0], 'starred', true);
    await userEvent.keyboard('{Meta>}d{/Meta}');
    expect(workspace.duplicate).toHaveBeenCalledWith(workspace.todos[0]);
    await userEvent.keyboard('{Backspace}');
    expect(workspace.remove).toHaveBeenCalledWith(workspace.todos[0]);
  });

  it('M opens the row menu on its Spaces, and picking one moves the todo', async () => {
    const { workspace } = setup();
    screen.getByRole('button', { name: 'Edit b' }).focus();
    await userEvent.keyboard('m');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Home' }));
    expect(workspace.bulk).toHaveBeenCalledWith([workspace.todos[1]], {
      kind: 'move',
      spaceId: 'h',
    });
  });

  it('the row menu stars, duplicates and deletes', async () => {
    const { workspace } = setup();
    await userEvent.hover(screen.getByRole('button', { name: 'Edit c' }));
    await userEvent.click(screen.getByRole('button', { name: 'More for “c”' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(workspace.duplicate).toHaveBeenCalledWith(workspace.todos[2]);
    await userEvent.click(screen.getByRole('button', { name: 'More for “c”' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(workspace.remove).toHaveBeenCalledWith(workspace.todos[2]);
  });

  it('⌘-click and ⇧-click select, the bar acts on all of them at once, Esc clears', async () => {
    const { workspace } = setup();
    const user = userEvent.setup();
    await user.keyboard('{Meta>}');
    await user.click(screen.getByRole('button', { name: 'Edit a' }));
    await user.keyboard('{/Meta}');
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Edit c' }));
    await user.keyboard('{/Shift}');
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Complete' }));
    expect(workspace.bulk).toHaveBeenCalledWith(workspace.todos, { kind: 'done', done: true });
    expect(screen.queryByText('3 selected')).toBeNull();

    screen.getByRole('button', { name: 'Edit b' }).focus();
    await user.keyboard('{Meta>}a{/Meta}');
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('3 selected')).toBeNull();
  });

  it('leaves ⌘A to the text while a todo is being edited (U-027)', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Edit b' }));
    const fields = screen.getAllByRole('textbox');
    expect(fields.length).toBeGreaterThan(1);
    for (const field of fields) {
      // `false` when something took the key, so the field would not select its text.
      expect(fireEvent.keyDown(field, { key: 'a', metaKey: true })).toBe(true);
    }
    expect(screen.queryByText('3 selected')).toBeNull();
  });

  it('shows one undo for the last change, however many todos it touched', async () => {
    const undo = vi.fn();
    setup('open', undefined, 0, {
      lastUndo: { kind: 'moved', count: 2, title: 'a', spaceId: 'h', revert: vi.fn() },
      undo,
    });
    expect(screen.getByText('2 todos moved to Home')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledTimes(1);
  });
});

describe('TodoSection completed todos', () => {
  it('⌘⇧H and the menu hide them, and the footer brings them back', async () => {
    const setDoneHidden = vi.fn();
    setup('open', [item('a')], 0, { doneHidden: true, completedCount: 2, setDoneHidden });
    await userEvent.click(screen.getByRole('button', { name: '2 completed · Show' }));
    expect(setDoneHidden).toHaveBeenLastCalledWith(false);

    fireEvent.keyDown(window, { key: 'H', metaKey: true, shiftKey: true });
    expect(setDoneHidden).toHaveBeenLastCalledWith(false);

    await userEvent.click(screen.getByRole('button', { name: 'Sort and filter' }));
    const show = screen.getByRole('menuitemcheckbox', { name: /Show completed/ });
    expect(show).toHaveAttribute('aria-checked', 'false');
  });

  it('says all is done when only hidden completed todos are left', () => {
    setup('today', [], 0, { doneHidden: true, completedCount: 1, setDoneHidden: vi.fn() });
    expect(screen.getByText('All done here. Completed todos are hidden.')).toBeInTheDocument();
  });

  it('offers nothing to hide in the Done view', async () => {
    const setDoneHidden = vi.fn();
    setup('done', [item('a', 1)], 0, { doneHidden: false, completedCount: 0, setDoneHidden });
    fireEvent.keyDown(window, { key: 'h', metaKey: true, shiftKey: true });
    expect(setDoneHidden).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Sort and filter' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: /Show completed/ })).toBeNull();
  });
});

describe('TodoSection steps', () => {
  it('shows "2/3" on a row with steps', () => {
    setup('open', [item('a'), item('b')], 0, {
      stepCounts: new Map([['a', { todoId: 'a', done: 2, total: 3 }]]),
    });
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(screen.getByText('2 of 3 steps done')).toBeInTheDocument();
    expect(screen.queryAllByText(/\/\d/)).toHaveLength(1);
  });

  it('ticking the last step offers to complete the todo, in a toast', async () => {
    const { workspace } = setup('open', [item('a')]);
    await userEvent.click(screen.getByRole('button', { name: 'Edit a' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'only step' }));
    expect(
      await screen.findByText('All steps of “a” are done. Complete it too?'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(workspace.setDone).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), true);
    expect(screen.queryByText(/Complete it too/)).toBeNull();
  });
});

describe('TodoSection with a long list', () => {
  it('mounts a page of rows and the rest from the end of the list', async () => {
    setup(
      'open',
      Array.from({ length: LIST_PAGE + 5 }, (_, n) => item(`Task ${n}`)),
    );
    expect(screen.getAllByRole('button', { name: /^Edit Task/ })).toHaveLength(LIST_PAGE);
    await userEvent.click(screen.getByRole('button', { name: 'Show 5 more todos' }));
    expect(screen.getAllByRole('button', { name: /^Edit Task/ })).toHaveLength(LIST_PAGE + 5);
    expect(screen.queryByRole('button', { name: /more todos/ })).toBeNull();
  });
});
