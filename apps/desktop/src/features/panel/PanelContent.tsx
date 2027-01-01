import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckinBanner } from '@/features/checkin/CheckinBanner';
import { CheckinSection } from '@/features/checkin/CheckinSection';
import { CaptureCard } from '@/features/capture/CaptureCard';
import type { CaptureController } from '@/features/capture/useCapture';
import { DocsSection } from '@/features/docs/DocsSection';
import { FindingsSection } from '@/features/findings/FindingsSection';
import { NotesSection } from '@/features/notes/NotesSection';
import { RemindersBar } from '@/features/reminders/RemindersBar';
import { SearchView } from '@/features/search/SearchView';
import { tabId, tabPanelId } from '@/features/spaces/PanelTabs';
import { islandNotice } from '@/features/share/islandNotice';
import { useShares } from '@/features/share/useShares';
import { TodoView } from '@/features/todos/open/TodoView';
import { TodoSection } from '@/features/todos/TodoSection';
import { tauriDataApi, type DataApi } from '@/lib/ipc/data';
import { tauriIslandApi } from '@/lib/ipc/island';
import { tauriShareApi } from '@/lib/ipc/share';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { Behind } from './Behind';
import type { PanelSession } from './usePanelSession';

interface PanelContentProps {
  session: PanelSession;
  capture: CaptureController;
  api?: DataApi;
  /**
   * Lets a panel animate each part in (`index` is its place in the stagger). The default shows
   * the part as it is.
   */
  reveal?: (index: number, node: ReactNode) => ReactNode;
  /** Shown under the todos or notes only (for example development timings). */
  footer?: ReactNode;
  /** The island's Home tab: shown in place of the chosen tab's content while it is given. */
  home?: ReactNode;
  /** Which of the notch's own tabs `home` is (for the tab panel's id): Home by default, Code, Timer or Music. */
  homeKey?: 'home' | 'code' | 'timer' | 'prayer' | 'music';
  /** The lapwing marks now in the list of todos (the notch, unless it is Off in Settings). */
  bird?: boolean;
}

/**
 * What a panel shows under its header: the capture result when there is one, otherwise the
 * search, otherwise the todos or the notes. One place, so a new tab (Docs) is added once.
 */
export function PanelContent({
  session,
  capture,
  api = tauriDataApi,
  reveal,
  footer,
  home,
  homeKey = 'home',
  bird,
}: PanelContentProps) {
  const {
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
    incomingTasks,
    makeTasks,
    takeIncomingTasks,
  } = session;
  const { t, i18n } = useTranslation();
  // A panel has no room for a notice of its own, so the island says what happened to a link.
  const shares = useShares(tauriShareApi, {
    onNotice: (notice) => {
      const { title, detail } = islandNotice(notice, t, i18n.language);
      void tauriIslandApi.show(title, detail).catch(() => {});
    },
  });
  const showCard = capture.state.status === 'done' || capture.state.status === 'error';
  const activeSpaceId = workspace.activeSpace?.id;
  const saveNote = useCallback(
    async (text: string) => {
      if (!activeSpaceId) return false;
      try {
        await api.notesCreate({ spaceId: activeSpaceId, body: text });
        return true;
      } catch {
        return false;
      }
    },
    [api, activeSpaceId],
  );

  if (showCard) {
    return (
      <CaptureCard
        capture={capture}
        onSaveNote={saveNote}
        onMakeTasks={(text) => {
          capture.dismiss();
          makeTasks(text);
        }}
      />
    );
  }
  const shown = searching ? (
    <SearchView
      api={api}
      spaces={workspace.spaces}
      onOpen={openHit}
      onClose={() => setSearching(false)}
    />
  ) : (
    <>
      <RemindersBar
        reminders={reminders}
        now={now}
        firedOnly={home !== undefined || tab !== 'todos'}
        onOpenTodo={showTodo}
      />
      {tab !== 'checkin' && home === undefined && (
        <CheckinBanner checkins={checkins} onOpen={() => setTab('checkin')} />
      )}
      {home !== undefined ? (
        <div
          role="tabpanel"
          id={`panel-tabpanel-${homeKey}`}
          aria-labelledby={`panel-tab-${homeKey}`}
          className="flex min-h-0 flex-1 flex-col"
        >
          {home}
        </div>
      ) : null}
      {home === undefined && (
        <div
          role="tabpanel"
          id={tabPanelId(tab)}
          aria-labelledby={tabId(tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          {tab === 'notes' ? (
            <NotesSection
              state={notes}
              reminders={reminders}
              spaces={workspace.spaces}
              now={now}
              reveal={reveal}
              onMakeTasks={makeTasks}
              shares={shares}
            />
          ) : tab === 'docs' ? (
            <DocsSection state={docs} reveal={reveal} shares={shares} />
          ) : tab === 'findings' ? (
            <FindingsSection
              state={findings}
              space={workspace.activeSpace}
              spaces={workspace.spaces}
              shares={shares}
              reveal={reveal}
            />
          ) : tab === 'checkin' ? (
            <CheckinSection
              checkins={checkins}
              onOpenSettings={() => void tauriSettingsWindowApi.open()}
            />
          ) : (
            <TodoSection
              workspace={workspace}
              reminders={reminders}
              api={api}
              now={now}
              onOpenTodo={showTodo}
              reveal={reveal}
              incoming={incomingTasks}
              onIncomingTaken={takeIncomingTasks}
              shares={shares}
              bird={bird}
            />
          )}
        </div>
      )}
      {footer}
    </>
  );
  const from = searching
    ? 'search'
    : home !== undefined
      ? homeKey === 'home'
        ? 'home'
        : 'back'
      : tab === 'todos'
        ? 'todos'
        : 'back';
  return (
    <>
      <Behind hidden={Boolean(openTodo)} opened={openTodo ?? null}>
        {shown}
      </Behind>
      {openTodo && (
        <TodoView
          key={openTodo}
          id={openTodo}
          from={from}
          api={api}
          now={now}
          workspace={workspace}
          onClose={closeTodo}
        />
      )}
    </>
  );
}
