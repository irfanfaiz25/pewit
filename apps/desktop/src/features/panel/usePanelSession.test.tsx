import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DataApi, SearchHit } from '@/lib/ipc/data';
import type { FindingsApi } from '@/lib/ipc/findings';
import { aFinding, aFindingsApi } from '@/test/findings';
import { usePanelSession, type PanelSession } from './usePanelSession';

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
  private: false,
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

  it('opening a todo result opens it over the search, which stays', async () => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => {
      result.current.setTab('notes');
      result.current.setSearching(true);
    });
    act(() => result.current.openHit(hit('todo', 'b')));
    expect(result.current.openTodo).toBe('x');
    expect(result.current.searching).toBe(true);
    expect(result.current.tab).toBe('notes');
    // It is of another Space, which is not a reason to go there.
    expect(result.current.workspace.activeSpace?.id).toBe('a');
    act(() => result.current.closeTodo());
    expect(result.current.searching).toBe(true);
  });

  it.each<[string, (session: PanelSession) => void]>([
    ['another tab', (session) => session.setTab('notes')],
    ['the search', (session) => session.setSearching(true)],
    ['another Space', (session) => session.workspace.selectSpace('b')],
    ['Make tasks', (session) => session.makeTasks('a')],
    ['findings', (session) => session.showAnswered({ spaceId: 'a' })],
    ['a note found by the search', (session) => session.openHit(hit('note', 'a'))],
  ])('%s takes the place of an open todo', async (_, happens) => {
    const { result } = renderHook(() => usePanelSession(fakeApi()));
    await waitFor(() => expect(result.current.workspace.activeSpace?.id).toBe('a'));
    act(() => result.current.showTodo('t1'));
    expect(result.current.openTodo).toBe('t1');
    act(() => happens(result.current));
    expect(result.current.openTodo).toBeNull();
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

  it('the menu bar opens the Findings tab, to choose where to test or for the end of it', async () => {
    let asked: (choose: boolean) => void = () => {};
    const findings: FindingsApi = aFindingsApi({
      any: vi.fn(() => Promise.resolve(false)),
      onTesting: vi.fn<FindingsApi['onTesting']>((callback) => {
        asked = callback;
        return Promise.resolve(() => {});
      }),
    });
    const { result } = renderHook(() => usePanelSession(fakeApi(), findings));
    await waitFor(() => expect(result.current.workspace.loading).toBe(false));
    act(() => result.current.setSearching(true));
    act(() => asked(false));
    expect(result.current.tab).toBe('findings');
    expect(result.current.searching).toBe(false);
    expect(result.current.findings.testing.choosing).toBe(false);
    expect(result.current.called).toBe(1);
    act(() => asked(true));
    expect(result.current.findings.testing.choosing).toBe(true);
    expect(result.current.findings.any).toBe(true); // the first finding is still to come
    expect(result.current.called).toBe(2);
  });

  it('a click on the message about what is ready shows it, in the Space of that finding', async () => {
    const api = fakeApi();
    let ready: (id: string | null) => void = () => {};
    const findings: FindingsApi = aFindingsApi({
      get: vi.fn((id: string) =>
        id === 'gone'
          ? Promise.reject(new Error('not found'))
          : Promise.resolve(
              aFinding({
                id,
                spaceId: 'b',
                state: id === 'asked' ? 'open' : id === 'checked' ? 'done' : 'fixed',
              }),
            ),
      ),
      onReady: vi.fn((callback: (id: string | null) => void) => {
        ready = callback;
        return Promise.resolve(() => {});
      }),
    });
    const { result } = renderHook(() => usePanelSession(api, findings));
    await waitFor(() => expect(result.current.workspace.activeSpace?.id).toBe('a'));
    act(() => ready('f1'));
    expect(result.current.tab).toBe('findings');
    expect(result.current.findings.filter).toBe('fixed');
    await waitFor(() => expect(result.current.workspace.activeSpace?.id).toBe('b'));
    // And marks it in the list.
    expect(result.current.findings.spot).toBe('f1');
    // One that waits for an answer is not among those to check.
    act(() => ready('asked'));
    await waitFor(() => expect(result.current.findings.filter).toBe('open'));
    // One that was checked since is among those that are done.
    act(() => ready('checked'));
    await waitFor(() => expect(result.current.findings.filter).toBe('done'));
    // One that is gone by now changes nothing about where the person is.
    act(() => ready('gone'));
    await waitFor(() => expect(findings.get).toHaveBeenCalledWith('gone'));
    expect(result.current.workspace.activeSpace?.id).toBe('b');
    // From Home the Space is known.
    act(() => result.current.showAnswered({ spaceId: 'a' }));
    expect(result.current.workspace.activeSpace?.id).toBe('a');
    act(() => result.current.showAnswered({ spaceId: 'b', filter: 'open' }));
    expect(result.current.findings.filter).toBe('open');
  });
});
