import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_AFTER_MS } from '@/features/data/saving';
import type { TodoSnapshot } from '@/lib/ipc/data';
import { aSnapshot, aStep, aTodo, todoStore } from './testing';
import { useTodoDraft } from './useTodoDraft';

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Lets what was asked for arrive, and nothing that waits for a pause in the typing. */
const settled = () => wait(50);

function open(start: TodoSnapshot = aSnapshot()) {
  const store = todoStore(start);
  const { result, unmount } = renderHook(() => useTodoDraft(store.api, start));
  return { store, draft: () => result.current, unmount };
}
const weekly = { kind: 'weekly' as const, days: 1, start: '2026-12-28', end: null };
const repeating = aSnapshot({
  todo: aTodo({ seriesId: 'series', dueDate: '2026-12-28' }),
  series: {
    id: 'series',
    spaceId: 's1',
    title: 'Water the plants',
    notes: '',
    dueTime: null,
    rule: weekly,
    createdAt: 0,
    updatedAt: 0,
  },
});

describe('useTodoDraft', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves a moment after the last key, once, and only what changed', async () => {
    const { store, draft } = open();
    act(() => draft().setTitle('Water'));
    await wait(SAVE_AFTER_MS - 100);
    act(() => draft().setTitle('Water all'));
    await wait(SAVE_AFTER_MS - 100);
    expect(store.calls).toEqual([]);
    await wait(100);
    expect(store.calls).toEqual([['todosUpdate', 't1', { title: 'Water all', clearDue: false }]]);
    await settled();
    expect(draft().changed).toBe(true);
    await wait(5000);
    expect(store.calls).toHaveLength(1);
  });

  it('loses at most the last second, whenever the plug is pulled', async () => {
    const { store, draft } = open();
    let typed = '';
    const history: [number, string][] = [];
    for (const [index, letter] of [...'a longer note'].entries()) {
      typed += letter;
      const text = typed;
      act(() => draft().setNotes(text));
      history.push([index * 900, text]);
      await wait(900);
      // Every key but those of the last second is stored.
      const due = history.filter(([at]) => at <= (index + 1) * 900 - 1000 + 100).at(-1)?.[1] ?? '';
      expect(store.now().todo.notes.startsWith(due)).toBe(true);
    }
  });

  it.each([
    ['the window loses the keyboard', () => window.dispatchEvent(new Event('blur'))],
    [
      '⌘ goes down, before the Q',
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' })),
    ],
  ])('saves at once when %s', async (_, happens) => {
    const { store, draft } = open();
    act(() => draft().setNotes('half a word'));
    act(happens);
    await settled();
    expect(store.now().todo.notes).toBe('half a word');
  });

  it('never saves an empty title, and saves the rest', async () => {
    const { store, draft } = open();
    act(() => {
      draft().setTitle('  ');
      draft().setNotes('note');
    });
    expect(await act(() => draft().flush())).toBe(true);
    expect(store.calls).toEqual([['todosUpdate', 't1', { notes: 'note', clearDue: false }]]);
    expect(store.now().todo.title).toBe('Water the plants');
  });

  it('sends one text at a time, so an older one never lands on a newer one', async () => {
    const { store, draft } = open();
    const answers: (() => void)[] = [];
    const update = store.api.todosUpdate;
    store.api.todosUpdate = (id, patch) =>
      new Promise((resolve, reject) => {
        answers.push(() => void update(id, patch).then(resolve, reject));
      });
    act(() => draft().setTitle('one'));
    act(() => void draft().flush());
    await settled();
    act(() => draft().setTitle('two'));
    act(() => void draft().flush());
    await settled();
    expect(answers).toHaveLength(1);
    act(() => answers[0]?.());
    await settled();
    act(() => answers[1]?.());
    await settled();
    expect(store.now().todo.title).toBe('two');
    expect(draft().words.title).toBe('two');
  });

  it('keeps what could not be saved, says why, and tries again', async () => {
    const { store, draft } = open();
    const update = store.api.todosUpdate;
    store.api.todosUpdate = () =>
      Promise.reject({ code: 'invalid', field: 'notes', reason: 'too_long' });
    act(() => draft().setNotes('long'));
    expect(await act(() => draft().settle())).toBe(false);
    expect(draft().error).toEqual({ code: 'invalid', field: 'notes', reason: 'too_long' });
    expect(draft().words.notes).toBe('long');
    store.api.todosUpdate = update;
    expect(await act(() => draft().settle())).toBe(true);
    expect(store.now().todo.notes).toBe('long');
    expect(draft().error).toBeNull();
  });

  it('stores what is typed before any other change of the todo', async () => {
    const { store, draft } = open();
    act(() => draft().setNotes('first this'));
    await act(() => draft().act(() => store.api.todosSetRepeat('t1', weekly)));
    expect(store.calls.map(([name]) => name)).toEqual(['todosUpdate', 'todosSetRepeat']);
    expect(draft().latest.series?.notes).toBe('first this');
  });

  it('takes a day off with its time', async () => {
    const { store, draft } = open(
      aSnapshot({ todo: aTodo({ dueDate: '2026-12-31', dueTime: '09:00' }) }),
    );
    act(() => draft().setDue({ date: '', time: '' }));
    await settled();
    expect(store.calls).toEqual([['todosUpdate', 't1', { clearDue: true }]]);
  });

  describe('a change from outside', () => {
    it('shows where nobody is typing, also next to what is being typed', async () => {
      const { store, draft } = open();
      act(() => draft().setNotes('mine'));
      act(() =>
        store.outside((now) => ({
          ...now,
          todo: { ...now.todo, title: 'Theirs', dueDate: '2027-01-01' },
        })),
      );
      await settled();
      expect(draft().words).toEqual({
        title: 'Theirs',
        notes: 'mine',
        due: { date: '2027-01-01', time: '' },
      });
      expect(draft().outside).toBe(false);
      await wait(SAVE_AFTER_MS);
      expect(store.now().todo).toMatchObject({ title: 'Theirs', notes: 'mine' });
    });

    it('does not take the words from under the hands, and says so', async () => {
      const { store, draft } = open();
      act(() => draft().setNotes('mine'));
      await wait(SAVE_AFTER_MS + 50);
      // Saved by now, and still being written.
      act(() => store.outside((now) => ({ ...now, todo: { ...now.todo, notes: 'theirs' } })));
      await settled();
      expect(draft().words.notes).toBe('mine');
      expect(draft().outside).toBe(true);
      await wait(SAVE_AFTER_MS);
      expect(store.now().todo.notes).toBe('mine');
    });

    it('shows in a field the person has left', async () => {
      const { store, draft } = open();
      act(() => draft().setNotes('mine'));
      await wait(SAVE_AFTER_MS + 50);
      act(() => draft().rest());
      const version = draft().version;
      act(() => store.outside((now) => ({ ...now, todo: { ...now.todo, notes: 'theirs' } })));
      await settled();
      expect(draft().words.notes).toBe('theirs');
      expect(draft().version).toBe(version + 1);
    });

    it('is not seen in what was saved here: a title is trimmed on its way', async () => {
      const { draft } = open();
      act(() => draft().setTitle('Water '));
      await wait(SAVE_AFTER_MS + 100);
      expect(draft().words.title).toBe('Water ');
      expect(draft().outside).toBe(false);
    });

    it('knows a todo that is gone, and lets the person leave', async () => {
      const { store, draft } = open();
      store.api.todosSnapshot = () => Promise.reject({ code: 'not_found', entity: 'todo' });
      store.api.todosUpdate = () => Promise.reject({ code: 'not_found', entity: 'todo' });
      act(() => draft().setNotes('mine'));
      act(() => store.outside((now) => now));
      await settled();
      expect(draft().gone).toBe(true);
      expect(await act(() => draft().settle())).toBe(true);
    });
  });

  describe('undo', () => {
    it('brings back everything from when it was opened, in one call', async () => {
      const start = aSnapshot({ steps: [aStep('a')] });
      const { store, draft } = open(start);
      act(() => draft().setTitle('Other'));
      await act(() => draft().act(() => store.api.stepsDelete('a')));
      expect(draft().changed).toBe(true);
      await act(() => draft().undo());
      expect(store.calls.filter(([name]) => name === 'todosRestoreEdit')).toEqual([
        ['todosRestoreEdit', start],
      ]);
      expect(draft().words.title).toBe('Water the plants');
      expect(draft().changed).toBe(false);
      await wait(5000);
      expect(store.now()).toEqual(start);
    });

    it('takes back words that were not saved yet too', async () => {
      const { store, draft } = open();
      act(() => draft().setNotes('typed just now'));
      await act(() => draft().undo());
      await wait(5000);
      expect(store.now().todo.notes).toBe('');
      expect(draft().words.notes).toBe('');
    });

    it('leaves steps alone that became todos of their own', async () => {
      const { store, draft } = open(aSnapshot({ steps: [aStep('a'), aStep('b')] }));
      await act(() => draft().act(() => store.api.stepsDelete('a')));
      act(() => draft().forgetSteps(['a']));
      expect(draft().changed).toBe(false);
      expect(
        draft()
          .state()
          .before.steps.map((step) => step.id),
      ).toEqual(['b']);
    });
  });

  describe('a repeating todo', () => {
    it('asks for the next ones after a change of title, note or time, not of the day', async () => {
      const { draft } = open(repeating);
      expect(draft().state().asksForSeries).toBe(false);
      act(() => draft().setDue({ date: '2026-12-29', time: '' }));
      await settled();
      expect(draft().state().asksForSeries).toBe(false);
      act(() => draft().setDue({ date: '2026-12-29', time: '10:00' }));
      await settled();
      expect(draft().state().asksForSeries).toBe(true);
    });

    it('counts for this one until the person says otherwise', async () => {
      const { store, draft } = open(repeating);
      act(() => draft().setTitle('This one'));
      await act(() => draft().settle());
      expect(store.now().series?.title).toBe('Water the plants');
      await act(() => draft().saveForSeries());
      expect(store.now().series?.title).toBe('This one');
      expect(store.now().todo.title).toBe('This one');
    });

    it('takes what was typed after it began to repeat along, without a question', async () => {
      const { store, draft } = open();
      await act(() => draft().act(() => store.api.todosSetRepeat('t1', weekly)));
      act(() => draft().setNotes('with a note'));
      expect(draft().state().asksForSeries).toBe(false);
      await act(() => draft().settle());
      expect(store.now().series?.notes).toBe('with a note');
    });
  });
});
