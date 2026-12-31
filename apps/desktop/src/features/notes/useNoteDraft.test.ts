import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Note } from '@/lib/ipc/data';
import { SAVE_AFTER_MS } from '@/features/data/saving';
import { useNoteDraft, type NoteFields } from './useNoteDraft';

const note = { title: 'Plan', body: 'one' } as Note;
const setup = (
  save = vi.fn<(fields: NoteFields) => Promise<boolean>>(() => Promise.resolve(true)),
) => ({
  save,
  ...renderHook(() => useNoteDraft(note, save)),
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('saves once, a moment after the last key', async () => {
  const { save, result } = setup();
  act(() => result.current.setBody('one t'));
  await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 1));
  act(() => result.current.setBody('one two'));
  await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS));
  expect(save.mock.calls).toEqual([[{ title: 'Plan', body: 'one two' }]]);
});

it('saves at once when the window loses the keyboard, and when ⌘ goes down before ⌘Q', async () => {
  const { save, result } = setup();
  act(() => result.current.setBody('a'));
  await act(async () => void window.dispatchEvent(new Event('blur')));
  expect(save).toHaveBeenLastCalledWith({ title: 'Plan', body: 'a' });
  act(() => result.current.setBody('b'));
  await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta' })));
  expect(save).toHaveBeenLastCalledWith({ title: 'Plan', body: 'b' });
});

it('keeps what could not be saved and tries it again', async () => {
  const save = vi
    .fn<(fields: NoteFields) => Promise<boolean>>(() => Promise.resolve(true))
    .mockResolvedValueOnce(false);
  const { result } = setup(save);
  act(() => result.current.setBody('two'));
  await act(async () => expect(await result.current.flush()).toBe(false));
  expect(result.current.body).toBe('two');
  await act(async () => expect(await result.current.flush()).toBe(true));
  expect(save).toHaveBeenCalledTimes(2);
});

it('never saves a note without a word', async () => {
  const { save, result } = setup();
  act(() => result.current.setTitle(' '));
  act(() => result.current.setBody(''));
  await act(() => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS));
  expect(save).not.toHaveBeenCalled();
  expect(result.current.state()).toEqual({ changed: true, emptied: true });
});
