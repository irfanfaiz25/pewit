import { useCallback, type ReactNode } from 'react';
import { CheckinBanner } from '@/features/checkin/CheckinBanner';
import { CheckinSection } from '@/features/checkin/CheckinSection';
import { CaptureCard } from '@/features/capture/CaptureCard';
import type { CaptureController } from '@/features/capture/useCapture';
import { DocsSection } from '@/features/docs/DocsSection';
import { NotesSection } from '@/features/notes/NotesSection';
import { RemindersBar } from '@/features/reminders/RemindersBar';
import { SearchView } from '@/features/search/SearchView';
import { tabId, tabPanelId } from '@/features/spaces/PanelTabs';
import { TodoSection } from '@/features/todos/TodoSection';
import { tauriDataApi, type DataApi } from '@/lib/ipc/data';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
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
}: PanelContentProps) {
  const {
    workspace,
    notes,
    docs,
    checkins,
    reminders,
    now,
    tab,
    setTab,
    searching,
    setSearching,
    openHit,
    incomingTasks,
    makeTasks,
    takeIncomingTasks,
  } = session;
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
  if (searching) {
    return (
      <SearchView
        api={api}
        spaces={workspace.spaces}
        onOpen={openHit}
        onClose={() => setSearching(false)}
      />
    );
  }
  return (
    <>
      <RemindersBar reminders={reminders} now={now} />
      {tab !== 'checkin' && <CheckinBanner checkins={checkins} onOpen={() => setTab('checkin')} />}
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
          />
        ) : tab === 'docs' ? (
          <DocsSection state={docs} reveal={reveal} />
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
            reveal={reveal}
            incoming={incomingTasks}
            onIncomingTaken={takeIncomingTasks}
          />
        )}
      </div>
      {footer}
    </>
  );
}
