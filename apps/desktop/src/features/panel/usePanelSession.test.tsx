import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, SearchHit } from '@/lib/ipc/data';
import { usePanelSession } from './usePanelSession';

const space = (id: string) => ({
  id,
  name: id,
  color: 'sage' as const,
  position: 1,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
});

function fakeApi() {
  return {
    spacesList: vi.fn(() => Promise.resolve([space('a'), space('b')])),
    todosList: vi.fn(() => Promise.resolve([])),
    todosCounts: vi.fn(() => Promise.resolve({ today: 0, upcoming: 0, open: 0, done: 0 })),
    notesList: vi.fn(() => Promise.resolve([])),
    onChanged: vi.fn(() => Promise.resolve(() => {})),
  } as unknown as DataApi;
}

const hit = (kind: SearchHit['kind'], spaceId: string): SearchHit => ({
  kind,
  id: 'x',
  spaceId,
  title: 't',
  snippet: '',
});

describe('usePanelSession', () => {
  it('starts on the todos tab with search closed', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    expect(result.current.tab).toBe('todos');
    expect(result.current.searching).toBe(false);
  });

  it('opening a note result switches to its Space and the notes tab and leaves the search', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.setSearching(true));
    expect(result.current.searching).toBe(true);

    act(() => result.current.openHit(hit('note', 'b')));
    expect(result.current.tab).toBe('notes');
    expect(result.current.searching).toBe(false);
    await waitFor(() => expect(result.current.workspace.activeSpace?.id).toBe('b'));
  });

  it('opening a todo result goes back to the todos tab', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.setTab('notes'));
    act(() => result.current.openHit(hit('todo', 'a')));
    expect(result.current.tab).toBe('todos');
  });
});
