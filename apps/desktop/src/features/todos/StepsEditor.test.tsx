import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, Todo, TodoStep } from '@/lib/ipc/data';
import i18n from '@/lib/i18n';
import { StepsEditor, type StepsControl } from './StepsEditor';
import { movedItem } from './useSteps';

const todo: Todo = {
  id: 't1',
  spaceId: 's1',
  title: 'Launch',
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
};

const step = (id: string, title: string, doneAt: number | null = null): TodoStep => ({
  id,
  todoId: 't1',
  title,
  doneAt,
  position: 0,
  createdAt: 0,
  updatedAt: 0,
});

/** A small in-memory backend for one todo's steps. */
function fakeApi(initial: TodoStep[]) {
  let steps = [...initial];
  let next = 0;
  const api = {
    stepsList: vi.fn(() => Promise.resolve([...steps])),
    stepsAdd: vi.fn((_todoId: string, title: string) => {
      const added = step(`new-${++next}`, title.trim());
      steps = [...steps, added];
      return Promise.resolve(added);
    }),
    stepsRename: vi.fn((id: string, title: string) => {
      steps = steps.map((item) => (item.id === id ? { ...item, title } : item));
      return Promise.resolve(steps.find((item) => item.id === id));
    }),
    stepsSetDone: vi.fn((id: string, done: boolean) => {
      steps = steps.map((item) => (item.id === id ? { ...item, doneAt: done ? 1 : null } : item));
      return Promise.resolve(steps.find((item) => item.id === id));
    }),
    stepsReorder: vi.fn((_todoId: string, order: string[]) => {
      steps = order.map((id) => steps.find((item) => item.id === id) as TodoStep);
      return Promise.resolve([...steps]);
    }),
    stepsDelete: vi.fn((id: string) => {
      const gone = steps.find((item) => item.id === id);
      steps = steps.filter((item) => item.id !== id);
      return Promise.resolve(gone);
    }),
    stepsRestore: vi.fn((back: TodoStep[]) => {
      steps = [...back, ...steps];
      return Promise.resolve(back);
    }),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  };
  return api as typeof api & DataApi;
}

function setup(initial: TodoStep[], props: Partial<Parameters<typeof StepsEditor>[0]> = {}) {
  const api = fakeApi(initial);
  const onAllDone = vi.fn();
  const onToTasks = vi.fn(() => Promise.resolve(true));
  render(
    <StepsEditor api={api} todo={todo} onAllDone={onAllDone} onToTasks={onToTasks} {...props} />,
  );
  return { api, onAllDone, onToTasks };
}

const fields = () =>
  screen
    .queryAllByRole('textbox', { name: /^Step \d+$/ })
    .map((field) => (field as HTMLInputElement).value);

