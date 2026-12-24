import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { copyNotice } from '@/features/capture/notice';
import { useCapture, useCaptureShortcut } from '@/features/capture/useCapture';
import { PanelContent } from '@/features/panel/PanelContent';
import { FocusTodoContext, type FocusTodo } from '@/features/timer/focusContext';
import { PillTimer } from '@/features/timer/PillTimer';
import { TimerStrip } from '@/features/timer/TimerStrip';
import { TimerTab } from '@/features/timer/TimerTab';
import { useTimer } from '@/features/timer/useTimer';
import { tauriTimerApi } from '@/lib/ipc/timer';
import { PanelSizeContext } from '@/features/panel/panelSize';
import { usePanelSession } from '@/features/panel/usePanelSession';
import { Dock, isOwn, type OwnTab } from '@/features/island/Dock';
import { visibleModules } from '@/features/island/modules';
import { HomeCards } from '@/features/island/HomeCards';
import { HomeView } from '@/features/island/HomeView';
import { useWorkRuns } from '@/features/island/useWorkRuns';
import { highestFiveHour } from '@/features/usage/homeUsage';
import { useHomeUsage } from '@/features/usage/useHomeUsage';
import { NextUpCard } from '@/features/calendar/NextUpCard';
import { MusicMessage, MusicPill, MusicStrip, MusicTab } from '@/features/music/MusicViews';
import { useLinger } from '@/features/music/useLinger';
import { useMusic } from '@/features/music/useMusic';
import { tauriMusicApi } from '@/lib/ipc/music';
import { useCalendar } from '@/features/calendar/useCalendar';
import { tauriCalendarApi } from '@/lib/ipc/calendar';
import { tauriUsageApi } from '@/lib/ipc/usage';
import { tauriUpdaterApi } from '@/lib/ipc/updater';
import { isInstalling, percentOf } from '@/features/update/progress';
import { UpdateBanner } from '@/features/update/UpdateBanner';
import { UpdateCard } from '@/features/update/UpdateCard';
import { useUpdater } from '@/features/update/useUpdater';
import { Lapwing } from '@/features/mascot/Lapwing';
import { PillBadge } from '@/features/mascot/PillBadge';
import { PillAmbience } from '@/features/mascot/PillAmbience';
import { PillLine } from '@/features/mascot/PillLine';
import { ambienceOf, nightField, pillLineOf } from '@/features/mascot/ambience';
import { useMascot, useMascotMode } from '@/features/mascot/useMascot';
import { tauriMascotApi } from '@/lib/ipc/mascot';
import { CodeTab } from '@/features/usage/CodeTab';
import { NOW_LIMIT, useNow } from '@/features/island/useNow';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { formatTime, nextDueToday } from '@/features/todos/due';
import { tauriDataApi } from '@/lib/ipc/data';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { tauriIslandApi } from '@/lib/ipc/island';
import { tauriIslandStatusApi } from '@/lib/ipc/islandStatus';
import { tauriNotchHoverApi } from '@/lib/ipc/notchHover';
import { tauriNotchSwipeApi } from '@/lib/ipc/notchSwipe';
import { tauriNowApi } from '@/lib/ipc/now';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { tauriIslandModulesApi } from '@/lib/ipc/islandModules';
import { tauriNotchApi, type NotchLayout, type NotchState } from '@/lib/ipc/notch';
import { revealDelayMs, revealStyle, useReducedMotion } from '@/lib/motion';
import { IslandView } from './IslandView';
import { useIsland } from './useIsland';
import { isIsland, useNotch } from './useNotch';
import { useDockZone } from './useDockZone';
import { usePanelHeight } from './usePanelHeight';
import { useFloatDrag } from './useFloatDrag';
import { useNotchHover } from './useNotchHover';
import { useIslandModules } from './useIslandModules';
import { useNotchSwipe } from './useNotchSwipe';
import { useSwipe } from './useSwipe';

/** How long the result card of a scan that only copied is kept, so the panel can still save it. */
const RESULT_KEPT_MS = 30_000;

