import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NotesSection } from '@/features/notes/NotesSection';
import { useNotes } from '@/features/notes/useNotes';
import { PanelTabs, type PanelTab } from '@/features/spaces/PanelTabs';
import { SearchView } from '@/features/search/SearchView';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { useSpaceHotkeys } from '@/features/spaces/useSpaceHotkeys';
import { formatTime, nextDueToday } from '@/features/todos/due';
import { TodoSection } from '@/features/todos/TodoSection';
import { useLocalNow } from '@/features/todos/useLocalNow';
import { useWorkspace } from '@/features/todos/useWorkspace';
import { tauriDataApi, type SearchHit } from '@/lib/ipc/data';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriNotchApi, type NotchLayout, type NotchState } from '@/lib/ipc/notch';
import { CaptureCard } from './CaptureCard';
import { useCapture } from './useCapture';
import { useNotch } from './useNotch';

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
  const workspace = useWorkspace(tauriDataApi);
  const now = useLocalNow();
  const notes = useNotes(tauriDataApi, workspace.activeSpace?.id ?? null);
  const [tab, setTab] = useState<PanelTab>('todos');
  const [searching, setSearching] = useState(false);
  useSpaceHotkeys(workspace.spaces, workspace.selectSpace);

  // Search starts empty each time the panel opens (state reset while rendering, not in an effect).
  const isOpen = notch.visual === 'expanded';
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (!isOpen) setSearching(false);
  }
  const openHit = (hit: SearchHit) => {
    workspace.selectSpace(hit.spaceId);
    setTab(hit.kind === 'todo' ? 'todos' : 'notes');
    setSearching(false);
  };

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

  // Hide the panel while the system crosshair is up, then bring the result back.
  const scan = async () => {
    notch.collapse();
    const status = await capture.start();
    if (status !== 'idle') notch.expand();
  };
  const showCard = capture.state.status === 'done' || capture.state.status === 'error';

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
          className="pointer-events-none absolute top-0 left-1/2 grid items-center px-5 text-[12px]"
          style={{
            width: bodyWidth(layout, 'peek'),
            height: layout.peek.height,
            transform: 'translateX(-50%)',
            gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr`,
            visibility: peek ? 'visible' : 'hidden',
          }}
        >
          <Reveal show={peek} from="left">
            <span className="font-medium text-white/90">
              {t('notch.peekCount', { count: dueToday })}
            </span>
          </Reveal>
          <span />
          <Reveal show={peek} from="right" index={1} className="justify-self-end">
            {nextDue?.dueTime ? (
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
              gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr`,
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
              <div className="flex items-center gap-2">
                <SpaceMenu workspace={workspace} api={tauriDataApi} focusable={expanded} />
                <button
                  type="button"
                  tabIndex={expanded ? 0 : -1}
                  aria-label={t('search.open')}
                  title={t('search.open')}
                  onClick={() => setSearching(true)}
                  className="grid h-7 w-7 place-items-center rounded-md border border-white/15 text-white/70 transition-colors hover:text-white"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" />
                  </svg>
                </button>
                <button
                  type="button"
                  tabIndex={expanded ? 0 : -1}
                  aria-label={t('capture.scan')}
                  title={t('capture.scan')}
                  onClick={() => void scan()}
                  className="grid h-7 w-7 place-items-center rounded-md border border-white/15 text-white/70 transition-colors hover:text-white"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8h8M7 12h10M7 16h6" />
                  </svg>
                </button>
              </div>
            </Reveal>
          </div>

          <div className="bg-paper flex min-h-0 flex-1 flex-col px-5 pt-4 pb-4">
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
                  <NotesSection state={notes} reveal={revealWhen(expanded)} />
                ) : (
                  <TodoSection
                    workspace={workspace}
                    api={tauriDataApi}
                    now={now}
                    reveal={revealWhen(expanded)}
                  />
                )}
                {import.meta.env.DEV && (
                  <p className="text-ink-3 mt-1 text-right font-mono text-[10px]">
                    {notch.lastResizeMs === null
                      ? ''
                      : t('notch.resizeMs', { ms: notch.lastResizeMs })}
                    {notch.shortcutMs !== null
                      ? `  ${t('notch.shortcutMs', { ms: notch.shortcutMs })}`
                      : ''}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