describe('StepsEditor', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('adds steps with Enter and shows how many are done', async () => {
    const { api } = setup([]);
    await screen.findByText('Steps');
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a step' }), 'write notes{Enter}');
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a step' }), 'tag release{Enter}');
    expect(api.stepsAdd).toHaveBeenCalledTimes(2);
    expect(fields()).toEqual(['write notes', 'tag release']);
    expect(screen.getByText('Steps, 0 of 2')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add a step' })).toHaveValue('');
  });

  it('offers to complete the todo when the last step is ticked', async () => {
    const { onAllDone } = setup([step('a', 'one', 1), step('b', 'two')]);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'two' }));
    await waitFor(() => expect(onAllDone).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Steps, 2 of 2')).toBeInTheDocument();

    // Unticking does not offer it.
    await userEvent.click(screen.getByRole('checkbox', { name: 'one' }));
    expect(onAllDone).toHaveBeenCalledTimes(1);
  });

  it('does not offer it for a todo that is already done', async () => {
    const onAllDone = vi.fn();
    setup([step('a', 'one')], { todo: { ...todo, doneAt: 5 }, onAllDone });
    await userEvent.click(await screen.findByRole('checkbox', { name: 'one' }));
    await waitFor(() => expect(screen.getByText('Steps, 1 of 1')).toBeInTheDocument());
    expect(onAllDone).not.toHaveBeenCalled();
  });

  it('moves a step with Alt+Down and renames it when the field is left', async () => {
    const { api } = setup([step('a', 'one'), step('b', 'two')]);
    const first = await screen.findByRole('textbox', { name: 'Step 1' });
    await userEvent.click(first);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(api.stepsReorder).toHaveBeenCalledWith('t1', ['b', 'a']);
    expect(fields()).toEqual(['two', 'one']);

    const moved = screen.getByRole('textbox', { name: 'Step 2' });
    await userEvent.clear(moved);
    await userEvent.type(moved, 'first');
    await userEvent.tab();
    await waitFor(() => expect(api.stepsRename).toHaveBeenCalledWith('a', 'first'));
  });

  it('deletes an emptied step with Backspace, and puts it back with Undo', async () => {
    const { api } = setup([step('a', 'x'), step('b', 'two')]);
    const first = await screen.findByRole('textbox', { name: 'Step 1' });
    await userEvent.click(first);
    await userEvent.keyboard('{End}{Backspace}{Backspace}');
    await waitFor(() => expect(api.stepsDelete).toHaveBeenCalledWith('a'));
    expect(fields()).toEqual(['two']);

    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(fields()).toEqual(['x', 'two']));
    expect(api.stepsRestore).toHaveBeenCalledWith([expect.objectContaining({ id: 'a' })]);
  });

  it('stores a step while it is still being written, and no step twice', async () => {
    const { api } = setup([]);
    const line = await screen.findByRole('textbox', { name: 'Add a step' });
    await userEvent.type(line, 'write');
    window.dispatchEvent(new Event('blur'));
    await waitFor(() => expect(api.stepsAdd).toHaveBeenCalledWith('t1', 'write'));
    // It is still in its line, not a row above it as well.
    expect(line).toHaveValue('write');
    expect(fields()).toEqual([]);
    await userEvent.type(line, ' notes{Enter}');
    await waitFor(() => expect(fields()).toEqual(['write notes']));
    expect(api.stepsAdd).toHaveBeenCalledTimes(1);
    expect(line).toHaveValue('');
  });

  it('takes back a step whose line was emptied again', async () => {
    const { api } = setup([]);
    const line = await screen.findByRole('textbox', { name: 'Add a step' });
    await userEvent.type(line, 'x');
    window.dispatchEvent(new Event('blur'));
    await waitFor(() => expect(api.stepsAdd).toHaveBeenCalled());
    await userEvent.type(line, '{Backspace}{Enter}');
    await waitFor(() => expect(api.stepsDelete).toHaveBeenCalledWith('new-1'));
    expect(fields()).toEqual([]);
  });

  it('keeps the words of a step that could not be saved, and tells the open todo', async () => {
    const control = createRef<StepsControl>();
    const { api } = setup([step('a', 'one')], { ref: control });
    api.stepsRename.mockRejectedValueOnce({ code: 'storage' });
    api.stepsAdd.mockRejectedValueOnce({ code: 'storage' });
    await userEvent.type(await screen.findByRole('textbox', { name: 'Step 1' }), ' more');
    await userEvent.tab();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(fields()).toEqual(['one more']);
    const line = screen.getByRole('textbox', { name: 'Add a step' });
    fireEvent.change(line, { target: { value: 'two' } });
    let saved = true;
    await act(async () => {
      saved = (await control.current?.settle()) ?? true;
    });
    expect(saved).toBe(false);
    expect(line).toHaveValue('two');
    await act(async () => {
      saved = (await control.current?.settle()) ?? false;
    });
    expect(saved).toBe(true);
    expect(fields()).toEqual(['one more', 'two']);
  });

  it('an emptied step has its words again when the field is left', async () => {
    const { api } = setup([step('a', 'one')]);
    await userEvent.clear(await screen.findByRole('textbox', { name: 'Step 1' }));
    await userEvent.tab();
    await waitFor(() => expect(fields()).toEqual(['one']));
    expect(api.stepsRename).not.toHaveBeenCalled();
  });

  it('turns one step, or all of them, into tasks', async () => {
    const { onToTasks } = setup([step('a', 'one'), step('b', 'two')]);
    await userEvent.click(await screen.findByRole('button', { name: 'Make “one” a task' }));
    expect(onToTasks).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'a' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Make all steps tasks' }));
    expect(onToTasks).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'a' }),
      expect.objectContaining({ id: 'b' }),
    ]);
  });
});

describe('movedItem', () => {
  it('moves one item and ignores moves out of range', () => {
    expect(movedItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    expect(movedItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(movedItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});
