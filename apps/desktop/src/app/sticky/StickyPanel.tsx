import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NotesSection } from '@/features/notes/NotesSection';
import { useNotes } from '@/features/notes/useNotes';
import { SearchView } from '@/features/search/SearchView';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { useSpaceHotkeys } from '@/features/spaces/useSpaceHotkeys';
import { PanelTabs, type PanelTab } from '@/features/spaces/PanelTabs';
import { TodoSection } from '@/features/todos/TodoSection';
import { useLocalNow } from '@/features/todos/useLocalNow';
import { useWorkspace } from '@/features/todos/useWorkspace';
import { tauriDataApi, type SearchHit } from '@/lib/ipc/data';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriStickyApi } from '@/lib/ipc/sticky';
import { CaptureCard } from '@/app/notch/CaptureCard';
import { useCapture } from '@/app/notch/useCapture';
import { useSticky } from './useSticky';

const ICON_PROPS = {
  'aria-hidden': true,
  viewBox: '0 0 24 24',
  className: 'h-4 w-4',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const ICON_BUTTON =
  'text-ink-2 hover:text-ink grid h-7 w-7 place-items-center rounded-md transition-colors';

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
            <button
              type="button"
              aria-label={t('search.open')}
              title={t('search.open')}
              onClick={() => setSearching(true)}
              className={ICON_BUTTON}
            >
              <svg {...ICON_PROPS}>
                <path d="m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={t('capture.scan')}
              title={t('capture.scan')}
              onClick={() => void capture.start()}
              className={ICON_BUTTON}
            >
              <svg {...ICON_PROPS}>
                <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8h8M7 12h10M7 16h6" />
              </svg>
            </button>
            <button
              type="button"
              aria-pressed={info.pinned}
              aria-label={info.pinned ? t('sticky.unpin') : t('sticky.pin')}
              title={info.pinned ? t('sticky.unpin') : t('sticky.pin')}
              onClick={sticky.togglePinned}
              className={`${ICON_BUTTON} ${info.pinned ? 'text-clay-text' : ''}`}
            >
              <svg {...ICON_PROPS} fill={info.pinned ? 'currentColor' : 'none'}>
                <path d="M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1Z" />
              </svg>
            </button>
            <button
              type="button"
              aria-label={t('sticky.hide')}
              title={t('sticky.hide')}
              onClick={sticky.hide}
              className={ICON_BUTTON}
            >
              <svg {...ICON_PROPS}>
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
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
              {tab === 'notes' ? (
                <NotesSection state={notes} />
              ) : (
                <TodoSection workspace={workspace} api={tauriDataApi} now={now} />
              )}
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
            <svg {...ICON_PROPS} className="h-3.5 w-3.5">
              <path d="M21 15 15 21M21 8 8 21" />
            </svg>
          </button>
        </footer>
      </div>
    </div>
  );
}
