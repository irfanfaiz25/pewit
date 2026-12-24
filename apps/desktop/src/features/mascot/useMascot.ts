import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MascotApi, MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';
import {
  HOLD_MS,
  MOMENT_MS,
  NOTICE_DELAY_MS,
  SLOW_AFTER_MS,
  START_MARK_MS,
  badgeOf,
  fidgets,
  greeting,
  idleAct,
  loopOf,
  moodOf,
  nextMomentIn,
  noticeOf,
  rememberWorking,
  settle,
  settled,
  signalsOf,
  sweating,
  type Badge,
  type IdleAct,
  type Loop,
  type Moment,
  type Mood,
  type SeenWorking,
  type Trip,
} from './mood';
import { tripEnd, tripMs, tripSteps, type Gait, type Side, type TripName } from './stroll';
import { agentKind, agentName } from './pillWords';

/** How often the bird asks whether it should hold still (locked, asleep, Low Power Mode). */
export const QUIET_POLL_MS = 30_000;
/** How often the 5 hour window is read for the sweat drop. */
export const LIMIT_POLL_MS = 60_000;
/** After Pewit opens, the island says nothing for this long: the first pass over old logs finds sessions that are not news. */
export const WARMUP_MS = 20_000;
/** The pause between two motions of "Show me". */
export const SHOWCASE_GAP_MS = 350;

/** What "Show me" in Settings plays, in order (D-127): every idle motion, then across and back. */
export const SHOWCASE: IdleAct[] = [
  { kind: 'moment', moment: 'glance' },
  { kind: 'moment', moment: 'blink' },
  { kind: 'moment', moment: 'crest' },
  { kind: 'moment', moment: 'preen' },
  { kind: 'moment', moment: 'fluff' },
  { kind: 'moment', moment: 'hop' },
  { kind: 'trip', trip: 'peek' },
  { kind: 'trip', trip: 'stroll' },
  { kind: 'trip', trip: 'stroll' },
];

const actMs = (act: IdleAct) => (act.kind === 'moment' ? MOMENT_MS[act.moment] : tripMs(act.trip));

/**
 * The setting (D-125), read once and kept in step with Settings. Null until known, so the notch never widens for a
 * bird the person turned off; a failed read leaves the notch as it was.
 */
export function useMascotMode(api: Pick<MascotApi, 'get' | 'onChanged'>): MascotMode | null {
  const [mode, setMode] = useState<MascotMode | null>(null);
  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    void api
      .get()
      .then((value) => !gone && setMode(value))
      .catch(() => {});
    void api
      .onChanged(setMode)
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [api]);
  return mode;
}

interface MascotOptions {
  api: Pick<MascotApi, 'quiet' | 'activity' | 'onPreview'>;
  /** Null while unknown: the bird stays away. */
  mode: MascotMode | null;
  /** The Home list: agents, requests and todos. */
  rows: NowRow[];
  /** What needs the person (the closed notch's count). */
  urgent: number;
  /** The bird is on screen: the notch rests closed and a full-screen app's menu bar is not over it. */
  visible: boolean;
  reducedMotion: boolean;
  /** Reads the usual Claude account's 5 hour share, or null when unknown. */
  readFiveHour: () => Promise<number | null>;
  /** The Home list has been read at least once; before that nothing is news. */
  ready?: boolean;
  /** Clock and dice, replaceable in tests. */
  now?: () => number;
  random?: () => number;
}

export interface Mascot {
  /** Off: the notch is as it was before the bird. */
  on: boolean;
  mood: Mood;
  moment: Moment | null;
  loop: Loop | null;
  sweat: boolean;
  /** Draw the pose only: Reduce Motion, unseen, or the Mac asks for quiet. */
  still: boolean;
  /** The right side of the pill; null while the bird stands there or is on its way. */
  badge: Badge;
  /** Where the bird is: 0 is the left slot, 1 the right one (see `stroll.ts`). */
  at: number;
  /** How long the move to `at` takes (0: no move). */
  moveMs: number;
  gait: Gait;
  /** Where it faces; null is towards the person. */
  look: Side | null;
  /** On a trip or standing on the right side: the middle and the right of the pill are its way. */
  away: boolean;
  /** How long the shown agent has worked (0 while nothing works). */
  workingMs: number;
  /** The 5 hour share as last read, in percent; null when nobody reported one. */
  fiveHour: number | null;
}

type Travel = { name: TripName; from: Side; index: number };

/**
 * The lapwing's life on the island (17H, D-125, D-127). Follows the Home list through the pure rules in `mood.ts`
 * (with the 3 s hold), plays idle acts on a random timer (small moments, and now and then preening or a trip along the
 * pill), shows the agent's mark, the working dots or a check on the right, and tells the island when the work starts
 * or ends, after the bird has greeted it. Every timer stops while the bird is off, unseen or quiet.
 */
