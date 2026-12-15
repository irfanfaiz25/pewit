import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, Doc } from '@/lib/ipc/data';
import { useDocs } from './useDocs';

const doc = (id: string, spaceId = 'a'): Doc => ({
  id,
  spaceId,
  title: id,
  path: `Work/${id}.md`,
  contentHash: 'h',
  createdAt: 0,
  updatedAt: 0,
});

function fakeApi(overrides: Partial<DataApi> = {}) {
  let emit: () => void = () => {};
  const api = {
    docsList: vi.fn(() => Promise.resolve([doc('one'), doc('two')])),
    docsCreate: vi.fn(() => Promise.resolve(doc('new'))),
    docsDelete: vi.fn(() => Promise.resolve(doc('one'))),
    docsRestore: vi.fn(() => Promise.resolve(doc('one'))),
    onChanged: vi.fn((callback: () => void) => {
      emit = callback;
      return Promise.resolve(() => {});
    }),
    ...overrides,
  } as unknown as DataApi;
  return { api, emit: () => emit() };
}

describe('useDocs', () => {
  it('loads the docs of the Space', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(api.docsList).toHaveBeenCalledWith('a');
    expect(result.current.docs.map((item) => item.id)).toEqual(['one', 'two']);
  });

  it('shows nothing and asks for nothing without a Space', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useDocs(api, null));
    expect(result.current.docs).toEqual([]);
    let created = true;
    await act(async () => {
      created = await result.current.create('x');
    });
    expect(created).toBe(false);
    expect(api.docsList).not.toHaveBeenCalled();
    expect(api.docsCreate).not.toHaveBeenCalled();
  });

  it('reloads when something changes', async () => {
    const { api, emit } = fakeApi();
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = vi.mocked(api.docsList).mock.calls.length;
    emit();
    await waitFor(() => expect(vi.mocked(api.docsList).mock.calls.length).toBeGreaterThan(before));
  });

  it('creates a doc in the Space and reports success', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let created = false;
    await act(async () => {
      created = await result.current.create('Plan');
    });
    expect(created).toBe(true);
    expect(api.docsCreate).toHaveBeenCalledWith({ spaceId: 'a', title: 'Plan' });
  });

  it('keeps the error and returns false when creating fails', async () => {
    const { api } = fakeApi({
      docsCreate: vi.fn(() => Promise.reject({ code: 'invalid', field: 'title', reason: 'empty' })),
    });
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let created = true;
    await act(async () => {
      created = await result.current.create(' ');
    });
    expect(created).toBe(false);
    expect(result.current.error).toEqual({ code: 'invalid', field: 'title', reason: 'empty' });
  });

  it('deletes at once with an undo offer that restores the doc', async () => {
    const { api } = fakeApi();
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const first = result.current.docs[0];
    if (!first) throw new Error('expected a doc');

    act(() => result.current.remove(first));
    expect(result.current.docs.map((item) => item.id)).toEqual(['two']);
    await waitFor(() => expect(result.current.lastDeleted?.id).toBe('one'));

    act(() => result.current.undoDelete());
    expect(api.docsRestore).toHaveBeenCalledWith('one');
    expect(result.current.lastDeleted).toBeNull();
  });

  it('reloads the list when a delete fails', async () => {
    const { api } = fakeApi({ docsDelete: vi.fn(() => Promise.reject({ code: 'storage' })) });
    const { result } = renderHook(() => useDocs(api, 'a'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const first = result.current.docs[0];
    if (!first) throw new Error('expected a doc');
    act(() => result.current.remove(first));
    await waitFor(() => expect(result.current.error).toEqual({ code: 'storage' }));
    await waitFor(() => expect(result.current.docs).toHaveLength(2));
  });
});
