import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { fakeReminders } from '@/features/reminders/testing';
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
    lastDeleted: null,
    move,
    postpone,
    carryOver,
    setDone: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    undoDelete: vi.fn(),
    quickAdd: vi.fn(),
    selectView: vi.fn(),
  } as unknown as Workspace;
  const api = {
    todosParse: vi.fn(() =>
      Promise.resolve({ title: '', dueDate: null, dueTime: null, remind: true }),
    ),
    remindersParse: vi.fn(() => Promise.resolve({ kind: 'not_a_reminder' })),
  };
  render(
    <TodoSection
      workspace={workspace}
      reminders={fakeReminders()}
      api={api as unknown as DataApi}
      now={{ date: '2026-12-16', time: '08:00' }}
    />,
  );
  return { move, workspace, postpone, carryOver };
}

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

  it('dragging a todo onto another moves it there', () => {
    const { move, workspace } = setup();
    const rows = screen.getAllByRole('listitem').filter((row) => row.draggable);
    const [a, , c] = rows;
    if (!a || !c) throw new Error('expected rows');
    fireEvent.dragStart(a);
    fireEvent.dragOver(c);
    fireEvent.drop(c);
    expect(move).toHaveBeenCalledWith(workspace.todos[0], 'c');
  });

  it('shows where the dragged todo would land, and clears it when the drag ends', () => {
    setup();
    const [a, b, c] = screen.getAllByRole('listitem').filter((row) => row.draggable);
    if (!a || !b || !c) throw new Error('expected rows');
    fireEvent.dragStart(a);
    fireEvent.dragOver(c);
    expect(c).toHaveAttribute('data-drop-edge', 'after');
    expect(b).not.toHaveAttribute('data-drop-edge');
    fireEvent.dragEnd(a);
    expect(c).not.toHaveAttribute('data-drop-edge');

    fireEvent.dragStart(c);
    fireEvent.dragOver(a);
    expect(a).toHaveAttribute('data-drop-edge', 'before');
    fireEvent.dragEnd(c);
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
    expect(screen.queryAllByRole('listitem').some((row) => row.draggable)).toBe(false);
    screen.getByRole('button', { name: 'Edit a' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(other.move).not.toHaveBeenCalled();
  });
});

describe('TodoSection done todos', () => {
  it('are not draggable', () => {
    setup('open', [item('a'), item('b', 100)]);
    const rows = screen.getAllByRole('listitem').filter((row) => row.draggable);
    expect(rows).toHaveLength(1);
  });
});

describe('TodoSection postponing', () => {
  it('the row button and Alt+ArrowRight push a todo to tomorrow, Alt+Shift next Monday', async () => {
    const { postpone, workspace } = setup();
    await userEvent.click(screen.getByRole('button', { name: /Move “a” to tomorrow/ }));
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[0], 'tomorrow');

    screen.getByRole('button', { name: 'Edit b' }).focus();
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[1], 'tomorrow');
    await userEvent.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}');
    expect(postpone).toHaveBeenLastCalledWith(workspace.todos[1], 'next_week');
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
