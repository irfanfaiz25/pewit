import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UsageApi, UsageSource } from '@/lib/ipc/usage';
import { labelFor, useSources } from './useSources';

function fakeApi(initial: UsageSource[] = []) {
  let stored = initial;
  const api = {
    sourcesGet: vi.fn(() => Promise.resolve(stored)),
    sourcesSet: vi.fn((list: UsageSource[]) => {
      stored = list;
      return Promise.resolve(list);
    }),
    sourcePick: vi.fn(() => Promise.resolve<string | null>('/Users/me/.claude-work/')),
    sourcesDetect: vi.fn(() => Promise.resolve<UsageSource[]>([])),
  };
  return api as unknown as UsageApi & typeof api;
}

describe('labelFor', () => {
  it('uses the last folder name, cut to fit, and keeps names different', () => {
    expect(labelFor('/a/b/work/', [])).toBe('work');
    expect(labelFor('/a/.claude-work', [])).toBe('claude-work');
    expect(labelFor('/a/work', ['Work'])).toBe('work 2');
    expect(labelFor('/a/' + 'x'.repeat(40), [])).toHaveLength(20);
    expect(labelFor('/', [])).toBe('Logs');
  });

  it('never gives the names of the usual places', () => {
    expect(labelFor('/a/claude', [])).toBe('claude 2');
    expect(labelFor('/a/Codex', [])).toBe('Codex 2');
  });
});

describe('useSources', () => {
  it('reads nothing while it is not active', () => {
    const api = fakeApi();
    renderHook(() => useSources(api, false));
    expect(api.sourcesGet).not.toHaveBeenCalled();
  });

  it('reads the list when active', async () => {
    const api = fakeApi([{ label: 'APX', path: '/a' }]);
    const { result } = renderHook(() => useSources(api, true));
    await waitFor(() => expect(result.current.list).toHaveLength(1));
  });

  it('adds a picked folder with a name made from it, and ignores a cancelled dialog', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => useSources(api, true));
    await act(() => result.current.add());
    expect(api.sourcesSet).toHaveBeenCalledWith([
      { label: 'claude-work', path: '/Users/me/.claude-work/' },
    ]);
    api.sourcePick.mockResolvedValueOnce(null);
    await act(() => result.current.add());
    expect(api.sourcesSet).toHaveBeenCalledTimes(1);
  });

  it('adds the APX profiles found, or says none were new', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => useSources(api, true));
    await act(() => result.current.addProfiles());
    expect(result.current.noneFound).toBe(true);
    expect(api.sourcesSet).not.toHaveBeenCalled();
    api.sourcesDetect.mockResolvedValueOnce([{ label: 'APX', path: '/p1' }]);
    await act(() => result.current.addProfiles());
    expect(api.sourcesSet).toHaveBeenCalledWith([{ label: 'APX', path: '/p1' }]);
    expect(result.current.noneFound).toBe(false);
  });

  it('renames only when the name changed, and removes', async () => {
    const api = fakeApi([
      { label: 'A', path: '/a' },
      { label: 'B', path: '/b' },
    ]);
    const { result } = renderHook(() => useSources(api, true));
    await waitFor(() => expect(result.current.list).toHaveLength(2));
    await act(() => result.current.rename(0, ' A '));
    expect(api.sourcesSet).not.toHaveBeenCalled();
    await act(() => result.current.rename(0, 'Work'));
    expect(api.sourcesSet).toHaveBeenLastCalledWith([
      { label: 'Work', path: '/a' },
      { label: 'B', path: '/b' },
    ]);
    await act(() => result.current.remove(1));
    expect(api.sourcesSet).toHaveBeenLastCalledWith([{ label: 'Work', path: '/a' }]);
  });

  it('says so when a change is refused', async () => {
    const api = fakeApi();
    api.sourcesSet.mockRejectedValueOnce(new Error('invalid'));
    const { result } = renderHook(() => useSources(api, true));
    await act(() => result.current.add());
    expect(result.current.failed).toBe(true);
    expect(result.current.busy).toBe(false);
  });
});