/** Music that stops keeps the pill this long: the gap between two tracks is not the end of the music. */
const MUSIC_PILL_MS = 4000;
/** Paused music keeps its row on Home this long, to go on with it. */
const MUSIC_STRIP_MS = 5 * 60_000;
/** The panel's padding at both sides (`px-5`), which a row on Home does not have. */
const PANEL_PADDING = 40;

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
  return (
    <div
      className={className}
      style={revealStyle(show, { transform: hidden }, revealDelayMs(index))}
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

/** How far an ear reaches under the body (px), to hide the seam between them. */
const EAR_OVERLAP = 1;

/** How often the Now list is read while nothing tells the page it changed (a reminder enters its hour). */
const NOW_POLL_MS = 20_000;

/** Width of the visible black body for a state (the window frames other than collapsed add the ears). */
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
  // What needs the person (Home) also decides whether the closed notch rests as the pill (D-107).
  const nowList = useNow(tauriNowApi, tauriDataApi, true, NOW_LIMIT, NOW_POLL_MS);
  const calendar = useCalendar(tauriCalendarApi, { active: true, withEvents: true });
  const [statusOn, setStatusOn] = useState(true);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void tauriIslandStatusApi
      .get()
      .then((on) => !gone && setStatusOn(on))
      .catch(() => {});
    void tauriIslandStatusApi.onChanged(setStatusOn).then((stop) => {
      if (gone) stop();
      else off = stop;
    });
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  // An agent started or stopped (the usage reader counted something): Home looks at once, not at the next poll.
  const reloadNowList = nowList.reload;
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void tauriUsageApi
      .onChanged(reloadNowList)
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [reloadNowList]);
  const urgent = nowList.list.urgent;
  // A full-screen app's menu bar slid down over the closed notch: the notch steps aside (D-113).
  const [menuBarDown, setMenuBarDown] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void tauriNotchApi.onMenuBar(setMenuBarDown).then((stop) => {
      if (gone) stop();
      else off = stop;
    });
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  const hover = useNotchHover(tauriNotchHoverApi);
  // A timer that is on also rests the closed notch as the pill, which says its time (D-138).
  const timerState = useTimer(tauriTimerApi);
  const timer = timerState.timer;
  // A newer version of Pewit (D-141). A download also rests the closed notch as the pill, with its percent.
  const updater = useUpdater(tauriUpdaterApi);
  const updatePhase = updater.state?.phase ?? { kind: 'idle' as const };
  const installing = isInstalling(updatePhase);
  // What plays (D-143), only while the module is on. Playing music rests the closed notch as the pill.
  const music = useMusic(tauriMusicApi, { withArt: true });
  const musicStyle = music.state?.prefs.style ?? 'aura';
  const playing = music.track?.playing ?? false;
  const musicOnPill = useLinger(playing, MUSIC_PILL_MS) && music.track !== null;
  const musicOnHome = useLinger(playing, MUSIC_STRIP_MS) && music.track !== null;
  // The lapwing (D-125) lives in the pill, so while it is on the closed notch rests as the pill.
  const mascotMode = useMascotMode(tauriMascotApi);
  const notch = useNotch(tauriNotchApi, {
    pill:
      (statusOn && urgent > 0) ||
      timer !== null ||
      installing ||
      musicOnPill ||
      (mascotMode !== null && mascotMode !== 'off'),
    openDelayMs: hover.openMs,
    closeDelayMs: hover.closeMs,
  });
  const swipeOn = useNotchSwipe(tauriNotchSwipeApi);
  const modules = useIslandModules(tauriIslandModulesApi);
  const musicOff = music.state?.prefs.enabled !== true;
  const dockTabs = visibleModules(modules)
    .map((module) => module.id)
    .filter((id) => id !== 'music' || !musicOff);
  const onWheel = useSwipe({
    enabled: swipeOn,
    visual: notch.visual,
    open: notch.expand,
    close: notch.collapse,
  });
  const capture = useCapture(tauriCaptureApi);
  const { layout, visual, windowState } = notch;
  const session = usePanelSession();
  const { workspace, now, tab, setTab, setSearching } = session;
  // Home (the Now list) is the notch's own first tab; the other tabs are the shared panel's.
  // `own` is what the notch shows itself in place of a shared tab: Home, Code, Timer or Music (D-100, 17D, D-138, D-143).
  const [own, setOwn] = useState<OwnTab | null>('home');
  const home = own === 'home';
  const setHome = (on: boolean) => setOwn(on ? 'home' : null);
  // Agent usage for Home's cards: read only while Home is open and only if the person turned the reader on (D-130).
  // How long the working agents have worked, for the Home banner (D-133).
  const elapsedMs = useWorkRuns(nowList.list.rows, !nowList.loading, home && visual === 'expanded');
  const homeUsage = useHomeUsage(tauriUsageApi, home && visual === 'expanded');
  const [lastTab, setLastTab] = useState(tab);
  if (tab !== lastTab) {
    // Something else chose a tab (smart paste, a search result): leave Home for it.
    setLastTab(tab);
    setHome(false);
  }
  if (session.searching && own !== null) setOwn(null);
  // A tab the person just hid in Settings leaves the dock: if it was open, Home takes over. A tab
  // that a search result opens is not in the dock either, and that is fine, so only a change counts.
  const hiddenKey = modules.hidden.join(',');
  const [lastHidden, setLastHidden] = useState(hiddenKey);
  if (hiddenKey !== lastHidden) {
    setLastHidden(hiddenKey);
    // Home is never hidden, so one test serves the notch's own tabs and the shared ones.
    if (modules.hidden.includes(own ?? tab)) {
      setHome(true);
    }
  }

  // Music was turned off while its tab was open.
  if (own === 'music' && musicOff) setOwn('home');

  // The update card takes Home's place; choosing another tab (or search) leaves it.
  const [updateCard, setUpdateCard] = useState(false);
  if (updateCard && !home) setUpdateCard(false);
  const openUpdateCard = () => {
    setHome(true);
    setUpdateCard(true);
  };
  // Search starts empty each time the panel opens (state reset while rendering, not in an effect).
  const isOpen = notch.visual === 'expanded';
  // A request or reminder that came while the panel was closed is there when it opens.
  const reloadNow = nowList.reload;
  useEffect(() => {
    if (isOpen) reloadNow();
  }, [isOpen, reloadNow]);
  // The first opening after an update says what is new, once.
  const [greeted, setGreeted] = useState(false);
  if (isOpen && !greeted && updater.state?.whatsNew) {
    setGreeted(true);
    openUpdateCard();
  }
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

  // The space beside the open panel's dock lets clicks through (D-110).
  const dockHolder = useRef<HTMLDivElement>(null);
  const dockBox = useRef<HTMLDivElement>(null);
  // The panel is as high as its content on Home and Music; the other tabs keep the full height
  // (D-115). The window never changes size: only the shape, the dock and the pointer zone follow.
  const fullBody = layout ? layout.expanded.height - layout.dock : 0;
  const fitsContent =
    (home || own === 'music') &&
    !session.searching &&
    capture.state.status !== 'done' &&
    capture.state.status !== 'error';
  const [measureBody, panelBody] = usePanelHeight(
    fitsContent,
    layout ? layout.collapsed.height + 2 : 0,
    fullBody,
  );
  const bodyNow = layout ? panelBody : 0;
  const lift = Math.max(0, fullBody - bodyNow);
  // The panel just opened: look at the calendar now rather than at the next poll (a meeting added a moment ago shows at once).
  const reloadCalendar = calendar.reload;
  useEffect(() => {
    if (isOpen) reloadCalendar();
  }, [isOpen, reloadCalendar]);
  useDockZone(tauriNotchApi, visual === 'expanded', dockHolder, dockBox, {
    lift,
    body: layout && lift > 0 ? bodyNow : null,
  });
  // A Mac without a hardware notch has a floating pill that can be slid along the top (D-112), unless the person
  // attached it to the top edge (D-137): then it is glued and has ears like a notch, and is not dragged.
  const floating = layout !== null && !layout.hasNotch && !layout.attached;
  // No camera housing hides the middle of the closed notch: a floating pill and an attached one show a line there.
  const middleSeen = layout !== null && !layout.hasNotch;
  const float = useFloatDrag(tauriNotchApi, floating, layout?.floatOffset ?? 0);

  const reducedMotion = useReducedMotion();
  // The sweat drop reads the usage summary, so only while the person turned the reader on (rule 1, D-103).
  const readFiveHour = useCallback(async () => {
    if (!(await tauriUsageApi.enabledGet())) return null;
    const at = Date.now();
    const summary = await tauriUsageApi.summary(at, at);
    return highestFiveHour(summary)?.percent ?? null;
  }, []);
  const mascot = useMascot({
    api: tauriMascotApi,
    mode: mascotMode,
    rows: nowList.list.rows,
    urgent: statusOn ? urgent : 0,
    visible: visual === 'pill' && !menuBarDown,
    reducedMotion,
    readFiveHour,
    ready: !nowList.loading,
  });
  const island = useIsland({
    api: tauriIslandApi,
    onPointer: tauriNotchApi.onPointer,
    panelOpen: visual === 'expanded',
    show: (kind) => notch.showIsland(kind === 'track' ? 'track' : 'island'),
    hide: notch.hideIsland,
  });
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
  // text was only copied, say so in the island (D-054, D-073).
  const scan = async () => {
    clearTimers();
    notch.collapse();
    const result = await capture.start();
    if (result.status === 'idle') return;
    const next = result.status === 'done' && result.outcome ? copyNotice(result.outcome, t) : null;
    if (!next) {
      notch.expand();
      return;
    }
    void tauriIslandApi.show(next.title, next.detail).catch(() => {});
    timers.current.push(
      // The result is kept a while, so the panel can still offer "Save as note".
      setTimeout(() => {
        if (visualNow.current !== 'expanded') capture.dismiss();
      }, RESULT_KEPT_MS),
    );
  };

  useCaptureShortcut(tauriCaptureApi, () => void scan());

  if (!layout) return null;

  const expanded = visual === 'expanded';
  const peek = visual === 'peek';
  const islandShown = isIsland(visual);
  // The ears blend a notch into the menu bar; a floating pill is a capsule and has none.
  const showEars = visual !== 'collapsed' && !floating;
  const closed = visual === 'collapsed' || visual === 'pill';
  const bottomRadius = expanded
    ? 22
    : visual === 'track'
      ? 24
      : islandShown
        ? 20
        : peek
          ? 16
          : floating && closed
            ? 16
            : 14;
  // Floating: the top corners are round too, as the shape hangs free of the screen's edge.
  const topRadius = floating ? bottomRadius : 0;
  // Opening is a calm ease-out, the island a soft spring; closing is quicker so the panel gets
  // out of the way.
  const motion =
    visual === 'collapsed' || visual === 'pill'
      ? 'var(--motion-collapse)'
      : visual === 'peek'
        ? 'var(--motion-peek)'
        : islandShown
          ? 'var(--motion-island)'
          : 'var(--motion-expand)';
  // A click on the island opens what it is about: the panel for a reminder or a check-in (they
  // wait there), Settings for an update or an agent's change.
  const openIsland = () => {
    const shown = island.message;
    if (!shown) return;
    if (shown.kind === 'timer') setOwn('timer');
    if (shown.kind === 'track') setOwn('music');
    if (shown.kind === 'update') {
      island.done({ keepShape: true });
      openUpdateCard();
      notch.expand();
    } else if (shown.kind === 'update_ask' || shown.kind === 'agent') {
      island.done();
      void tauriSettingsWindowApi.open();
    } else if (shown.kind === 'copied') {
      island.done();
    } else {
      island.done({ keepShape: true });
      notch.expand();
    }
  };

  // Geometry. The native window always has the open panel's frame (D-108: a resize repainted a
  // frame late, and the shape flickered sideways); the shape is clipped down to the size of
  // `visual`, centered under the notch. `windowState` is only where the window takes the pointer.
  const windowFrame = layout.expanded;
  const earPad = layout.ear;
  const containerWidth = windowFrame.width - 2 * earPad;
  const targetWidth = bodyWidth(layout, visual);
  // The open window is taller than its black body: the floating dock hangs in the extra space.
  const bodyHeight = (state: NotchState) =>
    state === 'expanded' ? panelBody : layout[state].height;
  // The shape is sized from the window's centre and top, in percentages of the window itself, never
  // from numbers that depend on the window's size. The native window is resized at the ends of a move
  // and can lag the page by a frame; with this, a resize changes nothing that is drawn (before, the
  // shape jumped sideways for one frame, and the insets animated again after a shrink).
  const clip = `inset(0px calc(50% - ${targetWidth / 2}px) calc(100% - ${bodyHeight(visual)}px) calc(50% - ${targetWidth / 2}px) round ${topRadius}px ${topRadius}px ${bottomRadius}px ${bottomRadius}px)`;

  // Concave top corners: the black body flows into the menu bar instead of ending in a hard edge.
  const earStyle = (side: 'left' | 'right'): CSSProperties => ({
    left:
      side === 'left'
        ? `calc(50% - ${targetWidth / 2 + layout.ear}px)`
        : `calc(50% + ${targetWidth / 2 - EAR_OVERLAP}px)`,
    // Each ear reaches `EAR_OVERLAP` into the body, which is black there: the two are drawn by
    // different paths (a gradient box and a clip-path), and on a half pixel a hairline of the menu
    // bar showed between them for a few frames.
    width: layout.ear + EAR_OVERLAP,
    height: layout.ear,
    background: `radial-gradient(circle at ${side === 'left' ? '0' : '100%'} 100%, transparent ${layout.ear}px, var(--bg-notch) ${layout.ear + 0.5}px)`,
    opacity: showEars ? 1 : 0,
    transform: showEars ? 'scale(1)' : 'scale(0.4)',
    transformOrigin: side === 'left' ? 'right top' : 'left top',
    transition: `left ${motion}, opacity var(--motion-content-out), transform ${motion}`,
  });

  const focusTodo = (todo: FocusTodo) => {
    timerState.act({ do: 'start', kind: 'pomodoro', minutes: null, todo });
    setOwn('timer');
  };
  // In the pill, what waits for the person and an agent just starting or done win over everything else. After that a
  // download, then the time, then music.
  const pillFree = mascot.on
    ? mascot.badge === null || mascot.badge.kind === 'working'
    : !(statusOn && urgent > 0);
  const downloadInPill = installing && pillFree;
  const timerInPill = timer !== null && pillFree;
  const musicInPill =
    musicOnPill && music.track !== null && pillFree && !installing && timer === null;
  /** The black shape as a music view's edge follows it. */
  const frameOf = (state: NotchState, radius: number) => ({
    width: bodyWidth(layout, state),
    height: bodyHeight(state),
    radius,
    topRadius: floating ? radius : 0,
    ear: floating ? 0 : layout.ear,
  });
  // The message about a new track is drawn by the look, with the album; without a track (it ended meanwhile) the
  // plain message says the same.
  const trackShown = visual === 'track' && island.message?.kind === 'track' ? music.track : null;

  const dueToday = workspace.counts?.today ?? 0;
  const overdue = workspace.counts?.overdue ?? 0;
  // Something waits for the person: the glow shows only while the panel is open and there is a
  // reason (the one looping animation the island may have, D-100).
  const glow = expanded && windowState === 'expanded' && overdue > 0;
  const updateWaiting = Boolean(updater.state?.available) && !updater.state?.skipped;
  const addTodo = () => {
    setHome(false);
    setTab('todos');
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('[data-quick-add]')?.focus(),
    );
  };
  const nextDue = nextDueToday(workspace.todos, now);
  // From the centre of the pill's left slot to the centre of its right one: how far the lapwing walks (D-127). The
  // row has 12 px of padding (px-3) on each side and the notch's width in the middle.
  const pillSpan = (bodyWidth(layout, 'pill') - 24 + layout.collapsed.width) / 2;
  // A floating pill, whose middle is seen, gets the moving background and one line of status (D-128). Under a notch
  // only the two wings show, where the clouds read as two stray patches, so the pill stays plain black there. The line
  // steps aside while the bird walks through the middle.
  const floatingPill = visual === 'pill' && mascot.on && middleSeen;
  const pillLine =
    floatingPill && !mascot.away
      ? pillLineOf(
          mascot.mood,
          nowList.list.rows,
          nextDue?.dueTime ? { title: nextDue.title, time: nextDue.dueTime } : null,
          mascot.workingMs,
        )
      : null;

  return (
    <div
      className="fixed inset-0"
      onWheel={onWheel}
      style={{
        // Closed, with the menu bar of a full-screen app down: leave the menu bar clean.
        opacity: menuBarDown && closed ? 0 : 1,
        transition: reducedMotion ? 'none' : 'opacity var(--motion-content-out)',
      }}
    >
      <span aria-hidden="true" className="absolute top-0" style={earStyle('left')} />
      <span aria-hidden="true" className="absolute top-0" style={earStyle('right')} />

      <div
        className="bg-notch text-ink absolute"
        style={{
          // A floating pill hangs `gap` below the edge of the screen; a notch is glued to it.
          top: layout.gap,
          left: earPad,
          width: containerWidth,
          height: windowFrame.height - layout.gap,
          clipPath: clip,
          // Reduce Motion: the shape does not grow, it is just there (the island content fades).
          transition: reducedMotion ? 'none' : `clip-path ${motion}`,
          willChange: 'clip-path',
        }}
      >
        {!expanded && !islandShown && (
          <button
            type="button"
            aria-label={
              visual === 'pill' && statusOn && urgent > 0
                ? t('notch.pill', { count: urgent })
                : visual === 'pill' && timer
                  ? t('timer.pill')
                  : visual === 'pill' && musicInPill && music.track
                    ? t('notch.pillMusic', { title: music.track.title })
                    : t('notch.open')
            }
            onClick={() => {
              // The click that ends a drag of the floating pill is not a click.
              if (!float.wasDragged()) notch.expand();
            }}
            {...float.handlers}
            className={`absolute inset-0 z-10 ${floating ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}`}
          />
        )}

        {/* The pill: a dot and a count beside the notch while something needs the person (D-107). The
            words are in the peek; the button above names the status for VoiceOver. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 grid items-center px-3"
          style={{
            width: bodyWidth(layout, 'pill'),
            height: layout.pill.height,
            transform: 'translateX(-50%)',
            gridTemplateColumns: `1fr ${layout.collapsed.width}px 1fr`,
            visibility: visual === 'pill' && !musicInPill ? 'visible' : 'hidden',
          }}
          // Hidden, nothing in it may animate: a looping animation keeps the page painting (D-135).
          data-paused={visual === 'pill' && !musicInPill ? undefined : 'true'}
        >
          {floatingPill && (
            <PillAmbience
              ambience={ambienceOf(mascot.mood)}
              night={nightField(mascot.hour)}
              still={mascot.still}
            />
          )}
          <Reveal
            show={visual === 'pill'}
            from="left"
            className="relative min-w-0 justify-self-center"
          >
            {mascot.on ? (
              <Lapwing
                mood={mascot.mood}
                moment={mascot.moment}
                loop={mascot.loop}
                sweat={mascot.sweat}
                still={mascot.still}
                at={mascot.at}
                span={pillSpan}
                moveMs={mascot.moveMs}
                gait={mascot.gait}
                look={mascot.look}
              />
            ) : (
              <span
                className={`bg-clay block h-2 w-2 rounded-full ${reducedMotion ? '' : 'soft-pulse'}`}
              />
            )}
          </Reveal>
          <span className="relative flex min-w-0 justify-center px-2">
            <PillLine line={pillLine} />
          </span>
          <Reveal
            show={visual === 'pill'}
            from="right"
            index={1}
            className="relative justify-self-center"
          >
            {downloadInPill ? (
              <span className="block font-mono text-[11px] font-semibold text-white/90">
                {percentOf(updatePhase) === null ? '…' : `${percentOf(updatePhase)}%`}
              </span>
            ) : timerInPill ? (
              <PillTimer timer={timer} shown={visual === 'pill'} />
            ) : mascot.on ? (
              <PillBadge badge={mascot.badge} />
            ) : urgent > 0 ? (
              <span className="bg-clay text-on-clay block min-w-5 rounded-full px-1.5 text-center font-mono text-[11px] leading-5 font-semibold">
                {urgent > 9 ? '9+' : urgent}
              </span>
            ) : null}
          </Reveal>
        </div>

        {/* Music takes the whole pill, in the look the person chose (D-143). */}
        {musicInPill && music.track && (
          <div
            className="pointer-events-none absolute top-0 left-1/2"
            style={{
              width: bodyWidth(layout, 'pill'),
              height: layout.pill.height,
              transform: 'translateX(-50%)',
              visibility: visual === 'pill' ? 'visible' : 'hidden',
            }}
          >
            <MusicPill
              music={music}
              track={music.track}
              style={musicStyle}
              frame={frameOf('pill', floating ? 16 : 14)}
              shown={visual === 'pill' && !menuBarDown}
              reducedMotion={reducedMotion}
              middleSeen={middleSeen}
            />
          </div>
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
          data-paused={peek ? undefined : 'true'}
        >
          <Reveal show={peek} from="left" className="min-w-0">
            <span className="font-medium text-white/90">
              {t('notch.peekCount', { count: dueToday })}
            </span>
          </Reveal>
          <span />
          <Reveal show={peek} from="right" index={1} className="min-w-0 justify-self-end">
            {nextDue?.dueTime ? (
              <span className="text-clay-text flex items-center gap-1.5 font-mono">
                <span className="bg-clay soft-pulse h-1.5 w-1.5 rounded-full" />
                {formatTime(nextDue.dueTime, i18n.language)}
              </span>
            ) : null}
          </Reveal>
        </div>

        {/* The island: a message growing out of the notch (D-073) */}
        <div
          className="absolute left-1/2"
          style={{
            top: layout.collapsed.height,
            width: bodyWidth(layout, 'island'),
            height: layout.island.height - layout.collapsed.height,
            transform: 'translateX(-50%)',
            visibility: islandShown && !trackShown ? 'visible' : 'hidden',
          }}
        >
          <IslandView
            message={trackShown ? null : island.message}
            shown={islandShown}
            reducedMotion={reducedMotion}
            onOpen={openIsland}
            onDone={island.done}
            api={tauriDataApi}
            timer={timerState}
            onDailyCheck={updater.turnOnDaily}
          />
        </div>

        {trackShown && (
          <div
            className="absolute top-0 left-1/2"
            style={{
              width: bodyWidth(layout, 'track'),
              height: layout.track.height,
              transform: 'translateX(-50%)',
            }}
          >
            <MusicMessage
              music={music}
              track={trackShown}
              style={musicStyle}
              frame={frameOf('track', 24)}
              shown
              reducedMotion={reducedMotion}
              top={layout.collapsed.height}
              onOpen={openIsland}
            />
          </div>
        )}

        {/* Expanded sheet */}
        <div
          aria-hidden={!expanded}
          className="absolute top-0 left-1/2 flex flex-col"
          style={{
            width: bodyWidth(layout, 'expanded'),
            height: bodyHeight('expanded'),
            transform: 'translateX(-50%)',
            visibility: expanded ? 'visible' : 'hidden',
          }}
        >
          <div
            className="relative z-10 grid shrink-0 items-center px-5 text-white"
            style={{
              height: layout.collapsed.height + 2,
              // `minmax(0, 1fr)`: a wide side may never push the gap away from the notch (or the
              // pill drawn in its place). Each side has about 200 pt, so the tabs fold to icons.
              gridTemplateColumns: `minmax(0, 1fr) ${layout.collapsed.width}px minmax(0, 1fr)`,
            }}
          >
            <Reveal show={expanded} from="left" className="min-w-0">
              {/* The Space name is cut short here, so it never reaches the notch. */}
              <PanelSizeContext.Provider value="narrow">
                <SpaceMenu
                  workspace={workspace}
                  api={tauriDataApi}
                  focusable={expanded}
                  align="start"
                />
              </PanelSizeContext.Provider>
            </Reveal>
            <span />
            <Reveal show={expanded} from="right" className="justify-self-end">
              <div className="flex items-center gap-1.5">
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
                <span className="relative flex">
                  <IconButton
                    icon="settings"
                    tone="onDark"
                    tabIndex={expanded ? 0 : -1}
                    label={t(updateWaiting ? 'update.settingsDot' : 'settings.open')}
                    onClick={() => void tauriSettingsWindowApi.open()}
                  />
                  {updateWaiting && <span aria-hidden="true" className="update-dot" />}
                </span>
              </div>
            </Reveal>
          </div>

          <div
            ref={measureBody}
            className={`bg-notch isolate flex min-h-0 flex-col px-5 pt-4 pb-4 ${fitsContent ? 'flex-none' : 'flex-1'}`}
          >
            <FocusTodoContext.Provider value={focusTodo}>
              <PanelContent
                session={session}
                capture={capture}
                homeKey={own ?? 'home'}
                home={
                  own === 'timer' ? (
                    <TimerTab
                      state={timerState}
                      focusable={expanded}
                      onDone={(id) => void tauriDataApi.todosSetDone(id, true).catch(() => {})}
                    />
                  ) : own === 'music' ? (
                    <MusicTab
                      music={music}
                      frame={frameOf('expanded', 22)}
                      shown={expanded}
                      reducedMotion={reducedMotion}
                      onOpenSettings={() => void tauriSettingsWindowApi.open()}
                    />
                  ) : own === 'code' ? (
                    <CodeTab
                      focusable={expanded}
                      onOpenSettings={() => void tauriSettingsWindowApi.open()}
                    />
                  ) : updateCard &&
                    (updater.state?.available || updater.state?.whatsNew || installing) ? (
                    <UpdateCard
                      updater={updater}
                      focusable={expanded}
                      bird={mascot.on}
                      still={reducedMotion || !expanded}
                      onClose={() => setUpdateCard(false)}
                    />
                  ) : home ? (
                    <HomeView
                      now={nowList}
                      api={tauriDataApi}
                      focusable={expanded}
                      onOpenTodos={() => {
                        setHome(false);
                        setTab('todos');
                      }}
                      onOpenAgents={() => void tauriSettingsWindowApi.open()}
                      bird={mascot.on}
                      elapsedMs={elapsedMs}
                      banner={
                        <UpdateBanner
                          updater={updater}
                          focusable={expanded}
                          onOpen={openUpdateCard}
                        />
                      }
                      nextUp={
                        <>
                          {musicOnHome && music.track && (
                            <MusicStrip
                              music={music}
                              track={music.track}
                              style={musicStyle}
                              frame={{
                                width: bodyWidth(layout, 'expanded') - PANEL_PADDING,
                                height: 0,
                                radius: 18,
                                topRadius: 18,
                                ear: 0,
                              }}
                              shown={expanded}
                              reducedMotion={reducedMotion}
                            />
                          )}
                          <TimerStrip
                            state={timerState}
                            focusable={expanded}
                            onOpen={() => setOwn('timer')}
                          />
                          <NextUpCard calendar={calendar} focusable={expanded} />
                        </>
                      }
                      cards={
                        <HomeCards
                          summary={{
                            nextReminder: session.reminders.next,
                            today: workspace.counts?.today ?? 0,
                            notes: session.notes.notes.length,
                            docs: session.docs.docs.length,
                          }}
                          now={now}
                          usage={homeUsage}
                          focusable={expanded}
                          onOpenTab={(next) => {
                            setHome(false);
                            setTab(next);
                          }}
                        />
                      }
                    />
                  ) : undefined
                }
                reveal={revealWhen(expanded)}
                footer={
                  import.meta.env.DEV &&
                  own !== 'music' && (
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
            </FocusTodoContext.Provider>
          </div>
        </div>
      </div>

      {/* The glow and the dock live in the transparent part of the window, outside the black shape. */}
      {glow && (
        <span
          aria-hidden="true"
          className="island-glow pointer-events-none absolute"
          style={{
            left: earPad + containerWidth / 2 - 150,
            width: 300,
            top: bodyHeight('expanded') - 28 + layout.gap,
            transition: reducedMotion ? 'none' : `top ${motion}`,
            height: 56,
            background:
              'radial-gradient(ellipse at center, color-mix(in srgb, var(--accent-fill) 55%, transparent), transparent 70%)',
          }}
        />
      )}
      <div
        ref={dockHolder}
        className="absolute flex justify-center"
        style={{
          left: earPad,
          width: containerWidth,
          bottom: 30,
          // The dock hangs under the body, which is shorter on some tabs (D-115).
          transform: `translateY(-${lift}px)`,
          transition: reducedMotion ? 'none' : `transform ${motion}`,
          pointerEvents: expanded ? 'auto' : 'none',
        }}
      >
        <Dock
          tabs={dockTabs}
          active={own ?? tab}
          onChange={(next) => {
            // Choosing a tab, Home included, leaves the update card.
            setUpdateCard(false);
            if (isOwn(next)) {
              setOwn(next);
              return;
            }
            setHome(false);
            setTab(next);
          }}
          onAdd={addTodo}
          rootRef={dockBox}
          focusable={expanded}
          attention={{ todos: overdue > 0 }}
          style={revealStyle(
            expanded,
            { transform: 'translateY(14px) scale(0.96)', filter: 'none' },
            revealDelayMs(2),
          )}
        />
      </div>
    </div>
  );
}
