import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCheckins, type CheckinsState } from '@/features/checkin/useCheckins';
import { useDocs, type DocsState } from '@/features/docs/useDocs';
import type { Filter } from '@/features/findings/groups';
import { useFindings, type FindingsState } from '@/features/findings/useFindings';
import { useNotes, type NotesState } from '@/features/notes/useNotes';
import { useReminders, type RemindersState } from '@/features/reminders/useReminders';
import type { PanelTab } from '@/features/spaces/PanelTabs';
import { useSpaceHotkeys } from '@/features/spaces/useSpaceHotkeys';
import { useLocalNow } from '@/features/todos/useLocalNow';
import { useWorkspace, type Workspace } from '@/features/todos/useWorkspace';
import type { LocalNow } from '@/features/todos/due';
import { tauriDataApi, type DataApi, type SearchHit } from '@/lib/ipc/data';
import { tauriFindingsApi, type FindingsApi } from '@/lib/ipc/findings';

/** The tab a search result of each kind lives in. */
const TAB_OF_KIND: Record<SearchHit['kind'], PanelTab> = {
  todo: 'todos',
  note: 'notes',
  doc: 'docs',
};

/** What the notch and the sticky panel share: the data, the tab, search, and the Space hotkeys. */
export interface PanelSession {
  workspace: Workspace;
  notes: NotesState;
  docs: DocsState;
  checkins: CheckinsState;
  findings: FindingsState;
  reminders: RemindersState;
  now: LocalNow;
  tab: PanelTab;
  setTab: (tab: PanelTab) => void;
  searching: boolean;
  setSearching: (searching: boolean) => void;
  /** The todo that is open in place of what the panel shows (D-198). */
  openTodo: string | null;
  showTodo: (id: string) => void;
  closeTodo: () => void;
  /**
   * Opens a search result: its Space and its tab, and leaves the search. A doc opens in the editor. A todo opens over the
   * search, which is there again afterwards.
   */
  openHit: (hit: SearchHit) => void;
  /** Shows findings that wait for the person: those of a Space, or the list a finding is in. */
  showAnswered: (where: Answered) => void;
  /** Goes up each time something outside the panel opened a tab of it, which may be the one it had. */
  called: number;
  /** Text waiting to be turned into tasks ("Make tasks" on a note or a scan). */
  incomingTasks: string | null;
  /** Shows the Todos tab with a preview of the tasks `text` would make (smart paste). */
  makeTasks: (text: string) => void;
  /** Quick add took `incomingTasks`. */
  takeIncomingTasks: () => void;
}

/** Where the findings are that wait for the person. */
export interface Answered {
  spaceId?: string | null;
  findingId?: string | null;
  /** What is shown; ready to check unless given, or what the finding is by now. */
  filter?: Filter;
}

/** The state of one panel window. Each window has its own session, so tabs are not shared. */
export function usePanelSession(
  api: DataApi = tauriDataApi,
  findingsApi: FindingsApi = tauriFindingsApi,
): PanelSession {
  const workspace = useWorkspace(api);
  const reminders = useReminders(api);
  const now = useLocalNow();
  const shownSpace = workspace.activeSpace?.id;
  useEffect(() => {
    // Only for "New note" in the menu bar, which uses the first Space when it does not know.
    if (shownSpace) api.spacesSetShown(shownSpace).catch(() => undefined);
  }, [api, shownSpace]);
  const notes = useNotes(api, workspace.activeSpace?.id ?? null);
  const docs = useDocs(api, workspace.activeSpace?.id ?? null);
  const checkins = useCheckins(api, useTranslation().i18n.language);
  const [tab, putTab] = useState<PanelTab>('todos');
  const [openTodo, showTodo] = useState<string | null>(null);
  const closeTodo = useCallback(() => showTodo(null), []);
  // Whatever else the panel is asked to show takes the place of an open todo, which saves itself when it goes.
  const setTab = useCallback((next: PanelTab) => {
    showTodo(null);
    putTab(next);
  }, []);
  const findings = useFindings(findingsApi, workspace.activeSpace?.id ?? null, tab === 'findings');
  const [searching, putSearching] = useState(false);
  const setSearching = useCallback((on: boolean) => {
    showTodo(null);
    putSearching(on);
  }, []);
  const [called, setCalled] = useState(0);
  const [incomingTasks, setIncomingTasks] = useState<string | null>(null);
  useSpaceHotkeys(workspace.spaces, workspace.selectSpace);

  // Another Space: the todo belongs to the one before.
  const [lastSpace, setLastSpace] = useState(shownSpace);
  if (shownSpace !== lastSpace) {
    setLastSpace(shownSpace);
    if (lastSpace !== undefined && openTodo !== null) showTodo(null);
  }

  const { selectSpace } = workspace;
  const { open: openDoc } = docs;
  const openHit = useCallback(
    (hit: SearchHit) => {
      if (hit.kind === 'todo') {
        showTodo(hit.id);
        return;
      }
      selectSpace(hit.spaceId);
      setTab(TAB_OF_KIND[hit.kind]);
      setSearching(false);
      // The editor is a window of its own; the Docs tab behind it shows a failure to open it.
      if (hit.kind === 'doc') openDoc({ id: hit.id });
    },
    [selectSpace, setTab, setSearching, openDoc],
  );

  const { setFilter, setSpot } = findings;
  const showAnswered = useCallback(
    ({ spaceId, findingId, filter = 'fixed' }: Answered) => {
      setTab('findings');
      setSearching(false);
      setFilter(filter);
      if (spaceId) selectSpace(spaceId);
      if (!findingId) return;
      // It may be gone by now; then the Space stays.
      findingsApi.get(findingId).then(
        (finding) => {
          selectSpace(finding.spaceId);
          // It may have been checked or returned since the message.
          if (finding.state !== 'draft') setFilter(finding.state);
          setSpot(finding.id);
        },
        () => undefined,
      );
    },
    [findingsApi, selectSpace, setTab, setSearching, setFilter, setSpot],
  );
  const { choose } = findings.testing;
  useEffect(() => {
    let gone = false;
    const offs: (() => void)[] = [];
    const heard = [
      findingsApi.onReady((findingId) => {
        setCalled((count) => count + 1);
        showAnswered({ findingId });
      }),
      findingsApi.onTesting((start) => {
        setCalled((count) => count + 1);
        setTab('findings');
        setSearching(false);
        if (start) choose();
      }),
    ];
    for (const one of heard) {
      one.then(
        (stop) => {
          if (gone) stop();
          else offs.push(stop);
        },
        () => undefined,
      );
    }
    return () => {
      gone = true;
      offs.forEach((stop) => stop());
    };
  }, [findingsApi, showAnswered, setTab, setSearching, choose]);

  const makeTasks = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      setSearching(false);
      setTab('todos');
      setIncomingTasks(text);
    },
    [setTab, setSearching],
  );
  const takeIncomingTasks = useCallback(() => setIncomingTasks(null), []);

  return {
    workspace,
    notes,
    docs,
    checkins,
    findings,
    reminders,
    now,
    tab,
    setTab,
    searching,
    setSearching,
    openTodo,
    showTodo,
    closeTodo,
    openHit,
    showAnswered,
    called,
    incomingTasks,
    makeTasks,
    takeIncomingTasks,
  };
}
