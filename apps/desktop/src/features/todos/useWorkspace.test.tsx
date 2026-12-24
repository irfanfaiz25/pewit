import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Space, Todo } from '@/lib/ipc/data';
import { useWorkspace } from './useWorkspace';

const space = (id: string): Space => ({
  id,
  name: id,
  color: 'sage',
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
});

const todo = (id: string, spaceId: string): Todo => ({
  id,
  spaceId,
  title: id,
  notes: '',
  doneAt: null,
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

function fakeApi(overrides: Partial<DataApi> = {}) {
  let emit: () => void = () => {};
  const api = {
    spacesList: vi.fn(() => Promise.resolve([space('a'), space('b')])),
    todosList: vi.fn(({ spaceId }: { spaceId?: string }) =>
      Promise.resolve([todo(`todo-${spaceId}`, spaceId ?? '')]),
    ),
    todosCounts: vi.fn(() => Promise.resolve({ today: 1, upcoming: 0, open: 1, done: 0 })),
    todosQuickAdd: vi.fn(() => Promise.resolve(todo('new', 'a'))),
    todosSetDone: vi.fn(() => Promise.resolve(todo('x', 'a'))),
    todosDelete: vi.fn(() => Promise.resolve(todo('x', 'a'))),
    todosRestore: vi.fn(() => Promise.resolve(todo('x', 'a'))),
    todosSortsGet: vi.fn(() => Promise.resolve({})),
    todosSortSet: vi.fn(() => Promise.resolve()),
    todosDoneHiddenGet: vi.fn(() => Promise.resolve([])),
    stepsCounts: vi.fn(() => Promise.resolve([])),
    seriesBadges: vi.fn(() => Promise.resolve([])),
    todosDoneHiddenSet: vi.fn(() => Promise.resolve()),
    todosBulk: vi.fn(() => Promise.resolve([] as Todo[])),
    todosDuplicate: vi.fn(() => Promise.resolve(todo('copy', 'a'))),
    onChanged: vi.fn((callback: () => void) => {
      emit = callback;
      return Promise.resolve(() => {});
    }),
    ...overrides,
  } as unknown as DataApi;
  return { api, emit: () => emit() };
}

describe('useWorkspace', () => {
  it('loads the first Space with its todos and counts', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.activeSpace?.id).toBe('a');
    expect(result.current.todos.map((item) => item.id)).toEqual(['todo-a']);
    expect(result.current.counts?.open).toBe(1);
  });

  it('switches to another Space and loads its todos', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.selectSpace('b'));
    await waitFor(() => expect(result.current.activeSpace?.id).toBe('b'));
    await waitFor(() => expect(result.current.todos[0]?.id).toBe('todo-b'));
  });

  it('reloads when another window changes something', async () => {
    const { api, emit } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = vi.mocked(api.spacesList).mock.calls.length;

    emit();
    await waitFor(() =>
      expect(vi.mocked(api.spacesList).mock.calls.length).toBeGreaterThan(before),
    );
  });

  it('quick add sends the line to the active Space and reports success', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let ok = false;
    await act(async () => {
      ok = await result.current.quickAdd('call vendor tomorrow');
    });
    expect(ok).toBe(true);
    expect(api.todosQuickAdd).toHaveBeenCalledWith('a', 'call vendor tomorrow', undefined);
  });

  it('keeps the error and returns false when quick add fails', async () => {
    const { api } = fakeApi({
      todosQuickAdd: vi.fn(() =>
        Promise.reject({ code: 'invalid', field: 'title', reason: 'empty' }),
      ),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));

    let ok = true;
    await act(async () => {
      ok = await result.current.quickAdd('x');
    });
    expect(ok).toBe(false);
    expect(result.current.error).toEqual({ code: 'invalid', field: 'title', reason: 'empty' });
  });

  it('skips one occurrence of a repeat with an undo that brings it back', async () => {
    const { api } = fakeApi({
      todosSkip: vi.fn(() =>
        Promise.resolve({ skipped: todo('todo-a', 'a'), next: todo('next', 'a') }),
      ),
      todosUnskip: vi.fn(() => Promise.resolve(todo('todo-a', 'a'))),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    act(() => result.current.skip(item));
    expect(result.current.todos).toHaveLength(0);
    await waitFor(() => expect(result.current.lastUndo?.kind).toBe('skipped'));

    act(() => result.current.undo());
    expect(api.todosUnskip).toHaveBeenCalledWith('todo-a', 'next');
  });

  it('saves a repeat edit for the next ones too, then the new rule', async () => {
    const { api } = fakeApi({
      todosUpdate: vi.fn(() => Promise.resolve(todo('x', 'a'))),
      todosUpdateSeries: vi.fn(() => Promise.resolve(todo('x', 'a'))),
      todosSetRepeat: vi.fn(() => Promise.resolve(todo('x', 'a'))),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    const fields = { title: 'New', notes: '', dueDate: '2026-12-21', dueTime: '' };
    await act(async () => {
      await result.current.update(item, { ...fields, scope: 'series', repeat: null });
    });
    expect(api.todosUpdateSeries).toHaveBeenCalledWith(
      item.id,
      expect.objectContaining({ title: 'New' }),
    );
    expect(api.todosUpdate).not.toHaveBeenCalled();
    expect(api.todosSetRepeat).toHaveBeenCalledWith(item.id, null);

    await act(async () => {
      await result.current.update(item, { ...fields, scope: 'one' });
    });
    expect(api.todosUpdate).toHaveBeenCalledTimes(1);
    expect(api.todosSetRepeat).toHaveBeenCalledTimes(1);
  });

  it('deletes with an undo offer that restores the todo', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    act(() => result.current.remove(item));
    expect(result.current.todos).toHaveLength(0);
    await waitFor(() => expect(result.current.lastUndo?.kind).toBe('deleted'));
    expect(result.current.lastUndo?.title).toBe(item.title);

    act(() => result.current.undo());
    expect(api.todosRestore).toHaveBeenCalledWith(item.id);
    expect(result.current.lastUndo).toBeNull();
  });

  it('moves todos to another Space with one undo that puts them back where they stood', async () => {
    const before = { ...todo('todo-a', 'a'), position: 7 };
    const { api } = fakeApi({ todosBulk: vi.fn(() => Promise.resolve([before])) });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    await act(async () => {
      await result.current.bulk([item], { kind: 'move', spaceId: 'b' });
    });
    expect(api.todosBulk).toHaveBeenCalledWith({ action: 'move', ids: ['todo-a'], spaceId: 'b' });
    expect(result.current.todos).toHaveLength(0);
    expect(result.current.lastUndo).toMatchObject({ kind: 'moved', count: 1, spaceId: 'b' });

    act(() => result.current.undo());
    expect(api.todosBulk).toHaveBeenLastCalledWith({
      action: 'place',
      places: [{ id: 'todo-a', spaceId: 'a', position: 7 }],
    });
  });

  it('undoes a bulk completion for exactly the todos it changed', async () => {
    const { api } = fakeApi({
      todosBulk: vi.fn(() => Promise.resolve([todo('todo-a', 'a')])),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    await act(async () => {
      await result.current.bulk([item], { kind: 'done', done: true });
    });
    expect(result.current.todos[0]?.doneAt).not.toBeNull();
    act(() => result.current.undo());
    expect(api.todosBulk).toHaveBeenLastCalledWith({
      action: 'setDone',
      ids: ['todo-a'],
      done: false,
    });
  });

  it('makes the tasks of a paste in the active Space, with one undo that deletes them all', async () => {
    const made = [todo('p1', 'a'), todo('p2', 'a')];
    const { api } = fakeApi({ todosCreateMany: vi.fn(() => Promise.resolve(made)) });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.activeSpace?.id).toBe('a'));

    let saved = false;
    await act(async () => {
      saved = await result.current.addMany([
        { text: 'one', steps: [] },
        { text: 'two', steps: [] },
      ]);
    });
    expect(saved).toBe(true);
    expect(api.todosCreateMany).toHaveBeenCalledWith(
      'a',
      [
        { text: 'one', steps: [] },
        { text: 'two', steps: [] },
      ],
      undefined,
    );
    expect(result.current.lastUndo).toMatchObject({ kind: 'added', count: 2 });

    act(() => result.current.undo());
    expect(api.todosBulk).toHaveBeenLastCalledWith({ action: 'delete', ids: ['p1', 'p2'] });
  });

  it('reads the step counts of the Space with its todos', async () => {
    const { api } = fakeApi({
      stepsCounts: vi.fn(() => Promise.resolve([{ todoId: 'todo-a', done: 1, total: 2 }])),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.stepCounts.get('todo-a')?.total).toBe(2));
    expect(api.stepsCounts).toHaveBeenCalledWith('a');
  });

  it('turns steps into todos with one undo that deletes them and puts the steps back', async () => {
    const made = [todo('n1', 'a')];
    const { api } = fakeApi({
      stepsToTasks: vi.fn(() => Promise.resolve(made)),
      stepsRestore: vi.fn(() => Promise.resolve([])),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.activeSpace?.id).toBe('a'));
    const step = {
      id: 's1',
      todoId: 'todo-a',
      title: 'write notes',
      doneAt: null,
      position: 1024,
      createdAt: 0,
      updatedAt: 0,
    };
    await act(async () => {
      await result.current.stepsToTasks([step]);
    });
    expect(api.stepsToTasks).toHaveBeenCalledWith(['s1']);
    expect(result.current.lastUndo).toMatchObject({ kind: 'added', count: 1 });

    await act(async () => {
      result.current.undo();
      await Promise.resolve();
    });
    await waitFor(() => expect(api.stepsRestore).toHaveBeenCalledWith([step]));
    expect(api.todosBulk).toHaveBeenCalledWith({ action: 'delete', ids: ['n1'] });
  });

  it('hides the completed todos of a view, remembered per view', async () => {
    const list = [todo('a', 'a'), { ...todo('b', 'a'), doneAt: Date.now() }];
    const { api } = fakeApi({
      todosList: vi.fn(() => Promise.resolve(list)),
      todosDoneHiddenGet: vi.fn(() => Promise.resolve(['open'])),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.doneHidden).toBe(true));
    await waitFor(() => expect(result.current.completedCount).toBe(1));
    expect(result.current.todos.map((item) => item.id)).toEqual(['a']);

    act(() => result.current.setDoneHidden(false));
    expect(api.todosDoneHiddenSet).toHaveBeenCalledWith('open', false);
    expect(result.current.todos.map((item) => item.id)).toEqual(['a', 'b']);

    // The Done view is nothing but completed todos, so it never hides them.
    act(() => result.current.selectView('done'));
    await waitFor(() => expect(result.current.view).toBe('done'));
    act(() => result.current.setDoneHidden(true));
    expect(result.current.doneHidden).toBe(false);
    expect(api.todosDoneHiddenSet).toHaveBeenCalledTimes(1);
  });

  it('remembers the sort of the Space and view, and filters to the starred todos', async () => {
    const list = [
      { ...todo('b', 'a'), title: 'beta' },
      { ...todo('a', 'a'), title: 'alpha', starred: true },
    ];
    const { api } = fakeApi({
      todosList: vi.fn(() => Promise.resolve(list)),
      todosSortsGet: vi.fn(() => Promise.resolve({ 'a/open': 'alphabetical' as const })),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.sort).toBe('alphabetical'));
    expect(result.current.todos.map((item) => item.id)).toEqual(['a', 'b']);

    act(() => result.current.setSort('manual'));
    expect(api.todosSortSet).toHaveBeenCalledWith('a/open', 'manual');
    expect(result.current.todos.map((item) => item.id)).toEqual(['b', 'a']);

    act(() => result.current.setStarredOnly(true));
    expect(result.current.todos.map((item) => item.id)).toEqual(['a']);
  });

  it('lists by time until another order is chosen, and Done as it was completed', async () => {
    const list = [
      { ...todo('later', 'a'), dueDate: '2026-12-20' },
      { ...todo('sooner', 'a'), dueDate: '2026-12-18' },
    ];
    const { api } = fakeApi({ todosList: vi.fn(() => Promise.resolve(list)) });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.todos).toHaveLength(2));
    expect(result.current.sort).toBe('due');
    expect(result.current.todos.map((item) => item.id)).toEqual(['sooner', 'later']);
    act(() => result.current.selectView('done'));
    await waitFor(() => expect(result.current.sort).toBe('manual'));
  });

  it('saves an edit, clearing the due when no date is given', async () => {
    const { api } = fakeApi({ todosUpdate: vi.fn(() => Promise.resolve(todo('x', 'a'))) });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    let ok = false;
    await act(async () => {
      ok = await result.current.update(item, {
        title: 'New',
        notes: 'n',
        dueDate: '2026-12-20',
        dueTime: '',
      });
    });
    expect(ok).toBe(true);
    expect(api.todosUpdate).toHaveBeenLastCalledWith(item.id, {
      title: 'New',
      notes: 'n',
      clearDue: false,
      dueDate: '2026-12-20',
      dueTime: null,
    });

    await act(async () => {
      await result.current.update(item, { title: 'New', notes: '', dueDate: '', dueTime: '' });
    });
    expect(api.todosUpdate).toHaveBeenLastCalledWith(item.id, {
      title: 'New',
      notes: '',
      clearDue: true,
      dueDate: null,
      dueTime: null,
    });
  });

  it('reports a failed edit and keeps the error', async () => {
    const { api } = fakeApi({
      todosUpdate: vi.fn(() =>
        Promise.reject({ code: 'invalid', field: 'title', reason: 'too_long' }),
      ),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const item = result.current.todos[0];
    if (!item) throw new Error('expected a todo');

    let ok = true;
    await act(async () => {
      ok = await result.current.update(item, { title: 'x', notes: '', dueDate: '', dueTime: '' });
    });
    expect(ok).toBe(false);
    expect(result.current.error).toEqual({ code: 'invalid', field: 'title', reason: 'too_long' });
  });

  it('moves a todo at once and tells the backend where it goes', async () => {
    const second = { ...todo('second', 'a'), position: 2 };
    const { api } = fakeApi({
      todosList: vi.fn(() => Promise.resolve([todo('first', 'a'), second])),
      todosMove: vi.fn(() => Promise.resolve(second)),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const last = result.current.todos[1];
    if (!last) throw new Error('expected a todo');

    act(() => result.current.setSort('manual'));
    act(() => result.current.move(last, null));
    expect(result.current.todos.map((item) => item.id)).toEqual(['second', 'first']);
    expect(api.todosMove).toHaveBeenCalledWith('second', undefined);
  });

  describe('moving a todo in a list by time (D-150)', () => {
    const list = [
      { ...todo('later', 'a'), dueDate: '2026-12-20', position: 10 },
      { ...todo('some day', 'a'), position: 20 },
      { ...todo('sooner', 'a'), dueDate: '2026-12-18', position: 30 },
    ];
    const order = (current: { todos: Todo[] }) => current.todos.map((item) => item.id);
    const place = (id: string, position: number) => ({ id, spaceId: 'a', position });

    const start = async (todosBulk: DataApi['todosBulk']) => {
      const { api } = fakeApi({ todosList: vi.fn(() => Promise.resolve(list)), todosBulk });
      const { result } = renderHook(() => useWorkspace(api));
      await waitFor(() => expect(result.current.todos).toHaveLength(3));
      expect(order(result.current)).toEqual(['sooner', 'later', 'some day']);
      return { api, result };
    };

    it('makes the list as it is shown the own order, and the undo puts all of it back', async () => {
      const todosBulk = vi.fn(() => Promise.resolve([...list]));
      const { api, result } = await start(todosBulk);
      await act(async () => result.current.move(list[1] as Todo, 'sooner'));
      expect(result.current.sort).toBe('manual');
      expect(order(result.current)).toEqual(['sooner', 'some day', 'later']);
      expect(todosBulk).toHaveBeenCalledWith({
        action: 'place',
        places: [place('sooner', 10), place('later', 30)],
      });
      expect(result.current.lastUndo).toMatchObject({ kind: 'arranged', title: 'some day' });

      await act(async () => result.current.undo());
      expect(result.current.sort).toBe('due');
      expect(api.todosSortSet).toHaveBeenLastCalledWith('a/open', 'due');
      expect(todosBulk).toHaveBeenLastCalledWith({
        action: 'place',
        places: [place('later', 10), place('some day', 20), place('sooner', 30)],
      });
    });

    it('goes back to the sort when it cannot be saved', async () => {
      const refused = { code: 'storage' as const };
      const { result } = await start(vi.fn(() => Promise.reject(refused)));
      await act(async () => result.current.move(list[1] as Todo, null));
      await waitFor(() => expect(result.current.sort).toBe('due'));
      expect(result.current.error).toMatchObject(refused);
      expect(result.current.lastUndo).toBeNull();
    });
  });

  it('asks the backend for the Today and Upcoming views with their completed todos, to show or count', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.view).toBe('open');

    act(() => result.current.selectView('today'));
    await waitFor(() => expect(result.current.view).toBe('today'));
    await waitFor(() =>
      expect(api.todosList).toHaveBeenLastCalledWith({
        spaceId: 'a',
        view: 'today',
        includeDone: true,
      }),
    );

    act(() => result.current.selectView('upcoming'));
    await waitFor(() =>
      expect(api.todosList).toHaveBeenLastCalledWith({
        spaceId: 'a',
        view: 'upcoming',
        includeDone: true,
      }),
    );
  });

  it('shows only completed todos in the Done view, newest first', async () => {
    const finished = (id: string, doneAt: number | null): Todo => ({ ...todo(id, 'a'), doneAt });
    const { api } = fakeApi({
      todosList: vi.fn(() =>
        Promise.resolve([finished('open', null), finished('old', 1000), finished('new', 2000)]),
      ),
    });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.selectView('done'));
    await waitFor(() =>
      expect(result.current.todos.map((item) => item.id)).toEqual(['new', 'old']),
    );
  });

  it('shows an unknown error when loading fails', async () => {
    const { api } = fakeApi({ spacesList: vi.fn(() => Promise.reject(new Error('boom'))) });
    const { result } = renderHook(() => useWorkspace(api));
    await waitFor(() => expect(result.current.error).toEqual({ code: 'unknown' }));
    expect(result.current.loading).toBe(false);
  });
});
