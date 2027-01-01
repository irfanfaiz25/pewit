import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/lib/i18n';
import type { SeriesRule, TodoSnapshot } from '@/lib/ipc/data';
import { expectAccessible } from '@/test/a11y';
import { aSnapshot, aStep, aTodo, todoStore } from './testing';
import { TodoView, type TodoOrigin } from './TodoView';

// CodeMirror needs a layout; its own tests run in WebKit (`e2e/layout.spec.ts`).
vi.mock('@/features/notes/NoteBodyEditor', () => ({
  default: (props: { initialText: string; label?: string; onChange: (text: string) => void }) => (
    <textarea
      defaultValue={props.initialText}
      aria-label={props.label}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

// A Thursday.
const now = { date: '2026-12-31', time: '08:00' };

async function open(start: TodoSnapshot = aSnapshot(), from: TodoOrigin = 'todos') {
  const store = todoStore(start, now.date);
  const workspace = {
    stepsToTasks: vi.fn(() => Promise.resolve(true)),
    offerEdit: vi.fn(),
    undo: vi.fn(),
    lastUndo: null,
    spaces: [],
  };
  const onClose = vi.fn();
  const view = render(
    <TodoView
      id="t1"
      from={from}
      api={store.api}
      now={now}
      workspace={workspace}
      onClose={onClose}
    />,
  );
  await screen.findByRole('textbox', { name: 'Title' });
  // The steps are read a moment later.
  await act(async () => {
    await new Promise((done) => setTimeout(done, 5));
  });
  return { store, workspace, onClose, user: userEvent.setup(), ...view };
}

/** Goes on with Tab until something of this name has the focus. */
async function reach(user: UserEvent, name: string | RegExp) {
  for (let tries = 0; tries < 60; tries += 1) {
    await user.tab();
    const at = document.activeElement;
    const label = at?.getAttribute('aria-label') ?? at?.textContent ?? '';
    if (typeof name === 'string' ? label === name : name.test(label)) return at as HTMLElement;
  }
  throw new Error(`Tab never reaches ${String(name)}`);
}
/** A date or a time is written in parts that jsdom does not have. */
const write = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

const weekly: SeriesRule = { kind: 'weekly', days: 1, start: '2026-12-28', end: null };
const repeating = (patch: Partial<TodoSnapshot> = {}) =>
  aSnapshot({
    todo: aTodo({ seriesId: 'series', dueDate: '2026-12-28' }),
    series: {
      ...{ id: 'series', spaceId: 's1', title: 'Water the plants', notes: '', dueTime: null },
      ...{ rule: weekly, createdAt: 0, updatedAt: 0 },
    },
    ...patch,
  });
const withReminder = () =>
  aSnapshot({
    todo: aTodo({ dueDate: '2027-01-04', dueTime: '10:00' }),
    reminder: {
      ...{ id: 'r1', target: { kind: 'todo', id: 't1' }, title: '', spaceId: 's1', dueAt: 0 },
      ...{ date: '2027-01-04', time: '10:00', repeat: 'none', repeatDays: 0 },
      ...{ state: 'scheduled', createdAt: 0, updatedAt: 0 },
    },
  });

describe('TodoView', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  /** Every row of the form it replaces (`TodoEditor`, until beta.21), with nothing but the keyboard. */
  describe('does what the form did, with the keyboard alone', () => {
    interface Row {
      row: string;
      start?: TodoSnapshot;
      keys: (user: UserEvent) => Promise<unknown>;
      stored: (now: TodoSnapshot) => unknown;
      as: unknown;
    }
    const rows: Row[] = [
      {
        row: 'title',
        keys: (user) => user.keyboard(' today'),
        stored: ({ todo }) => todo.title,
        as: 'Water the plants today',
      },
      {
        row: 'note',
        keys: async (user) => {
          await reach(user, 'Add a note');
          await user.keyboard('{Enter}');
          (await screen.findByRole('textbox', { name: 'Notes' })).focus();
          await user.keyboard('with rain water');
        },
        stored: ({ todo }) => todo.notes,
        as: 'with rain water',
      },
      {
        row: 'due date, by its name',
        keys: async (user) => {
          await reach(user, 'Add a date');
          await user.keyboard('{Enter}');
          expect(screen.getByRole('button', { name: /^Today/ })).toHaveFocus();
          await reach(user, /^Tomorrow/);
          await user.keyboard('{Enter}');
        },
        stored: ({ todo }) => todo.dueDate,
        as: '2027-01-01',
      },
      {
        row: 'due date and time, any',
        keys: async (user) => {
          await reach(user, 'Add a date');
          await user.keyboard('{Enter}');
          write(await reach(user, 'Due date'), '2027-02-03');
          write(await reach(user, 'Due time'), '14:30');
        },
        stored: ({ todo }) => [todo.dueDate, todo.dueTime],
        as: ['2027-02-03', '14:30'],
      },
      {
        row: 'clear due date',
        start: aSnapshot({ todo: aTodo({ dueDate: '2027-02-03', dueTime: '14:30' }) }),
        keys: async (user) => {
          await reach(user, /^Due /);
          await user.keyboard('{Enter}');
          await reach(user, 'No date');
          await user.keyboard('{Enter}');
        },
        stored: ({ todo }) => [todo.dueDate, todo.dueTime],
        as: [null, null],
      },
      {
        row: 'repeat, weekly with an end',
        keys: async (user) => {
          await reach(user, 'Repeat this todo');
          await user.keyboard('{Enter}');
          await reach(user, 'Every week');
          await user.keyboard('{Enter}');
          await reach(user, 'Monday');
          await user.keyboard('{Enter}');
          await user.selectOptions(await reach(user, 'Ends'), 'after');
        },
        stored: ({ series }) => series?.rule,
        as: { kind: 'weekly', days: 1 | 8, start: '2026-12-31', end: { after: 3 } },
      },
      {
        row: 'repeat, on chosen dates',
        keys: async (user) => {
          await reach(user, 'Repeat this todo');
          await user.keyboard('{Enter}');
          await reach(user, 'On chosen dates');
          await user.keyboard('{Enter}');
          await reach(user, /December 31, 2026/);
          await user.keyboard('{ArrowRight}');
          await waitFor(() =>
            expect(screen.getByRole('button', { name: /January 1, 2027/ })).toHaveFocus(),
          );
          await user.keyboard('{Enter}');
        },
        stored: ({ series }) => series?.rule,
        as: { kind: 'dates', dates: ['2026-12-31', '2027-01-01'] },
      },
      {
        row: 'does not repeat',
        start: repeating(),
        keys: async (user) => {
          await reach(user, /^Repeats/);
          await user.keyboard('{Enter}');
          await reach(user, 'Does not repeat');
          await user.keyboard('{Enter}');
        },
        stored: ({ series }) => series,
        as: null,
      },
      {
        row: 'reminder, by its name',
        start: aSnapshot({ todo: aTodo({ dueDate: '2027-01-04', dueTime: '10:00' }) }),
        keys: async (user) => {
          await reach(user, 'Add a reminder');
          await user.keyboard('{Enter}{ArrowDown}{Enter}');
        },
        stored: ({ reminder }) => [reminder?.date, reminder?.time],
        as: ['2027-01-04', '09:30'],
      },
      {
        row: 'reminder at its own time, every week',
        start: withReminder(),
        keys: async (user) => {
          await reach(user, /^Reminder: /);
          await user.keyboard('{Enter}');
          write(await reach(user, 'Reminder date'), '2027-01-05');
          write(await reach(user, 'Reminder time'), '07:15');
          await user.tab();
          await user.selectOptions(document.activeElement as HTMLElement, 'weekly');
        },
        stored: ({ reminder }) => [
          reminder?.date,
          reminder?.time,
          reminder?.repeat,
          reminder?.repeatDays,
        ],
        as: ['2027-01-05', '07:15', 'weekly', 2],
      },
      {
        row: 'no reminder',
        start: withReminder(),
        keys: async (user) => {
          await reach(user, /^Reminder: /);
          await user.keyboard('{Enter}');
          await reach(user, 'No reminder');
          await user.keyboard('{Enter}');
        },
        stored: ({ reminder }) => reminder,
        as: null,
      },
      {
        row: 'steps: add, write, tick, move, delete',
        start: aSnapshot({ steps: [aStep('a', 'one'), aStep('b', 'two'), aStep('c', 'three')] }),
        keys: async (user) => {
          await reach(user, 'one');
          await user.keyboard(' ');
          await reach(user, 'Step 1');
          await user.keyboard('{End} more{Alt>}{ArrowDown}{/Alt}');
          await reach(user, 'Delete step “three”');
          await user.keyboard('{Enter}');
          (await screen.findByRole('textbox', { name: 'Add a step' })).focus();
          await user.keyboard('four{Enter}');
        },
        stored: ({ steps }) => steps.map(({ title, doneAt }) => [title, doneAt !== null]),
        as: [
          ['two', false],
          ['one more', true],
          ['four', false],
        ],
      },
    ];
    it.each(rows)('$row', async ({ start, keys, stored, as }) => {
      const { store, user, onClose } = await open(start);
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
      await keys(user);
      // Esc closes what is open over the todo first, and then the todo.
      if (screen.queryByRole('dialog')) await user.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(stored(store.now())).toEqual(as);
    });

    it('make it a task, and cancel, which is Undo now', async () => {
      const start = aSnapshot({ steps: [aStep('a', 'one')] });
      const { store, workspace, user } = await open(start);
      await user.keyboard(' again');
      await reach(user, 'Make “one” a task');
      await user.keyboard('{Enter}');
      expect(workspace.stepsToTasks).toHaveBeenCalledWith([aStep('a', 'one')]);
      await waitFor(() => expect(store.now().todo.title).toBe('Water the plants again'));
      await user.click(screen.getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(store.now().todo.title).toBe('Water the plants'));
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Water the plants');
      // The step is a todo of its own by now and does not come back here as well.
      expect(store.now().steps).toEqual([]);
    });
  });

  it.each([
    ['Enter in the title', (user: UserEvent) => user.keyboard('{Enter}')],
    ['⌘Enter', (user: UserEvent) => user.keyboard('{Meta>}{Enter}{/Meta}')],
    ['Close', (user: UserEvent) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ['back', (user: UserEvent) => user.click(screen.getByRole('button', { name: 'All todos' }))],
  ])('%s saves what was typed and goes back, with an undo there', async (_, leave) => {
    const { store, workspace, onClose, user } = await open();
    await user.keyboard('!');
    await leave(user);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(store.now().todo.title).toBe('Water the plants!');
    expect(workspace.offerEdit).toHaveBeenCalledTimes(1);
    expect(workspace.offerEdit).toHaveBeenCalledWith(aSnapshot());
  });

  it('that was only looked at leaves no undo and stores nothing', async () => {
    const { store, workspace, onClose, user } = await open();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(store.calls).toEqual([]);
    expect(workspace.offerEdit).not.toHaveBeenCalled();
  });

  it('saves when it is taken away: another tab, another Space', async () => {
    const { store, workspace, user, unmount } = await open(repeating());
    await user.keyboard('!');
    unmount();
    await waitFor(() => expect(workspace.offerEdit).toHaveBeenCalledTimes(1));
    // Nobody could be asked, so it counts for this one.
    expect(store.now().todo.title).toBe('Water the plants!');
    expect(store.now().series?.title).toBe('Water the plants');
  });

  it('stays open with the reason when it cannot be saved', async () => {
    const { store, onClose, user } = await open();
    store.api.todosUpdate = () =>
      Promise.reject({ code: 'invalid', field: 'title', reason: 'too_long' });
    await user.keyboard('!{Escape}');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Water the plants!');
  });

  it('says why an empty title is not saved, and keeps the old one', async () => {
    const { store, onClose, user } = await open();
    const title = screen.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription(/The old one stays/);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(store.now().todo.title).toBe('Water the plants');
  });

  describe('a repeating todo', () => {
    const question = () => screen.findByRole('group', { name: /Change only this one/ });

    it.each([
      ['This one', 'Water the plants'],
      ['This and the next ones', 'Water the plants!'],
    ])('asks on leaving whom it is for: %s', async (answer, next) => {
      const { store, onClose, user } = await open(repeating());
      await user.keyboard('!{Escape}');
      const ask = await question();
      expect(onClose).not.toHaveBeenCalled();
      expect(within(ask).getByRole('button', { name: 'This and the next ones' })).toHaveFocus();
      await user.click(within(ask).getByRole('button', { name: answer }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(store.now().todo.title).toBe('Water the plants!');
      expect(store.now().series?.title).toBe(next);
    });

    it('a second Esc means this one', async () => {
      const { store, onClose, user } = await open(repeating());
      await user.keyboard('!{Escape}');
      await question();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(store.now().series?.title).toBe('Water the plants');
    });

    it('does not ask about a day, a reminder or a step', async () => {
      const { store, onClose, user } = await open(repeating());
      await user.type(screen.getByRole('textbox', { name: 'Add a step' }), 'one');
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(store.now().steps).toHaveLength(1);
    });
  });

  it('offers to complete the todo when the last step is ticked', async () => {
    const { store, user } = await open(aSnapshot({ steps: [aStep('a', 'one')] }));
    await user.click(screen.getByRole('checkbox', { name: 'one' }));
    expect(await screen.findByText(/All steps of “Water the plants” are done/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Complete' }));
    await waitFor(() => expect(store.now().todo.doneAt).not.toBeNull());
    expect(screen.queryByText(/All steps of/)).toBeNull();
    // A todo that is done neither reminds nor repeats.
    expect(screen.queryByRole('button', { name: 'Add a reminder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Repeat this todo' })).toBeNull();
  });

  it('says that a todo is gone, before and while it is open', async () => {
    const { store, onClose, workspace, user, unmount } = await open();
    store.api.todosSnapshot = () => Promise.reject({ code: 'not_found', entity: 'todo' });
    act(() => store.outside((it) => it));
    expect(await screen.findByText('This todo was deleted.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(workspace.offerEdit).not.toHaveBeenCalled();
    unmount();

    const back = vi.fn();
    render(
      <TodoView
        id="t1"
        from="search"
        api={store.api}
        now={now}
        workspace={workspace}
        onClose={back}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('This todo was deleted.');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(back).toHaveBeenCalled();
  });

  it('has names for everything, also in Indonesian, with a box open', async () => {
    await i18n.changeLanguage('id');
    const { container, user } = await openIn('Judul', repeating({ steps: [aStep('a', 'satu')] }));
    await expectAccessible(container);
    await user.click(screen.getByRole('button', { name: /^Pengingat|^Tambah pengingat/ }));
    await expectAccessible(screen.getByRole('dialog'));
  });
});

/** `open` in another language. */
async function openIn(title: string, start: TodoSnapshot) {
  const store = todoStore(start, now.date);
  const workspace = {
    ...{ stepsToTasks: vi.fn(() => Promise.resolve(true)), offerEdit: vi.fn(), undo: vi.fn() },
    ...{ lastUndo: null, spaces: [] },
  };
  const view = render(
    <TodoView
      id="t1"
      from="todos"
      api={store.api}
      now={now}
      workspace={workspace}
      onClose={vi.fn()}
    />,
  );
  await screen.findByRole('textbox', { name: title });
  return { ...view, user: userEvent.setup() };
}
