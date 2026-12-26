import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { copyNotice } from '@/features/capture/notice';
import { useCapture, useCaptureShortcut } from '@/features/capture/useCapture';
import { PanelContent } from '@/features/panel/PanelContent';
import { PanelSizeContext, useMeasuredPanelSize } from '@/features/panel/panelSize';
import { TABS } from '@/features/spaces/PanelTabs';
import { usePanelSession } from '@/features/panel/usePanelSession';
import { useReducedMotion } from '@/lib/motion';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriIslandApi } from '@/lib/ipc/island';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { tauriStickyApi } from '@/lib/ipc/sticky';
import { StickyCollapsed } from './StickyCollapsed';
import { StickyHeader } from './StickyHeader';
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
  const session = usePanelSession();
  const { workspace, tab, setTab, setSearching } = session;
  // How much room the panel has, so the header and the lists fold what does not fit.
  // After a scan: when the panel is in use its card shows the result. When the scan came from the
  // shortcut (the panel is behind or hidden) and only copied text, the island says so and the
  // panel stays as it was; anything that needs a decision brings the panel up.
  const scan = async () => {
    const inUse = document.hasFocus();
    const result = await capture.start();
    if (result.status === 'idle' || inUse) return;
    const notice =
      result.status === 'done' && result.outcome ? copyNotice(result.outcome, t) : null;
    if (notice) {
      void tauriIslandApi.show(notice.title, notice.detail).catch(() => {});
    } else {
      void tauriStickyApi.show().catch(() => {});
    }
  };
  useCaptureShortcut(tauriCaptureApi, () => void scan());
  const [card, setCard] = useState<HTMLDivElement | null>(null);
  const size = useMeasuredPanelSize(card);
  const reducedMotion = useReducedMotion();

  if (!sticky.info) return null;
  const { info } = sticky;
  // Straight while in use (focused or being resized) or with Reduce Motion, crooked while it just sits there.
  const tilt = sticky.focused || sticky.resizing || reducedMotion ? 0 : -1.2;

  return (
    <div className="fixed inset-0 p-3">
      <div
        ref={setCard}
        className="bg-paper text-ink border-line relative flex h-full flex-col rounded-xl border"
        style={{ transform: `rotate(${tilt}deg)`, transition: 'transform var(--motion-base)' }}
      >
        <span
          aria-hidden="true"
          className="absolute -top-2.5 left-1/2 h-5 w-20 -translate-x-1/2 rotate-2 rounded-sm opacity-90"
          style={{ background: 'var(--pill-butter-bg)' }}
        />

        {info.size === 'collapsed' ? (
          <StickyCollapsed
            tab={tab}
            workspace={workspace}
            onUnfold={sticky.toggleCollapsed}
            onHide={sticky.hide}
          />
        ) : (
          <>
            <PanelSizeContext.Provider value={size}>
              <StickyHeader
                size={size}
                tab={tab}
                tabs={TABS.filter((one) => one !== 'findings' || session.findings.any)}
                onTab={setTab}
                workspace={workspace}
                pinned={info.pinned}
                expanded={info.size === 'expanded'}
                onSearch={() => setSearching(true)}
                onScan={() => void scan()}
                onTogglePin={sticky.togglePinned}
                onCollapse={sticky.toggleCollapsed}
                onToggleExpanded={sticky.toggleExpanded}
                onSettings={() => void tauriSettingsWindowApi.open()}
                onHide={sticky.hide}
              />
            </PanelSizeContext.Provider>

            <PanelSizeContext.Provider value={size}>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pt-1 pb-4">
                <PanelContent session={session} capture={capture} />
              </div>
            </PanelSizeContext.Provider>

            {/* Laid over the bottom edge, so the content keeps the room (the grip sits in the corner). */}
            {import.meta.env.DEV && sticky.shortcutMs !== null && (
              <span className="text-ink-3 pointer-events-none absolute bottom-1.5 left-4 font-mono text-[10px]">
                {t('notch.shortcutMs', { ms: sticky.shortcutMs })}
              </span>
            )}
            <button
              type="button"
              aria-label={t('sticky.resize')}
              title={t('sticky.resize')}
              className="text-ink-3 hover:text-ink-2 absolute right-0.5 bottom-0.5 grid h-6 w-6 cursor-nwse-resize place-items-center rounded-md touch-none"
              {...sticky.gripProps}
            >
              <Icon name="resize" size="sm" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
