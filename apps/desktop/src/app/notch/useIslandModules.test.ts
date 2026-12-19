import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { IslandModules, IslandModulesApi } from '@/lib/ipc/islandModules';
import { useIslandModules } from './useIslandModules';

function fakeApi(stored: unknown) {
  let push: (value: IslandModules) => void = () => {};
  const api: IslandModulesApi = {
    get: () => Promise.resolve(stored as IslandModules),
    set: (value) => Promise.resolve(value),
    onChanged: (callback) => {
      push = callback;
      return Promise.resolve(() => {});
    },
  };
  return { api, push: (value: IslandModules) => push(value) };
}

describe('useIslandModules', () => {
  it('shows every tab until the stored choice is read', async () => {
    const { api } = fakeApi({ order: ['docs'], hidden: ['notes'] });
    const { result } = renderHook(() => useIslandModules(api));
    expect(result.current).toEqual({ order: [], hidden: [] });
    await act(async () => {});
    expect(result.current).toEqual({ order: ['docs'], hidden: ['notes'] });
  });

  it('keeps the default when the stored value is not a choice', async () => {
    const { api } = fakeApi('broken');
    const { result } = renderHook(() => useIslandModules(api));
    await act(async () => {});
    expect(result.current).toEqual({ order: [], hidden: [] });
  });

  it('follows Settings', async () => {
    const { api, push } = fakeApi({ order: [], hidden: [] });
    const { result } = renderHook(() => useIslandModules(api));
    await act(async () => {});
    act(() => push({ order: [], hidden: ['docs'] }));
    expect(result.current.hidden).toEqual(['docs']);
  });
});
