import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataApi, Doc } from '@/lib/ipc/data';
import { AUTOSAVE_MS, useDocEditor } from './useDocEditor';

const doc = (hash: string, title = 'Plan'): Doc => ({
  id: 'd1',
  spaceId: 's',
  title,
  path: 'Work/plan.md',
  contentHash: hash,
  createdAt: 0,
  updatedAt: 0,
});

/** Lets a test play the part of the app telling the window that something changed. */
let announce: (event: { entity: string; ids: string[] }) => void = () => {};

function fakeApi(overrides: Partial<DataApi> = {}) {
  let counter = 0;
  const api = {
    onChanged: vi.fn((callback: typeof announce) => {
      announce = callback;
      return Promise.resolve(() => {});
    }),
    docsRead: vi.fn(() => Promise.resolve({ doc: doc('h0'), content: 'hello' })),
    docsSave: vi.fn(() => Promise.resolve(doc(`h${++counter}`))),
    docsRename: vi.fn((_id: string, title: string) => Promise.resolve(doc('h0', title))),
    ...overrides,
  } as unknown as DataApi;
  return api;
}

/** Lets promises that are already resolved run, without moving the clock. */
const settle = () => act(async () => {});
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function open(api: DataApi) {
  const hook = renderHook(() => useDocEditor(api, 'd1'));
  await settle();
  return hook;
}

