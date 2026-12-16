import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { copyNotice, type CopyNotice } from '@/features/capture/notice';
import { useCapture, useCaptureShortcut } from '@/features/capture/useCapture';
import { PanelContent } from '@/features/panel/PanelContent';
import { PanelSizeContext } from '@/features/panel/panelSize';
import { usePanelSession } from '@/features/panel/usePanelSession';
import { PanelTabs } from '@/features/spaces/PanelTabs';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { formatTime, nextDueToday } from '@/features/todos/due';
import { tauriDataApi } from '@/lib/ipc/data';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { tauriNotchApi, type NotchLayout, type NotchState } from '@/lib/ipc/notch';
import { useNotch } from './useNotch';

/** How long the strip says that something was copied, and how long the result card is kept. */
const NOTICE_MS = 2200;
const RESULT_KEPT_MS = 30_000;
const STAGGER_MS = 35;
const REVEAL_DELAY_MS = 80;

interface RevealProps {
  show: boolean;
  /** Position in the stagger; later items appear a little after earlier ones. */
  index?: number;
  from?: 'below' | 'left' | 'right';
  children: ReactNode;
  className?: string;
}

/**
 * Content that comes into focus: it fades in, loses a little blur and slides into place, with a
 * small stagger. Items on the left flank slide out from the center (the notch), items on the right
 * flank do the same from the other side, so everything seems to grow out of the notch. Leaving is
 * quick so old content never lingers over the new shape. Transform, opacity and a small blur only.
 */
function Reveal({ show, index = 0, from = 'below', children, className }: RevealProps) {
  const hidden: CSSProperties['transform'] =
    from === 'below'
      ? 'translateY(8px)'
      : from === 'left'
        ? 'translateX(14px)'
        : 'translateX(-14px)';
  const delay = show ? REVEAL_DELAY_MS + index * STAGGER_MS : 0;
  return (
    <div
      className={className}
      style={{
        opacity: show ? 1 : 0,
        transform: show ? 'none' : hidden,
        filter: show ? 'none' : 'blur(6px)',
        transition: show
          ? `opacity 240ms ease-out ${delay}ms, transform 340ms var(--ease-expo) ${delay}ms, filter 260ms ease-out ${delay}ms`
          : 'opacity 70ms ease-out, transform 70ms ease-out, filter 70ms ease-out',
      }}
    >
      {children}
    </div>
  );
}

/** Animates a part of the sheet in while the sheet is open (see `Reveal`). */
const revealWhen = (show: boolean) => (index: number, node: ReactNode) => (
  <Reveal show={show} index={index}>
    {node}
  </Reveal>
);

/** Width of the visible black body for a state (the window frames of peek and expanded add the ears). */
function bodyWidth(layout: NotchLayout, state: NotchState): number {
  return state === 'collapsed' ? layout.collapsed.width : layout[state].width - 2 * layout.ear;
}

/**
 * The notch panel (Phase 1 spike): shape, peek strip and the expanded sheet with sample content.
 *
 * Rust resizes the native window; this component only animates what is inside it. The content is
 * laid out once for the window and the visible shape is a `clip-path` that animates, so no layout
 * happens per frame, which keeps hover and open smooth.
 */
