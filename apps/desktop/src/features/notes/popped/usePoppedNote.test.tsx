import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, Note } from '@/lib/ipc/data';
import { SAVE_DELAY_MS, usePoppedNote } from './usePoppedNote';

const note = (patch: Partial<Note> = {}): Note => ({
  id: 'n1',
  spaceId: 's1',
  title: 'Plan',
  body: 'one',
  pinned: false,
  color: 'none',
  popped: true,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
});

function makeApi() {
  let changed: () => void = () => {};
  let current = note();
  const api = {
    notesGet: vi.fn(() => Promise.resolve(current)),
    notesUpdate: vi.fn((_id: string, patch: { title?: string; body?: string }) => {
      current = { ...current, ...patch };
      return Promise.resolve(current);
    }),
    notesSetColor: vi.fn(() => Promise.resolve(current)),
    notesPopIn: vi.fn(() => Promise.resolve({ ...current, popped: false })),
    noteWindowSetOnTop: vi.fn(() => Promise.resolve()),
    onChanged: vi.fn((listener: () => void) => {
      changed = listener;
      return Promise.resolve(() => {});
    }),
  };
  return {
    api: api as unknown as DataApi,
    calls: api,
    /** A change made elsewhere (the panel). */
    changeElsewhere: (patch: Partial<Note>) => {
      current = { ...current, ...patch };
      changed();
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('usePoppedNote', () => {
  it('loads the note and saves typing after a pause, once', async () => {
    const { api, calls } = makeApi();
    const { result } = renderHook(() => usePoppedNote(api, 'n1', false));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    vi.useFakeTimers();
    act(() => {
      result.current.edit({ body: 'one t' });
      result.current.edit({ body: 'one two' });
    });
    expect(result.current.status).toBe('dirty');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    });
    expect(calls.notesUpdate).toHaveBeenCalledTimes(1);
    expect(calls.notesUpdate).toHaveBeenCalledWith('n1', { body: 'one two' });
    expect(result.current.status).toBe('saved');
  });

  it('follows a change from the panel, but never over unsaved typing', async () => {
    const { api, changeElsewhere } = makeApi();
    const { result } = renderHook(() => usePoppedNote(api, 'n1', false));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    const first = result.current.version;

    changeElsewhere({ body: 'from the panel' });
    await waitFor(() => expect(result.current.note?.body).toBe('from the panel'));
    expect(result.current.version).toBe(first + 1);

    act(() => result.current.edit({ body: 'mine' }));
    changeElsewhere({ body: 'again elsewhere' });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(result.current.note?.body).toBe('from the panel');
  });

  it('does not remount the editor for the echo of its own save', async () => {
    const { api, changeElsewhere } = makeApi();
    const { result } = renderHook(() => usePoppedNote(api, 'n1', false));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    const first = result.current.version;
    act(() => result.current.edit({ body: 'typed' }));
    await act(async () => {
      await result.current.flush();
    });
    changeElsewhere({});
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(result.current.version).toBe(first);
  });

  it('keeps unsaved text when a save fails, and does not put the note back', async () => {
    const { api, calls } = makeApi();
    calls.notesUpdate.mockRejectedValueOnce({ code: 'storage' });
    const { result } = renderHook(() => usePoppedNote(api, 'n1', false));
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    act(() => result.current.edit({ title: 'Plan B' }));
    await act(async () => {
      await result.current.putBack();
    });
    expect(result.current.status).toBe('error');
    expect(calls.notesPopIn).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.putBack();
    });
    expect(calls.notesUpdate).toHaveBeenLastCalledWith('n1', { title: 'Plan B' });
    expect(calls.notesPopIn).toHaveBeenCalledWith('n1');
  });

  it('sets the pin of the window, and takes it back when that fails', async () => {
    const { api, calls } = makeApi();
    const { result } = renderHook(() => usePoppedNote(api, 'n1', true));
    expect(result.current.onTop).toBe(true);
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    act(() => result.current.setOnTop(false));
    expect(calls.noteWindowSetOnTop).toHaveBeenCalledWith('n1', false);
    calls.noteWindowSetOnTop.mockRejectedValueOnce({ code: 'storage' });
    act(() => result.current.setOnTop(true));
    await waitFor(() => expect(result.current.onTop).toBe(false));
  });

  it('says when the note is gone', async () => {
    const { api, calls } = makeApi();
    calls.notesGet.mockRejectedValueOnce({ code: 'not_found', entity: 'note' });
    const { result } = renderHook(() => usePoppedNote(api, 'n1', false));
    await waitFor(() => expect(result.current.phase).toBe('gone'));
  });
});
