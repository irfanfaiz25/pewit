import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalHostContext, useModalHost } from '@/components/ui/modalHost';
import { IconButton } from '@/components/ui/IconButton';
import { copyNotice } from '@/features/capture/notice';
import { useCapture, useCaptureShortcut } from '@/features/capture/useCapture';
import { PanelContent } from '@/features/panel/PanelContent';
import { FocusTodoContext, type FocusTodo } from '@/features/timer/focusContext';
import { PillTimer } from '@/features/timer/PillTimer';
import { TimerStrip } from '@/features/timer/TimerStrip';
import { TimerTab } from '@/features/timer/TimerTab';
import { endsAt } from '@/features/timer/time';
import { useTimer } from '@/features/timer/useTimer';
import { QuickAdd } from '@/features/todos/QuickAdd';
import { tauriTimerApi } from '@/lib/ipc/timer';
import { PanelSizeContext } from '@/features/panel/panelSize';
import { usePanelSession } from '@/features/panel/usePanelSession';
import { NotchTabs, isOwn, type NotchTab, type OwnTab } from '@/features/island/NotchTabs';
import { visibleModules } from '@/features/island/modules';
import { dayRange, minutesOf, minutesOnDay, momentsOf } from '@/features/island/moments';
import { HomeView } from '@/features/island/HomeView';
import { useWorkRuns } from '@/features/island/useWorkRuns';
import { highestFiveHour } from '@/features/usage/homeUsage';
import { useHomeUsage } from '@/features/usage/useHomeUsage';
import { MusicMessage, MusicPill, MusicStrip, MusicTab } from '@/features/music/MusicViews';
import { useLinger } from '@/features/music/useLinger';
import { useMusic } from '@/features/music/useMusic';
import { tauriMusicApi } from '@/lib/ipc/music';
import { PrayerTab } from '@/features/prayer/PrayerTab';
import { PillPrayer } from '@/features/prayer/PillPrayer';
import { RamadanAsk } from '@/features/prayer/RamadanAsk';
import { fastGoal, nearPrayer } from '@/features/prayer/near';
import { MirrorView } from '@/features/mirror/MirrorView';
import { useMirror } from '@/features/mirror/useMirror';
import { pageWebcams } from '@/features/mirror/webcam';
import { tauriCameraApi } from '@/lib/ipc/camera';
import { renewAsk, renewMeeting, renewPrayer, renewRamadan } from '@/features/prayer/renew';
import { leftText, minutesUntil } from '@/features/prayer/times';
import { usePrayer } from '@/features/prayer/usePrayer';
import { isFindings, NEEDS_YOU } from '@/features/island/homeLead';
import { tauriPrayerApi } from '@/lib/ipc/prayer';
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
import { statusTicksOf } from '@/features/mascot/statusTicks';
import { TickRow } from '@/components/ui/ticks/TickRow';
import { PeekStrip } from './PeekStrip';
import { Reveal, revealWhen } from './Reveal';
import { PillLine } from '@/features/mascot/PillLine';
import { pillLineOf, type PillLine as PillWords } from '@/features/mascot/pillWords';
import { useMascot, useMascotMode } from '@/features/mascot/useMascot';
import { tauriMascotApi } from '@/lib/ipc/mascot';
import { CodeTab } from '@/features/usage/CodeTab';
import { NOW_LIMIT, useNow } from '@/features/island/useNow';
import { SpaceMenu } from '@/features/spaces/SpaceMenu';
import { nextDueToday } from '@/features/todos/due';
import { tauriDataApi } from '@/lib/ipc/data';
import { tauriFindingsApi } from '@/lib/ipc/findings';
import { tauriCaptureApi } from '@/lib/ipc/capture';
import { RecordStrip } from '@/features/findings/recording/RecordStrip';
import { useRecordingNow } from '@/features/findings/recording/useRecordingNow';
import { tauriIslandApi } from '@/lib/ipc/island';
import { tauriRecordingNowApi } from '@/lib/ipc/record';
import { tauriIslandStatusApi } from '@/lib/ipc/islandStatus';
import { tauriNotchHoverApi } from '@/lib/ipc/notchHover';
import { tauriNotchSwipeApi } from '@/lib/ipc/notchSwipe';
import { tauriNowApi } from '@/lib/ipc/now';
import { tauriSettingsWindowApi } from '@/lib/ipc/settingsWindow';
import { tauriIslandModulesApi } from '@/lib/ipc/islandModules';
import { tauriNotchGlassApi, type GlassMotion } from '@/lib/ipc/notchGlass';
import { tauriNotchApi, type NotchLayout, type NotchState } from '@/lib/ipc/notch';
import { useReducedMotion } from '@/lib/motion';
import { useOverlayReach } from '@/lib/overlays';
import { IslandView } from './IslandView';
import { useIsland } from './useIsland';
import { isIsland, useNotch } from './useNotch';
import { GlassGround } from './GlassGround';
import { useBodyZone } from './useBodyZone';
import { useGlass } from './useGlass';
import { LIST_BODY, usePanelHeight } from './usePanelHeight';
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
/** The bottom corners of the open panel. */
const PANEL_RADIUS = 34;

