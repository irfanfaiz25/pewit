import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { NotesSection } from '@/features/notes/NotesSection';
import { useNotes } from '@/features/notes/useNotes';
import { SearchView } from '@/features/search/SearchView';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { useSpaceHotkeys } from '@/features/spaces/useSpaceHotkeys';
import { PanelTabs, tabId, tabPanelId, type PanelTab } from '@/features/spaces/PanelTabs';
import { TodoSection } from '@/features/todos/TodoSection';
import { useLocalNow } from '@/features/todos/useLocalNow';
import { useWorkspace } from '@/features/todos/useWorkspace';
import { tauriDataApi, type SearchHit } from '@/lib/ipc/data';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriStickyApi } from '@/lib/ipc/sticky';
import { CaptureCard } from '@/app/notch/CaptureCard';
import { useCapture } from '@/app/notch/useCapture';
import { useSticky } from './useSticky';

/**
 * The sticky panel: a note that floats on the desk. Paper or Ink like everything else, with a
 * strip of tape, and a slight tilt while you are not using it. Drag it by the header, resize it
 * with the grip, pin it above other windows.
 */
export function StickyPanel() {
  const { t } = useTranslation();
  const sticky = useSticky(tauriStickyApi);
  const capture = useCapture(tauriCaptureApi);
  const workspace = useWorkspace(tauriDataApi);
  const now = useLocalNow();
  const notes = useNotes(tauriDataApi, workspace.activeSpace?.id ?? null);
  const [tab, setTab] = useState<PanelTab>('todos');
  const [searching, setSearching] = useState(false);
  useSpaceHotkeys(workspace.spaces, workspace.selectSpace);
  const openHit = (hit: SearchHit) => {
    workspace.selectSpace(hit.spaceId);
    setTab(hit.kind === 'todo' ? 'todos' : 'notes');
    setSearching(false);
  };

  if (!sticky.info) return null;
  const { info } = sticky;
  const showCard = capture.state.status === 'done' || capture.state.status === 'error';
  // Straight while in use (focused or being resized), crooked while it just sits there.
  const tilt = sticky.focused || sticky.resizing ? 0 : -1.2;

  return (
    <div className="fixed inset-0 p-3">
      <div
        className="bg-paper text-ink border-line relative flex h-full flex-col rounded-xl border"
        style={{ transform: `rotate(${tilt}deg)`, transition: 'transform var(--motion-base)' }}
      >
        <span
          aria-hidden="true"
          className="absolute -top-2.5 left-1/2 h-5 w-20 -translate-x-1/2 rotate-2 rounded-sm opacity-90"
          style={{ background: 'var(--pill-butter-bg)' }}
        />

        <header
          data-tauri-drag-region
          className="flex shrink-0 cursor-grab items-center justify-between px-4 pt-4 pb-2 active:cursor-grabbing"
        >
          <PanelTabs active={tab} onChange={setTab} inactiveClass="text-ink-2" />
          <span data-tauri-drag-region className="flex-1 self-stretch" />
          <div className="flex items-center gap-1">
            <span className="mr-1">
              <SpaceMenu workspace={workspace} api={tauriDataApi} />
            </span>
            <IconButton icon="search" label={t('search.open')} onClick={() => setSearching(true)} />
            <IconButton
              icon="scan"
              label={t('capture.scan')}
              onClick={() => void capture.start()}
            />
            <IconButton
              icon="pin"
              label={info.pinned ? t('sticky.unpin') : t('sticky.pin')}
              pressed={info.pinned}
              onClick={sticky.togglePinned}
            />
            <IconButton icon="close" label={t('sticky.hide')} onClick={sticky.hide} />
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pb-2">
          {showCard ? (
            <CaptureCard capture={capture} />
          ) : searching ? (
            <SearchView
              api={tauriDataApi}
              spaces={workspace.spaces}
              onOpen={openHit}
              onClose={() => setSearching(false)}
            />
          ) : (
            <>
              <div
                role="tabpanel"
                id={tabPanelId(tab)}
                aria-labelledby={tabId(tab)}
                className="flex min-h-0 flex-1 flex-col"
              >
                {tab === 'notes' ? (
                  <NotesSection state={notes} />
                ) : (
                  <TodoSection workspace={workspace} api={tauriDataApi} now={now} />
                )}
              </div>
            </>
          )}
        </div>

        <footer className="flex shrink-0 items-center justify-between px-4 pt-1 pb-2">
          <span className="text-ink-3 font-mono text-[10px]">
            {import.meta.env.DEV && sticky.shortcutMs !== null
              ? t('notch.shortcutMs', { ms: sticky.shortcutMs })
              : ''}
          </span>
          <button
            type="button"
            aria-label={t('sticky.resize')}
            title={t('sticky.resize')}
            className="text-ink-3 hover:text-ink-2 -mr-2 -mb-1 grid h-6 w-6 cursor-nwse-resize place-items-center rounded-md touch-none"
            {...sticky.gripProps}
          >
            <Icon name="resize" size="sm" />
          </button>
        </footer>
      </div>
    </div>
  );
}