export function NotchPanel() {
  const { t, i18n } = useTranslation();
  const notch = useNotch(tauriNotchApi);
  const capture = useCapture(tauriCaptureApi);
  const { layout, visual, windowState } = notch;
  const session = usePanelSession();
  const { workspace, now, tab, setTab, setSearching } = session;

  // Search starts empty each time the panel opens (state reset while rendering, not in an effect).
  const isOpen = notch.visual === 'expanded';
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (!isOpen) setSearching(false);
  }

  // Close the result card when the panel is closed, so it never shows up stale on the next open.
  const previousVisual = useRef(notch.visual);
  useEffect(() => {
    const wasOpen = previousVisual.current === 'expanded';
    previousVisual.current = notch.visual;
    if (
      wasOpen &&
      notch.visual === 'collapsed' &&
      ['done', 'error'].includes(capture.state.status)
    ) {
      capture.dismiss();
    }
  }, [notch.visual, capture]);

  // A scan that only copied text ends in a notice in the notch strip, not in the open panel.
  const [notice, setNotice] = useState<CopyNotice | null>(null);
  const visualNow = useRef(visual);
  useEffect(() => {
    visualNow.current = visual;
  }, [visual]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  // Hide the panel while the system crosshair is up, then bring the result back, or, when the
  // text was only copied, say so in the strip for a moment.
  const scan = async () => {
    clearTimers();
    setNotice(null);
    notch.collapse();
    const result = await capture.start();
    if (result.status === 'idle') return;
    const next = result.status === 'done' && result.outcome ? copyNotice(result.outcome, t) : null;
    if (!next) {
      notch.expand();
      return;
    }
    setNotice(next);
    notch.peek();
    timers.current.push(
      setTimeout(() => {
        setNotice(null);
        if (visualNow.current === 'peek') notch.collapse();
      }, NOTICE_MS),
      // The result is kept a while longer, so the panel can still offer "Save as note".
      setTimeout(() => {
        if (visualNow.current !== 'expanded') capture.dismiss();
      }, RESULT_KEPT_MS),
    );
  };

  useCaptureShortcut(tauriCaptureApi, () => void scan());

  if (!layout) return null;

  const expanded = visual === 'expanded';
  const peek = visual === 'peek';
  const showEars = visual !== 'collapsed';
  const bottomRadius = expanded ? 22 : peek ? 16 : 14;
  // Opening is a calm ease-out; closing is quicker so the panel gets out of the way.
  const motion =
    visual === 'collapsed'
      ? 'var(--motion-collapse)'
      : visual === 'peek'
        ? 'var(--motion-peek)'
        : 'var(--motion-expand)';

  // Geometry. The native window has the frame of `windowState`; the shape is clipped down to the
  // size of `visual`, centered under the notch.
  const windowFrame = layout[windowState];
  const earPad = windowState === 'collapsed' ? 0 : layout.ear;
  const containerWidth = windowFrame.width - 2 * earPad;
  const targetWidth = bodyWidth(layout, visual);
  const insetX = Math.max(0, (containerWidth - targetWidth) / 2);
  const insetBottom = Math.max(0, windowFrame.height - layout[visual].height);
  const clip = `inset(0px ${insetX}px ${insetBottom}px ${insetX}px round 0px 0px ${bottomRadius}px ${bottomRadius}px)`;

  // Concave top corners: the black body flows into the menu bar instead of ending in a hard edge.
  const earStyle = (side: 'left' | 'right'): CSSProperties => ({
    left: side === 'left' ? earPad + insetX - layout.ear : earPad + containerWidth - insetX,
    width: layout.ear,
    height: layout.ear,
    background: `radial-gradient(circle at ${side === 'left' ? '0' : '100%'} 100%, transparent ${layout.ear}px, var(--bg-notch) ${layout.ear + 0.5}px)`,
    opacity: showEars ? 1 : 0,
    transform: showEars ? 'scale(1)' : 'scale(0.4)',
    transformOrigin: side === 'left' ? 'right top' : 'left top',
    transition: `left ${motion}, opacity 160ms ease-out, transform ${motion}`,
  });

  const dueToday = workspace.counts?.today ?? 0;
  const nextDue = nextDueToday(workspace.todos, now);

  return (
    <div className="fixed inset-0">
      {/* Said aloud by VoiceOver when the strip shows the notice. */}
      <p role="status" className="sr-only">
        {notice ? `${notice.title}. ${notice.detail}` : ''}
      </p>
      <span aria-hidden="true" className="absolute top-0" style={earStyle('left')} />
      <span aria-hidden="true" className="absolute top-0" style={earStyle('right')} />

      <div
        className="bg-notch text-ink absolute top-0"
        style={{
          left: earPad,
          width: containerWidth,
          height: windowFrame.height,
          clipPath: clip,
          transition: `clip-path ${motion}`,
          willChange: 'clip-path',
        }}
      >
        {!expanded && (
          <button
            type="button"
            aria-label={t('notch.open')}
            onClick={notch.expand}
            className="absolute inset-0 z-10 cursor-default"
          />
        )}

        {/* Peek strip */}
        <div
          aria-hidden={!peek}
          className="pointer-events-none absolute top-0 left-1/2 grid items-center px-3 text-[12px]"
          style={{
            width: bodyWidth(layout, 'peek'),
            height: layout.peek.height,
            transform: 'translateX(-50%)',
            gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr`,
            visibility: peek ? 'visible' : 'hidden',
          }}
        >
          <Reveal show={peek} from="left" className="min-w-0">
            {notice ? (
              <span className="flex items-center gap-1.5 font-medium text-white/90">
                <Icon name="check" size="sm" className="text-clay-text h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{notice.title}</span>
              </span>
            ) : (
              <span className="font-medium text-white/90">
                {t('notch.peekCount', { count: dueToday })}
              </span>
            )}
          </Reveal>
          <span />
          <Reveal show={peek} from="right" index={1} className="min-w-0 justify-self-end">
            {notice ? (
              <span className="block max-w-full truncate text-white/60">{notice.detail}</span>
            ) : nextDue?.dueTime ? (
              <span className="text-clay-text flex items-center gap-1.5 font-mono">
                <span className="bg-clay soft-pulse h-1.5 w-1.5 rounded-full" />
                {formatTime(nextDue.dueTime, i18n.language)}
              </span>
            ) : null}
          </Reveal>
        </div>

        {/* Expanded sheet */}
        <div
          aria-hidden={!expanded}
          className="absolute top-0 left-1/2 flex flex-col"
          style={{
            width: bodyWidth(layout, 'expanded'),
            height: layout.expanded.height,
            transform: 'translateX(-50%)',
            visibility: expanded ? 'visible' : 'hidden',
          }}
        >
          <div
            className="grid shrink-0 items-center px-5 text-white"
            style={{
              height: layout.collapsed.height + 2,
              // `minmax(0, 1fr)`: a wide side may never push the gap away from the notch.
              gridTemplateColumns: `minmax(0, 1fr) ${layout.collapsed.width}px minmax(0, 1fr)`,
            }}
          >
            <Reveal show={expanded} from="left">
              <PanelTabs
                active={tab}
                onChange={setTab}
                focusable={expanded}
                inactiveClass="text-white/55"
              />
            </Reveal>
            <span />
            <Reveal show={expanded} from="right" className="justify-self-end">
              <div className="flex items-center gap-1.5">
                {/* The Space name is cut short here, so it never reaches the notch. */}
                <PanelSizeContext.Provider value="narrow">
                  <SpaceMenu workspace={workspace} api={tauriDataApi} focusable={expanded} />
                </PanelSizeContext.Provider>
                <IconButton
                  icon="search"
                  tone="onDark"
                  tabIndex={expanded ? 0 : -1}
                  label={t('search.open')}
                  onClick={() => setSearching(true)}
                />
                <IconButton
                  icon="scan"
                  tone="onDark"
                  tabIndex={expanded ? 0 : -1}
                  label={t('capture.scan')}
                  onClick={() => void scan()}
                />
                <IconButton
                  icon="settings"
                  tone="onDark"
                  tabIndex={expanded ? 0 : -1}
                  label={t('settings.open')}
                  onClick={() => void tauriSettingsWindowApi.open()}
                />
              </div>
            </Reveal>
          </div>

          <div className="bg-paper flex min-h-0 flex-1 flex-col px-5 pt-4 pb-4">
            <PanelContent
              session={session}
              capture={capture}
              reveal={revealWhen(expanded)}
              footer={
                import.meta.env.DEV && (
                  <p className="text-ink-3 mt-1 text-right font-mono text-[10px]">
                    {notch.lastResizeMs === null
                      ? ''
                      : t('notch.resizeMs', { ms: notch.lastResizeMs })}
                    {notch.shortcutMs !== null
                      ? `  ${t('notch.shortcutMs', { ms: notch.shortcutMs })}`
                      : ''}
                  </p>
                )
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