/** The row of tabs under the header, which stays black on glass (D-167). */
const TABS_HEIGHT = 50;

/** The mirror's height for its width: the shape a Mac's camera has. */
const MIRROR_SHAPE = 9 / 16;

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
  const { t } = useTranslation();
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
  const session = usePanelSession();
  const { workspace, now, tab, setTab, setSearching } = session;
  /** The minute the page shows. Every "in 8 min" is counted from it, so no two places disagree. */
  const nowMs = new Date(`${now.date}T${now.time}`).getTime();
  // Prayer times (Phase 20): off, or without a city, there is no tab. The tab has its own minute, only while it is seen;
  // Home and the closed notch follow the page's.
  const [prayerSeen, setPrayerSeen] = useState(false);
  const prayer = usePrayer(tauriPrayerApi, { active: prayerSeen, clock: nowMs });
  const near = nearPrayer(prayer.state, nowMs);
  const asked = prayer.state?.ask ?? null;
  const prayerAsk = asked && { ask: asked, minutes: minutesUntil(asked.endsAt, nowMs) };
  const onHome = prayer.state?.prefs.onHome === true;
  const goal = onHome ? fastGoal(prayer.state, nowMs) : null;
  const goalLeft = goal && leftText(goal.minutes);
  /** "Iftar 18:14, in 2 h 5 min", for Home on a day of fasting (D-205). */
  const fastLine =
    goalLeft &&
    t('prayer.fastLine', {
      name: t(`prayer.names.${goal.name}`),
      time: goal.tomorrow ? t('prayer.tomorrow', { time: goal.time }) : goal.time,
      left: t(goalLeft.key, goalLeft.values),
    });
  // The mirror (D-170) lies over the body of the open panel until it is closed.
  const mirror = useMirror(tauriCameraApi);
  // The screen is being recorded for a finding (D-214): the closed notch says how long, and has Stop.
  const recording = useRecordingNow(tauriRecordingNowApi);
  const notch = useNotch(tauriNotchApi, {
    recording: recording !== null,
    // The viewer of a finding's pictures has the keyboard while it is open, and gives it back (D-203). So has macOS while
    // it asks for Touch ID (D-210).
    holdOpen: mirror.asking || session.findings.check.zooming || session.notes.secrets.asking,
    pill:
      near !== null ||
      (statusOn && urgent > 0) ||
      timer !== null ||
      installing ||
      musicOnPill ||
      (mascotMode !== null && mascotMode !== 'off'),
    openDelayMs: hover.openMs,
    closeDelayMs: hover.closeMs,
  });
  const fold = notch.collapse;
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void tauriNotchApi.onFold(fold).then((stop) => {
      if (gone) stop();
      else off = stop;
    });
    return () => {
      gone = true;
      off?.();
    };
  }, [fold]);
  const swipeOn = useNotchSwipe(tauriNotchSwipeApi);
  const modules = useIslandModules(tauriIslandModulesApi);
  const musicOff = music.state?.prefs.enabled !== true;
  const onWheel = useSwipe({
    enabled: swipeOn,
    visual: notch.visual,
    open: notch.expand,
    close: notch.collapse,
  });
  const capture = useCapture(tauriCaptureApi);
  const { layout, visual } = notch;
  // Home (the Now list) is the notch's own first tab; the other tabs are the shared panel's.
  // `own` is what the notch shows itself in place of a shared tab: Home, Code, Timer, Prayer times or Music (D-100, 17D, D-138, D-169, D-143).
  const [own, setOwn] = useState<OwnTab | null>('home');
  const home = own === 'home';
  const prayerShown = own === 'prayer' && visual === 'expanded';
  if (prayerShown !== prayerSeen) setPrayerSeen(prayerShown);
  const prayerOff = !prayer.state?.place;
  /** Tabs that are not in the row now, whatever was chosen in Settings. */
  const without: Partial<Record<NotchTab, boolean>> = {
    music: musicOff,
    prayer: prayerOff,
    findings: !session.findings.any,
  };
  const tabs = visibleModules(modules)
    .map((module) => module.id)
    .filter((id) => !without[id]);
  const setHome = (on: boolean) => setOwn(on ? 'home' : null);
  // Agent usage for Home's cards: read only while Home is open and only if the person turned the reader on (D-130).
  // How long the working agents have worked, for the Home banner (D-133).
  const elapsedMs = useWorkRuns(nowList.list.rows, !nowList.loading, home && visual === 'expanded');
  const homeUsage = useHomeUsage(tauriUsageApi, home && visual === 'expanded');
  const [lastTab, setLastTab] = useState(tab);
  const [lastCalled, setLastCalled] = useState(session.called);
  if (tab !== lastTab || session.called !== lastCalled) {
    // Something else chose a tab (smart paste, a search result): leave Home for it.
    setLastTab(tab);
    setLastCalled(session.called);
    setHome(false);
    mirror.setOpen(false);
  }
  if (session.searching && own !== null) setOwn(null);
  // Search has its field in the body, under the mirror.
  if (session.searching && mirror.open) mirror.setOpen(false);
  // A tab the person just hid in Settings leaves the row: if it was open, Home takes over. A tab
  // that a search result opens is not in the row either, and that is fine, so only a change counts.
  const hiddenKey = modules.hidden.join(',');
  const [lastHidden, setLastHidden] = useState(hiddenKey);
  if (hiddenKey !== lastHidden) {
    setLastHidden(hiddenKey);
    // Home is never hidden, so one test serves the notch's own tabs and the shared ones.
    if (modules.hidden.includes(own ?? tab)) {
      setHome(true);
    }
  }

  // Music or prayer times were turned off while their tab was open.
  if ((own === 'music' && musicOff) || (own === 'prayer' && prayerOff)) setOwn('home');

  // Another tab, whoever chose it, takes the place of an open todo.
  const [lastOwn, setLastOwn] = useState(own);
  if (own !== lastOwn) {
    setLastOwn(own);
    session.closeTodo();
  }

  // The update card takes Home's place; choosing another tab (or search) leaves it.
  const [updateCard, setUpdateCard] = useState(false);
  if (updateCard && !home) setUpdateCard(false);
  const openUpdateCard = () => {
    session.closeTodo();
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
  // A prayer marked in the tab or in a message: the list has its question, and does not hear of it by itself.
  const answered = asked ? `${asked.prayer} ${prayer.state?.prayed}` : '';
  useEffect(() => reloadNow(), [answered, reloadNow]);
  // The first opening after an update says what is new, once.
  const [greeted, setGreeted] = useState(false);
  if (isOpen && !greeted && updater.state?.whatsNew) {
    setGreeted(true);
    openUpdateCard();
  }
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (!isOpen) {
      setSearching(false);
      // The next opening does not start the camera.
      mirror.setOpen(false);
    }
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

  // The panel is as high as its content (D-115). A tab with a list keeps a least height, so it does not jump
  // with every item. The window never changes size: only the shape and the pointer zone follow.
  const headerHeight = layout ? layout.collapsed.height + 2 : 0;
  const fullBody = layout ? layout.expanded.height - layout.gap : 0;
  const showsList = own === null || session.searching || session.openTodo !== null;
  const [measureBody, contentBody] = usePanelHeight(headerHeight, fullBody);
  // A dialog can be higher than the content, so the panel has its full height while one is open (D-166).
  const { host: modalHost, ref: setModalNode, open: modalOpen } = useModalHost();
  // Gone with the first frame of closing, not with its last.
  const mirrorShown = mirror.open && isOpen;
  const mirrorBody = layout
    ? Math.min(fullBody, headerHeight + Math.round(bodyWidth(layout, 'expanded') * MIRROR_SHAPE))
    : 0;
  const panelBody = modalOpen ? fullBody : mirrorShown ? mirrorBody : contentBody;
  // The panel just opened: look at the calendar now rather than at the next poll (a meeting added a moment ago shows at once).
  const reloadCalendar = calendar.reload;
  useEffect(() => {
    if (isOpen) reloadCalendar();
  }, [isOpen, reloadCalendar]);
  // The empty part of the window under the body lets clicks through (D-110).
  // While a menu is open that is longer than the panel, it does not: a click on it is meant for it (D-181).
  const overlayReach = useOverlayReach();
  const reach = layout ? Math.min(fullBody, Math.max(panelBody, overlayReach - layout.gap)) : null;
  useBodyZone(tauriNotchApi, visual === 'expanded', reach);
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
    // Checked or answered while the panel was open: nothing waits any more.
    // And "in 10 minutes" is counted again.
    renew: (message) => {
      if (message.kind === 'findings_ready' || message.kind === 'findings_answered') {
        return nowList.list.rows.some(isFindings) ? message : null;
      }
      if (message.kind === 'prayer_ask') return renewAsk(message, prayer.state, Date.now(), t);
      if (message.kind === 'ramadan') return renewRamadan(message, prayer.state);
      if (message.kind === 'prayer_meeting') {
        return renewMeeting(message, calendar.events, Date.now());
      }
      return message.kind === 'prayer' ? renewPrayer(message, Date.now(), t) : message;
    },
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

  const expanded = visual === 'expanded';
  const peek = visual === 'peek';
  const islandShown = isIsland(visual);
  // The ears blend a notch into the menu bar; a floating pill is a capsule and has none.
  const showEars = visual !== 'collapsed' && !floating;
  const closed = visual === 'collapsed' || visual === 'pill';
  const bottomRadius = expanded
    ? PANEL_RADIUS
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
  const glassMotion: GlassMotion = reducedMotion
    ? 'none'
    : closed
      ? 'collapse'
      : peek
        ? 'peek'
        : islandShown
          ? 'island'
          : 'expand';
  // What is drawn: the state's shape, or for a frame the last one while the native glass starts to shrink (D-167).
  const { shape, glass } = useGlass(tauriNotchGlassApi, {
    open: expanded,
    target: {
      width: layout ? bodyWidth(layout, visual) : 0,
      height: !layout ? 0 : expanded ? panelBody : layout[visual].height,
      radius: bottomRadius,
      topRadius,
    },
    motion: glassMotion,
  });

  if (!layout) return null;
  /** The Findings tab on what developers answered. */
  const showAnswered: typeof session.showAnswered = (where) => {
    openTab('findings');
    session.showAnswered(where);
  };
  /** The todo a reminder is about, if it is about one. */
  const todoOfReminder = (id: string) => {
    const target = session.reminders.reminders.find((one) => one.id === id)?.target;
    return target?.kind === 'todo' ? target.id : null;
  };
  /** Opens a todo over what the panel shows. */
  const showTodo = (id: string) => {
    mirror.setOpen(false);
    session.showTodo(id);
  };
  // A click on the island opens what it is about: the panel for a reminder or a check-in (they
  // wait there), Settings for an update or an agent's change.
  const openIsland = () => {
    const shown = island.message;
    if (!shown) return;
    if (shown.kind === 'timer') setOwn('timer');
    if (shown.kind === 'reminder' && shown.reminderId) {
      const todo = todoOfReminder(shown.reminderId);
      if (todo) showTodo(todo);
    }
    if (shown.kind === 'track') setOwn('music');
    if (shown.kind === 'prayer' || shown.kind === 'prayer_ask' || shown.kind === 'ramadan') {
      setOwn('prayer');
    }
    // The meeting leads there, with Join.
    if (shown.kind === 'prayer_meeting') openTab('home');
    if (shown.kind === 'finding') openTab('findings');
    if (shown.kind === 'findings_ready' || shown.kind === 'findings_answered') {
      showAnswered({ findingId: shown.findingId });
    }
    if (shown.kind === 'update') {
      island.done({ keepShape: true });
      openUpdateCard();
      notch.expand();
    } else if (shown.kind === 'update_ask' || shown.kind === 'agent') {
      island.done();
      void tauriSettingsWindowApi.open();
    } else if (shown.kind === 'stopped') {
      island.done();
      void tauriSettingsWindowApi.open('about');
    } else if (shown.kind === 'copied') {
      island.done();
    } else {
      island.done({ keepShape: true });
      notch.expand();
    }
  };

  // Geometry. The native window always has the open panel's frame (D-108: a resize repainted a
  // frame late, and the shape flickered sideways); the shape is clipped down to the size of
  // `visual`, centered under the notch.
  const windowFrame = layout.expanded;
  const earPad = layout.ear;
  const containerWidth = windowFrame.width - 2 * earPad;
  const targetWidth = shape.width;
  const bodyHeight = (state: NotchState) =>
    state === 'expanded' ? panelBody : layout[state].height;
  // The shape is sized from the window's centre and top, in percentages of the window itself, never
  // from numbers that depend on the window's size. The native window is resized at the ends of a move
  // and can lag the page by a frame; with this, a resize changes nothing that is drawn (before, the
  // shape jumped sideways for one frame, and the insets animated again after a shrink).
  const clip = `inset(0px calc(50% - ${targetWidth / 2}px) calc(100% - ${shape.height}px) calc(50% - ${targetWidth / 2}px) round ${shape.topRadius}px ${shape.topRadius}px ${shape.radius}px ${shape.radius}px)`;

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

  const openMirror = () => {
    setSearching(false);
    mirror.setOpen(true);
  };

  /** Choosing a tab, Home included, leaves the update card, the search and a scan's result. */
  const openTab = (next: NotchTab) => {
    session.closeTodo();
    setUpdateCard(false);
    setSearching(false);
    capture.dismiss();
    if (isOwn(next)) {
      setOwn(next);
      return;
    }
    setHome(false);
    setTab(next);
  };

  const fired = new Set(session.reminders.waiting.map((reminder) => reminder.id));
  // A reminder that fired is in the bar above Home, with its snooze: it is not said twice.
  const homeNow = {
    ...nowList,
    list: { ...nowList.list, rows: nowList.list.rows.filter((row) => !fired.has(row.id)) },
  };
  const moments = momentsOf({
    today: now.date,
    nowMs,
    rows: nowList.list.rows,
    reminders: session.reminders.reminders,
    calendar,
    checkins: session.checkins.pending,
    usage: homeUsage,
    prayer: prayer.state,
  });
  const countdownEnd = timer ? endsAt(timer) : null;

  const focusTodo = (todo: FocusTodo) => {
    timerState.act({ do: 'start', kind: 'pomodoro', minutes: null, todo });
    setOwn('timer');
  };
  // In the pill, what waits for the person and an agent just starting or done win over everything else. After that a
  // download, then the time, then music. A prayer in its last minutes gives way only to a request, a reminder that is due, a
  // download and a timer (D-169): it is gone in ten minutes, a late todo is not.
  const pillFree = mascot.on
    ? mascot.badge === null || mascot.badge.kind === 'working'
    : !(statusOn && urgent > 0);
  const downloadInPill = installing && pillFree;
  const timerInPill = timer !== null && pillFree;
  const waiting =
    session.reminders.waiting.length > 0 ||
    nowList.list.rows.some((row) => NEEDS_YOU.includes(row.kind));
  const prayerInPill = waiting || installing || timer !== null ? null : near;
  const musicInPill =
    !prayerInPill &&
    musicOnPill &&
    music.track !== null &&
    pillFree &&
    !installing &&
    timer === null;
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
  /** Findings a developer fixed or wrote about, in any Space, as on Home. */
  const findingsWaiting = nowList.list.rows
    .filter(isFindings)
    .reduce((sum, row) => sum + (row.count ?? 1), 0);
  const updateWaiting = Boolean(updater.state?.available) && !updater.state?.skipped;
  const nextDue = nextDueToday(workspace.todos, now);
  // From the centre of the pill's left slot to the centre of its right one: how far the lapwing walks (D-127). The
  // row has 12 px of padding (px-3) on each side and the notch's width in the middle.
  const pillSpan = (bodyWidth(layout, 'pill') - 24 + layout.collapsed.width) / 2;
  // A floating pill, whose middle is seen, gets a line of ticks and one line of status (D-128, D-148). Under a notch only
  // the two wings show, so the pill stays plain black there. The words step aside while the bird walks through the middle.
  const clockNow = minutesOf(now.time) ?? 0;
  const ticks = statusTicksOf(mascot.mood, mascot.fiveHour, dayRange(clockNow, moments), clockNow);
  const worker = nowList.list.rows.find((row) => row.kind === 'agent_working');
  const floatingPill = visual === 'pill' && mascot.on && middleSeen;
  const pillLine: PillWords =
    floatingPill && !mascot.away
      ? prayerInPill
        ? { kind: 'prayer', name: prayerInPill.name, time: prayerInPill.time }
        : pillLineOf(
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
        className={`text-ink absolute ${glass ? '' : 'bg-notch'}`}
        data-glass={glass ? '' : undefined}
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
        {glass && (
          <GlassGround
            top={headerHeight + TABS_HEIGHT}
            // The panel folds away over its ground: only a change of its own height moves the fade.
            height={expanded ? shape.height : panelBody}
            transition={reducedMotion ? 'none' : `transform ${motion}`}
          />
        )}
        {/* While it records nothing here opens the panel: a click beside Stop would. */}
        {!expanded && !islandShown && !recording && (
          <button
            type="button"
            aria-label={
              visual === 'pill' && prayerInPill
                ? t('prayer.pill', {
                    name: t(`prayer.names.${prayerInPill.name}`),
                    left: t('prayer.left.minutes', { m: prayerInPill.minutes }),
                  })
                : visual === 'pill' && statusOn && urgent > 0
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
            <span
              className="ticks-fine absolute inset-x-12 bottom-[3px]"
              data-testid="pill-ticks"
              data-about={ticks.about}
            >
              <TickRow count={ticks.count} share={ticks.share} tone={ticks.tone} height={4} />
            </span>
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
              <span className="block text-[11px] font-semibold tabular-nums">
                {percentOf(updatePhase) === null ? '…' : `${percentOf(updatePhase)}%`}
              </span>
            ) : timerInPill ? (
              <PillTimer timer={timer} shown={visual === 'pill'} />
            ) : prayerInPill && !mascot.away ? (
              <PillPrayer minutes={prayerInPill.minutes} />
            ) : mascot.on ? (
              <PillBadge badge={mascot.badge} />
            ) : urgent > 0 ? (
              <span className="bg-clay text-on-clay block min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums">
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

        <div
          aria-hidden={!peek}
          className={`absolute top-0 left-1/2 text-[12px] ${recording ? '' : 'pointer-events-none'}`}
          style={{
            width: bodyWidth(layout, 'peek'),
            height: layout.peek.height,
            transform: 'translateX(-50%)',
            visibility: peek ? 'visible' : 'hidden',
          }}
          data-paused={peek ? undefined : 'true'}
        >
          {recording ? (
            <RecordStrip now={recording} gap={layout.collapsed.width} api={tauriRecordingNowApi} />
          ) : (
            <PeekStrip
              shown={peek}
              reducedMotion={reducedMotion}
              gap={layout.collapsed.width}
              middleSeen={middleSeen}
              mood={mascot.mood}
              bird={mascot.on}
              urgent={urgent}
              ticks={ticks}
              fiveHour={mascot.fiveHour}
              worker={worker ?? null}
              dueToday={dueToday}
              nextTime={nextDue?.dueTime ?? null}
              prayer={prayerInPill}
              track={musicInPill ? music.track : null}
              art={music.art}
            />
          )}
        </div>

        {/* The island: a message growing out of the notch (D-073) */}
        <div
          className="absolute left-1/2"
          style={{
            top: 0,
            width: bodyWidth(layout, 'island'),
            height: layout.island.height,
            transform: 'translateX(-50%)',
            visibility: islandShown && !trackShown ? 'visible' : 'hidden',
          }}
        >
          <IslandView
            message={trackShown ? null : island.message}
            top={layout.collapsed.height}
            shown={islandShown}
            reducedMotion={reducedMotion}
            onOpen={openIsland}
            onDone={island.done}
            api={tauriDataApi}
            timer={timerState}
            onDailyCheck={updater.turnOnDaily}
            onUndoFinding={(id) => tauriFindingsApi.remove(id)}
            prayer={tauriPrayerApi}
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
          data-panel-open={expanded ? '' : undefined}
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
              height: headerHeight,
              // `minmax(0, 1fr)`: a wide side may never push the gap away from the notch (or the
              // pill drawn in its place).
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
                  icon="mirror"
                  tone="onDark"
                  tabIndex={expanded ? 0 : -1}
                  label={t('mirror.open')}
                  aria-expanded={mirrorShown}
                  onClick={() => (mirrorShown ? mirror.setOpen(false) : openMirror())}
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
            // Under the mirror it is out of reach, and keeps its place for afterwards.
            inert={mirrorShown}
            className="isolate flex min-h-0 flex-none flex-col px-5 pb-4"
            style={{
              maxHeight: fullBody - headerHeight,
              minHeight: showsList ? LIST_BODY - headerHeight : undefined,
            }}
          >
            <Reveal show={expanded} className="relative z-10 mt-1 mb-4 shrink-0">
              <NotchTabs
                tabs={tabs}
                active={own ?? tab}
                onChange={openTab}
                focusable={expanded}
                attention={{ todos: overdue, findings: findingsWaiting }}
                onArrange={() => void tauriSettingsWindowApi.open('notch')}
              />
            </Reveal>
            <ModalHostContext.Provider value={modalHost}>
              <FocusTodoContext.Provider value={focusTodo}>
                <PanelContent
                  session={session}
                  capture={capture}
                  homeKey={own ?? 'home'}
                  bird={mascot.on}
                  home={
                    own === 'timer' ? (
                      <TimerTab
                        state={timerState}
                        focusable={expanded}
                        bird={mascot.on}
                        onDone={(id) => void tauriDataApi.todosSetDone(id, true).catch(() => {})}
                      />
                    ) : own === 'prayer' ? (
                      <PrayerTab
                        prayer={prayer}
                        focusable={expanded}
                        bird={mascot.on}
                        onRemind={() => void tauriSettingsWindowApi.open('prayer')}
                      />
                    ) : own === 'music' ? (
                      <MusicTab
                        music={music}
                        frame={frameOf('expanded', PANEL_RADIUS)}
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
                        now={homeNow}
                        clock={now}
                        moments={moments}
                        runsUntil={countdownEnd === null ? null : minutesOnDay(countdownEnd, nowMs)}
                        api={tauriDataApi}
                        focusable={expanded}
                        onOpenTab={openTab}
                        onOpenTodo={showTodo}
                        todoOfReminder={todoOfReminder}
                        onFindings={(spaceId, filter) => showAnswered({ spaceId, filter })}
                        onOpenAgents={() => void tauriSettingsWindowApi.open()}
                        onJoin={(id) => void calendar.join(id)}
                        onCheckCamera={openMirror}
                        prayerAsk={prayerAsk}
                        fast={fastLine}
                        onPrayed={(asked) => prayer.mark(asked, true)}
                        bird={mascot.on}
                        elapsedMs={elapsedMs}
                        usage={homeUsage}
                        banner={
                          // One notice at a time: a reminder that fired comes first (Settings has a dot meanwhile).
                          // A newer Pewit comes before the question about Ramadan,
                          // which can stay open for weeks and waits in its tab and in Settings too.
                          fired.size === 0 &&
                          (onHome && !updateWaiting && prayer.state?.ramadan?.open ? (
                            <div className="mb-3 shrink-0">
                              <RamadanAsk
                                state={prayer.state}
                                focusable={expanded}
                                onAnswer={prayer.setRamadan}
                              />
                            </div>
                          ) : (
                            <UpdateBanner
                              updater={updater}
                              focusable={expanded}
                              onOpen={openUpdateCard}
                            />
                          ))
                        }
                        running={
                          (timer || (musicOnHome && music.track)) && (
                            <div className="mt-3.5 flex shrink-0 items-center gap-6">
                              {musicOnHome && music.track && (
                                <MusicStrip
                                  music={music}
                                  track={music.track}
                                  style={musicStyle}
                                  shown={expanded}
                                  reducedMotion={reducedMotion}
                                />
                              )}
                              <TimerStrip
                                beside={musicOnHome && music.track !== null}
                                state={timerState}
                                focusable={expanded}
                                onOpen={() => setOwn('timer')}
                              />
                            </div>
                          )
                        }
                        add={
                          <QuickAdd
                            api={tauriDataApi}
                            now={now}
                            error={workspace.error ?? session.reminders.error}
                            onSubmit={workspace.quickAdd}
                            onReminder={session.reminders.quickAdd}
                            onAddMany={workspace.addMany}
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
            </ModalHostContext.Provider>
          </div>
          {mirrorShown && (
            <div className="absolute inset-x-0 bottom-0" style={{ top: headerHeight }}>
              <MirrorView mirror={mirror} api={tauriCameraApi} webcams={pageWebcams} />
            </div>
          )}
        </div>

        {/* Dialogs of the panel. They fold away with it and are there again when it opens; `transform` makes their
            `fixed` mean this box. */}
        <div
          ref={setModalNode}
          className="absolute top-0 left-1/2 z-50"
          style={
            {
              width: modalOpen ? bodyWidth(layout, 'expanded') : 0,
              height: modalOpen ? bodyHeight('expanded') : 0,
              transform: 'translateX(-50%)',
              visibility: expanded ? 'visible' : 'hidden',
              '--modal-top': `${headerHeight + 8}px`,
            } as CSSProperties
          }
        />
      </div>
    </div>
  );
}
