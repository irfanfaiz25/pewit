import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Todo } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { TodoSection } from './TodoSection';
import type { TodoListView, Workspace } from './useWorkspace';

const item = (id: string, doneAt: number | null = null): Todo => ({
  id,
  spaceId: 's',
  title: id,
  notes: '',
  doneAt,
  dueDate: null,
  dueTime: null,
  position: 1,
  createdAt: 0,
  updatedAt: 0,
});

function setup(view: TodoListView = 'open', todos = [item('a'), item('b'), item('c')]) {
  void i18n.changeLanguage('en');
  const move = vi.fn();
  const workspace = {
    todos,
    counts: { today: 0, upcoming: 0, open: todos.length, done: 0 },
    view,
    loading: false,
    error: null,
    lastDeleted: null,
    move,
    setDone: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    undoDelete: vi.fn(),
    quickAdd: vi.fn(),
    selectView: vi.fn(),
  } as unknown as Workspace;
  const api = {
    todosParse: vi.fn(() => Promise.resolve({ title: '', dueDate: null, dueTime: null })),
  };
  render(
    <TodoSection
      workspace={workspace}
      api={api as unknown as DataApi}
      now={{ date: '2026-12-16', time: '08:00' }}
    />,
  );
  return { move, workspace };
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