export function useMascot({
  api,
  mode,
  rows,
  urgent,
  visible,
  reducedMotion,
  readFiveHour,
  ready = true,
  now = Date.now,
  random = Math.random,
}: MascotOptions): Mascot {
  const { t } = useTranslation();
  // Read through refs: a new clock or dice from the caller must never restart a timer.
  const clock = useRef(now);
  const dice = useRef(random);
  useEffect(() => {
    clock.current = now;
    dice.current = random;
  }, [now, random]);
  const [quiet, setQuiet] = useState(false);
  const [fiveHour, setFiveHour] = useState<number | null>(null);
  const [moment, setMoment] = useState<Moment | null>(null);
  const [hour, setHour] = useState(() => new Date(now()).getHours());
  const on = mode !== null && mode !== 'off';
  const live = on && visible && !quiet;
  const moving = live && !reducedMotion;

  // Quiet (locked, asleep, Low Power Mode), the hour and the 5 hour share: looked at only while the bird is shown.
  useEffect(() => {
    if (!on || !visible) return;
    let gone = false;
    const look = () => {
      void api
        .quiet()
        .then((value) => !gone && setQuiet(value))
        .catch(() => {});
      setHour(new Date(clock.current()).getHours());
    };
    const read = () => {
      void readFiveHour()
        .then((value) => !gone && setFiveHour(value))
        .catch(() => {});
    };
    look();
    read();
    const quietTimer = setInterval(look, QUIET_POLL_MS);
    const limitTimer = setInterval(read, LIMIT_POLL_MS);
    return () => {
      gone = true;
      clearInterval(quietTimer);
      clearInterval(limitTimer);
    };
  }, [api, on, visible, readFiveHour]);

  const signals = useMemo(() => signalsOf(rows, fiveHour, hour), [rows, fiveHour, hour]);
  const wanted = moodOf(signals);

  // The mood shown follows the wanted one after the hold; a timer settles a change that waits.
  const [state, setState] = useState(() => settled(wanted, now()));
  const [lastWanted, setLastWanted] = useState(wanted);
  if (wanted !== lastWanted) {
    setLastWanted(wanted);
    setState((previous) => settle(previous, wanted, now()));
  }
  useEffect(() => {
    if (state.candidate === state.mood) return;
    const left = Math.max(0, HOLD_MS - (clock.current() - state.since));
    // The timer is the hold: asking the clock again could find it a millisecond short, and nothing would ask a second time.
    const timer = setTimeout(
      () =>
        setState((previous) =>
          previous === state ? settled(previous.candidate, clock.current()) : previous,
        ),
      left,
    );
    return () => clearTimeout(timer);
  }, [state]);
  const mood = state.mood;

  // How long the agent works: the mark shows first, and pecking slows down later.
  const [shownMood, setShownMood] = useState(mood);
  const [workingSince, setWorkingSince] = useState(() => now());
  if (mood !== shownMood) {
    setShownMood(mood);
    if (mood === 'working') setWorkingSince(now());
  }
  const [, setTick] = useState(0);
  useEffect(() => {
    if (mood !== 'working') return;
    const timers = [START_MARK_MS, SLOW_AFTER_MS]
      .map((after) => after - (clock.current() - workingSince))
      .filter((left) => left > 0)
      .map((left) => setTimeout(() => setTick((n) => n + 1), left));
    return () => timers.forEach(clearTimeout);
  }, [mood, workingSince]);
  const workingFor = now() - workingSince;
  const workingRow = rows.find((row) => row.kind === 'agent_working');
  const rawBadge = badgeOf(
    urgent,
    signals,
    mood === 'working' && workingFor < START_MARK_MS,
    agentKind(workingRow?.agent ?? null),
  );

  // Plays a moment once, then the bird is still again.
  const play = useRef<(next: Moment) => void>(() => {});
  const momentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    play.current = (next) => {
      if (!moving) return;
      clearTimeout(momentTimer.current);
      setMoment(next);
      momentTimer.current = setTimeout(() => setMoment(null), MOMENT_MS[next]);
    };
  }, [moving]);
  useEffect(() => () => clearTimeout(momentTimer.current), []);

  // Trips along the pill. The bird lives on the left; a stroll leaves it on the right until the next one, and anything
  // that needs the right side or the bird sends it home. Unseen or under Reduce Motion it is simply back on the left.
  const [side, setSide] = useState<Side>('left');
  const [travel, setTravel] = useState<Travel | null>(null);
  if (!moving && (travel !== null || side !== 'left')) {
    setTravel(null);
    setSide('left');
  }
  const canTravel = mood === 'idle' && rawBadge === null;
  const away = travel ? travel.name !== 'home' : side === 'right';
  if (moving && away && !canTravel) setTravel({ name: 'home', from: side, index: 0 });
  const go = useRef<(trip: Trip) => void>(() => {});
  useEffect(() => {
    go.current = (trip) => {
      if (!moving || !canTravel) return;
      setTravel((current) => current ?? { name: trip, from: side, index: 0 });
    };
  }, [moving, canTravel, side]);
  useEffect(() => {
    if (!travel) return;
    const steps = tripSteps(travel.name, travel.from);
    const step = steps[travel.index];
    if (!step) return;
    if (step.moment) play.current(step.moment);
    const timer = setTimeout(() => {
      if (travel.index + 1 < steps.length) {
        setTravel({ ...travel, index: travel.index + 1 });
      } else {
        setSide(tripEnd(travel.name, travel.from));
        setTravel(null);
      }
    }, step.ms);
    return () => clearTimeout(timer);
  }, [travel]);

  // A new mood may be greeted (it perks up when an agent starts, hops when the work is done, stretches on waking).
  const greeted = useRef(mood);
  useEffect(() => {
    const from = greeted.current;
    greeted.current = mood;
    const hello = from === mood ? null : greeting(from, mood);
    if (hello) play.current(hello);
  }, [mood]);

  // Idle acts on a random timer, only while the bird fidgets and can be seen.
  useEffect(() => {
    if (!moving || !fidgets(mood) || mode === null) return;
    const pace = mode;
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => {
      timer = setTimeout(
        () => {
          const act = idleAct(pace, dice.current(), canTravel);
          if (act.kind === 'moment') play.current(act.moment);
          else go.current(act.trip);
          plan();
        },
        nextMomentIn(pace, dice.current()),
      );
    };
    plan();
    return () => clearTimeout(timer);
  }, [moving, mood, mode, canTravel]);

  // "Show me" from Settings: every motion once, so the person need not wait for one.
  const showcase = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    let gone = false;
    let off: (() => void) | undefined;
    const start = () => {
      showcase.current.forEach(clearTimeout);
      let at = 0;
      showcase.current = SHOWCASE.map((act) => {
        const timer = setTimeout(() => {
          if (act.kind === 'moment') play.current(act.moment);
          else go.current(act.trip);
        }, at);
        at += actMs(act) + SHOWCASE_GAP_MS;
        return timer;
      });
    };
    void api
      .onPreview(start)
      .then((stop) => {
        if (gone) stop();
        else off = stop;
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
      showcase.current.forEach(clearTimeout);
    };
  }, [api]);

  // Start and end of work, told in the island (it follows "Show alerts in the notch" in Rust) once the bird greeted it.
  // The first look is only remembered: agents that were already there when Pewit opened are not news.
  const mountedAt = useRef(now());
  const before = useRef<NowRow[] | null>(null);
  const seenWorking = useRef<SeenWorking>(new Map());
  const notices = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => notices.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (!ready) return;
    const previous = before.current;
    before.current = rows;
    const at = clock.current();
    // The reader may still be going through old logs just after Pewit opens: nothing it finds then is news either.
    const warm = at - mountedAt.current >= WARMUP_MS;
    const notice =
      on && warm && previous ? noticeOf(previous, rows, seenWorking.current, at) : null;
    seenWorking.current = rememberWorking(seenWorking.current, rows, at);
    if (!notice) return;
    const tone = notice.kind;
    let title: string;
    let detail: string;
    let agent: string | null = null;
    if (notice.kind === 'started') {
      agent = notice.row.agent;
      title = t('mascot.notice.started', { name: agentName(notice.row.agent) });
      detail = notice.row.title;
    } else {
      title = t('mascot.notice.finished', { count: notice.count });
      detail = t('mascot.notice.finishedDetail');
    }
    notices.current.push(
      setTimeout(
        () => void api.activity(tone, title, detail, agent).catch(() => {}),
        NOTICE_DELAY_MS,
      ),
    );
  }, [rows, ready, on, api, t]);

  const step = travel ? (tripSteps(travel.name, travel.from)[travel.index] ?? null) : null;
  const still = !moving;
  return {
    on,
    mood,
    moment: still ? null : moment,
    loop: still || travel ? null : loopOf(mood, workingFor),
    sweat: sweating(fiveHour),
    still,
    badge: away || travel ? null : rawBadge,
    at: step ? step.at : side === 'right' ? 1 : 0,
    moveMs: step && step.gait !== 'stand' ? step.ms : 0,
    gait: step ? step.gait : 'stand',
    look: step ? step.look : null,
    away: away || travel !== null,
    workingMs: mood === 'working' ? workingFor : 0,
    fiveHour,
  };
}