describe('useDocEditor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('opens the doc with its text and hash', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    expect(result.current.phase).toBe('ready');
    expect(result.current.initialText).toBe('hello');
    expect(result.current.doc?.title).toBe('Plan');
    expect(result.current.status).toBe('saved');
  });

  it('reports a doc that cannot be opened', async () => {
    const api = fakeApi({
      docsRead: vi.fn(() => Promise.reject({ code: 'not_found', entity: 'doc' })),
    });
    const { result } = await open(api);
    expect(result.current.phase).toBe('failed');
    expect(result.current.error).toEqual({ code: 'not_found', entity: 'doc' });
  });

  it('saves 500 ms after the last change, quoting the hash it started from', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    act(() => result.current.onChange('hello w'));
    expect(result.current.status).toBe('dirty');
    await advance(AUTOSAVE_MS - 1);
    expect(api.docsSave).not.toHaveBeenCalled();
    await advance(1);
    expect(api.docsSave).toHaveBeenCalledWith('d1', 'hello w', 'h0');
    expect(result.current.status).toBe('saved');
    expect(result.current.doc?.contentHash).toBe('h1');
  });

  it('a burst of typing is one save of the latest text', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    for (const text of ['a', 'ab', 'abc']) {
      act(() => result.current.onChange(text));
      await advance(200);
    }
    await advance(AUTOSAVE_MS);
    expect(api.docsSave).toHaveBeenCalledTimes(1);
    expect(api.docsSave).toHaveBeenCalledWith('d1', 'abc', 'h0');
  });

  it('typing that is undone before the save does not save at all', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    act(() => result.current.onChange('hello!'));
    act(() => result.current.onChange('hello'));
    expect(result.current.status).toBe('saved');
    await advance(AUTOSAVE_MS * 2);
    expect(api.docsSave).not.toHaveBeenCalled();
  });

  it('never runs two saves at once, and saves what was typed meanwhile with the new hash', async () => {
    let release: (value: Doc) => void = () => {};
    const slow = vi
      .fn()
      .mockImplementationOnce(() => new Promise<Doc>((resolve) => (release = resolve)))
      .mockImplementation(() => Promise.resolve(doc('h2')));
    const api = fakeApi({ docsSave: slow as never });
    const { result } = await open(api);

    act(() => result.current.onChange('one'));
    await advance(AUTOSAVE_MS);
    expect(result.current.status).toBe('saving');

    act(() => result.current.onChange('one two'));
    await advance(AUTOSAVE_MS * 3);
    expect(slow).toHaveBeenCalledTimes(1);

    await act(async () => release(doc('h1')));
    expect(result.current.status).toBe('dirty');
    await advance(AUTOSAVE_MS);
    expect(slow).toHaveBeenCalledTimes(2);
    expect(slow).toHaveBeenLastCalledWith('d1', 'one two', 'h1');
    expect(result.current.status).toBe('saved');
  });

  it('flush saves at once and resolves when nothing is left', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    act(() => result.current.onChange('quick'));
    await act(async () => {
      await result.current.flush();
    });
    expect(api.docsSave).toHaveBeenCalledWith('d1', 'quick', 'h0');
    expect(result.current.status).toBe('saved');
    await advance(AUTOSAVE_MS * 2);
    expect(api.docsSave).toHaveBeenCalledTimes(1);
  });

  it('saves the last words when the editor closes', async () => {
    const api = fakeApi();
    const { result, unmount } = await open(api);
    act(() => result.current.onChange('last words'));
    unmount();
    await settle();
    expect(api.docsSave).toHaveBeenCalledWith('d1', 'last words', 'h0');
  });

  describe('when the file changed elsewhere', () => {
    const conflict = { code: 'conflict', entity: 'doc' };

    it('stops saving, keeps the text, and saves nothing more while undecided', async () => {
      const api = fakeApi({ docsSave: vi.fn(() => Promise.reject(conflict)) });
      const { result } = await open(api);
      act(() => result.current.onChange('mine'));
      await advance(AUTOSAVE_MS);
      expect(result.current.status).toBe('conflict');

      act(() => result.current.onChange('mine, more'));
      await advance(AUTOSAVE_MS * 4);
      expect(api.docsSave).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('conflict');
    });

    it('"load their version" shows the file as it is now and mounts the editor again', async () => {
      const api = fakeApi({ docsSave: vi.fn(() => Promise.reject(conflict)) });
      const { result } = await open(api);
      const before = result.current.version;
      act(() => result.current.onChange('mine'));
      await advance(AUTOSAVE_MS);

      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('theirs'), content: 'their text' });
      await act(async () => result.current.reload());
      expect(result.current.initialText).toBe('their text');
      expect(result.current.version).toBeGreaterThan(before);
      expect(result.current.status).toBe('saved');
    });

    it('"keep mine" saves our text over theirs, on purpose, with their hash', async () => {
      const save = vi.fn().mockRejectedValueOnce(conflict).mockResolvedValueOnce(doc('after'));
      const api = fakeApi({ docsSave: save as never });
      const { result } = await open(api);
      act(() => result.current.onChange('mine'));
      await advance(AUTOSAVE_MS);

      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('theirs'), content: 'their text' });
      await act(async () => result.current.keepMine());
      expect(save).toHaveBeenLastCalledWith('d1', 'mine', 'theirs');
      expect(result.current.status).toBe('saved');
      expect(result.current.doc?.contentHash).toBe('after');
    });
  });

  it('says so when the file is gone, and keeps the text on screen', async () => {
    const api = fakeApi({
      docsSave: vi.fn(() => Promise.reject({ code: 'not_found', entity: 'doc' })),
    });
    const { result } = await open(api);
    act(() => result.current.onChange('mine'));
    await advance(AUTOSAVE_MS);
    expect(result.current.status).toBe('missing');
    act(() => result.current.onChange('mine again'));
    await advance(AUTOSAVE_MS * 3);
    expect(api.docsSave).toHaveBeenCalledTimes(1);
  });

  it('a failed save shows an error, and the next change tries again', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce({ code: 'storage' })
      .mockResolvedValueOnce(doc('h1'));
    const api = fakeApi({ docsSave: save as never });
    const { result } = await open(api);
    act(() => result.current.onChange('a'));
    await advance(AUTOSAVE_MS);
    expect(result.current.status).toBe('error');
    expect(result.current.error).toEqual({ code: 'storage' });

    act(() => result.current.onChange('ab'));
    await advance(AUTOSAVE_MS);
    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('saved');
    expect(result.current.error).toBeNull();
  });

  it('flush does not retry a failing save in a loop', async () => {
    const save = vi.fn(() => Promise.reject({ code: 'storage' }));
    const api = fakeApi({ docsSave: save as never });
    const { result } = await open(api);
    act(() => result.current.onChange('a'));
    await act(async () => {
      await result.current.flush();
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('renames the doc', async () => {
    const api = fakeApi();
    const { result } = await open(api);
    let ok = false;
    await act(async () => {
      ok = await result.current.rename('Roadmap');
    });
    expect(ok).toBe(true);
    expect(api.docsRename).toHaveBeenCalledWith('d1', 'Roadmap');
    expect(result.current.doc?.title).toBe('Roadmap');
  });

  describe('when the file is changed outside Pewit while the doc is open', () => {
    const external = (id = 'd1') => announce({ entity: 'doc', ids: [id] });

    it('shows the new text when there is nothing unsaved', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      const before = result.current.version;
      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('h9'), content: 'from elsewhere' });
      act(() => external());
      await advance(150);
      expect(result.current.initialText).toBe('from elsewhere');
      expect(result.current.version).toBeGreaterThan(before);
      expect(result.current.status).toBe('saved');
      // The next save quotes the new hash.
      act(() => result.current.onChange('from elsewhere!'));
      await advance(AUTOSAVE_MS);
      expect(api.docsSave).toHaveBeenLastCalledWith('d1', 'from elsewhere!', 'h9');
    });

    it('asks which text to keep when there are unsaved changes, and saves nothing meanwhile', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      act(() => result.current.onChange('mine, typed just now'));
      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('h9'), content: 'from elsewhere' });
      act(() => external());
      await advance(150);
      expect(result.current.status).toBe('conflict');
      expect(result.current.initialText).toBe('hello');
      await advance(AUTOSAVE_MS * 3);
      expect(api.docsSave).not.toHaveBeenCalled();
    });

    it('does nothing about its own save coming back', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      act(() => result.current.onChange('typed'));
      await advance(AUTOSAVE_MS);
      expect(result.current.status).toBe('saved');
      const before = result.current.version;
      // The save made hash h1; the file has exactly that.
      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('h1'), content: 'typed' });
      act(() => external());
      await advance(150);
      expect(result.current.version).toBe(before);
      expect(result.current.status).toBe('saved');
    });

    it('waits for a save that is running before it looks', async () => {
      let release: (value: Doc) => void = () => {};
      const slow = vi.fn(() => new Promise<Doc>((resolve) => (release = resolve)));
      const api = fakeApi({ docsSave: slow as never });
      const { result } = await open(api);
      act(() => result.current.onChange('typed'));
      await advance(AUTOSAVE_MS);
      expect(result.current.status).toBe('saving');

      // The file already has our new text while the save has not reported back yet.
      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('h1'), content: 'typed' });
      act(() => external());
      await advance(150);
      expect(api.docsRead).toHaveBeenCalledTimes(1); // only the first read: not looked at yet

      await act(async () => release(doc('h1')));
      await advance(0);
      expect(result.current.status).toBe('saved');
      expect(result.current.initialText).toBe('hello');
    });

    it('says the file is gone when it was deleted', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      vi.mocked(api.docsRead).mockRejectedValueOnce({ code: 'not_found', entity: 'doc' });
      act(() => external());
      await advance(150);
      expect(result.current.status).toBe('missing');
    });

    it('recovers when the file comes back', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      vi.mocked(api.docsRead).mockRejectedValueOnce({ code: 'not_found', entity: 'doc' });
      act(() => external());
      await advance(150);
      expect(result.current.status).toBe('missing');

      vi.mocked(api.docsRead).mockResolvedValueOnce({ doc: doc('h5'), content: 'back again' });
      act(() => external());
      await advance(150);
      expect(result.current.status).toBe('saved');
      expect(result.current.initialText).toBe('back again');
    });

    it('takes the new title and path when only the name changed', async () => {
      const api = fakeApi();
      const { result } = await open(api);
      vi.mocked(api.docsRead).mockResolvedValueOnce({
        doc: doc('h0', 'Renamed'),
        content: 'hello',
      });
      const before = result.current.version;
      act(() => external());
      await advance(150);
      expect(result.current.doc?.title).toBe('Renamed');
      expect(result.current.version).toBe(before);
    });

    it('ignores other docs and other kinds of items', async () => {
      const api = fakeApi();
      await open(api);
      const reads = vi.mocked(api.docsRead).mock.calls.length;
      act(() => external('other-doc'));
      act(() => announce({ entity: 'todo', ids: ['d1'] }));
      await advance(300);
      expect(vi.mocked(api.docsRead).mock.calls.length).toBe(reads);
    });

    it('several events together are looked at once', async () => {
      const api = fakeApi();
      await open(api);
      const reads = vi.mocked(api.docsRead).mock.calls.length;
      for (let n = 0; n < 5; n += 1) {
        act(() => external());
        await advance(20);
      }
      await advance(200);
      expect(vi.mocked(api.docsRead).mock.calls.length).toBe(reads + 1);
    });
  });
});
