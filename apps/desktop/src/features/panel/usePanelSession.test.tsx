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
    spacesSetShown: vi.fn(() => Promise.resolve()),
    todosList: vi.fn(() => Promise.resolve([])),
    todosCounts: vi.fn(() => Promise.resolve({ today: 0, upcoming: 0, open: 0, done: 0 })),
    todosSortsGet: vi.fn(() => Promise.resolve({})),
    todosDoneHiddenGet: vi.fn(() => Promise.resolve([])),
    stepsCounts: vi.fn(() => Promise.resolve([])),
    seriesBadges: vi.fn(() => Promise.resolve([])),
    notesList: vi.fn(() => Promise.resolve([])),
    remindersList: vi.fn(() => Promise.resolve([])),
    docsList: vi.fn(() => Promise.resolve([])),
    docsOpen: vi.fn(() => Promise.resolve()),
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
  it('tells which Space it shows, for a new note from the menu bar', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => usePanelSession(api));
    await waitFor(() => expect(api.spacesSetShown).toHaveBeenLastCalledWith('a'));
    act(() => result.current.workspace.selectSpace('b'));
    await waitFor(() => expect(api.spacesSetShown).toHaveBeenLastCalledWith('b'));
  });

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

  it('Make tasks goes to the todos tab, leaves the search and hands the text over once', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    act(() => {
      result.current.setTab('notes');
      result.current.setSearching(true);
    });
    act(() => result.current.makeTasks('a\nb'));
    expect(result.current.tab).toBe('todos');
    expect(result.current.searching).toBe(false);
    expect(result.current.incomingTasks).toBe('a\nb');
    act(() => result.current.takeIncomingTasks());
    expect(result.current.incomingTasks).toBeNull();
    act(() => result.current.makeTasks('   '));
    expect(result.current.incomingTasks).toBeNull();
  });

  it('opening a todo result goes back to the todos tab', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.setTab('notes'));
    act(() => result.current.openHit(hit('todo', 'a')));
    expect(result.current.tab).toBe('todos');
  });

  it('opening a doc result goes to its Space, shows the Docs tab and opens the editor', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => usePanelSession(api));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.setSearching(true));

    act(() => result.current.openHit({ ...hit('doc', 'b'), id: 'doc-7' }));
    expect(result.current.tab).toBe('docs');
    expect(result.current.searching).toBe(false);
    expect(api.docsOpen).toHaveBeenCalledWith('doc-7');
    await waitFor(() => expect(result.current.workspace.activeSpace?.id).toBe('b'));
  });

  it('shows why the editor could not be opened, on the Docs tab it switched to', async () => {
    const api = fakeApi();
    vi.mocked(api.docsOpen).mockRejectedValueOnce({ code: 'not_found', entity: 'doc' });
    const { result } = renderHook(() => usePanelSession(api));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.openHit({ ...hit('doc', 'a'), id: 'gone' }));
    await waitFor(() =>
      expect(result.current.docs.error).toEqual({ code: 'not_found', entity: 'doc' }),
    );
  });

  it('todo and note results do not open a window', async () => {
    const api = fakeApi();
    const { result } = renderHook(() => usePanelSession(api));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.openHit(hit('todo', 'a')));
    act(() => result.current.openHit(hit('note', 'a')));
    expect(api.docsOpen).not.toHaveBeenCalled();
  });
});
