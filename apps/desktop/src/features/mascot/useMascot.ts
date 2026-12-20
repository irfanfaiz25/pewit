import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MascotApi, MascotMode } from '@/lib/ipc/mascot';
import type { NowRow } from '@/lib/ipc/now';
import {
  HOLD_MS,
  MOMENT_MS,
  SLOW_AFTER_MS,
  badgeOf,
  fidgets,
  greeting,
  idleMoment,
  loopOf,
  moodOf,
  nextMomentIn,
  noticeOf,
  settle,
  settled,
  signalsOf,
  sweating,
  type Badge,
  type Loop,
  type Moment,
  type Mood,
  type Signals,
} from './mood';

/** How often the bird asks whether it should hold still (locked, asleep, Low Power Mode). */
export const QUIET_POLL_MS = 30_000;
/** How often the 5 hour window is read for the sweat drop. */
export const LIMIT_POLL_MS = 60_000;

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
  api: Pick<MascotApi, 'quiet' | 'activity'>;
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
  badge: Badge;
}

/**
 * The lapwing's life on the island (17H, D-125). Reads the setting, follows the Home list through the pure rules in
 * `mood.ts` (with the 3 s hold), plays short moments on a random timer while it fidgets, and tells the island when the
 * work starts or ends. Every timer stops while the bird is off, unseen or quiet, so a resting notch costs nothing.
 */
export function useMascot({
  api,
  mode,
  rows,
  urgent,
  visible,
  reducedMotion,
  readFiveHour,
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
    const timer = setTimeout(
      () => setState((previous) => settle(previous, previous.candidate, clock.current())),
      left,
    );
    return () => clearTimeout(timer);
  }, [state]);
  const mood = state.mood;

  // Plays a moment once, then the bird is still again.
  const play = useRef<(next: Moment) => void>(() => {});
  const momentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    play.current = (next) => {
      if (!live || reducedMotion) return;
      clearTimeout(momentTimer.current);
      setMoment(next);
      momentTimer.current = setTimeout(() => setMoment(null), MOMENT_MS[next]);
    };
  }, [live, reducedMotion]);
  useEffect(() => () => clearTimeout(momentTimer.current), []);

  // A new mood may be greeted (a hop when the work is done, a stretch on waking, a look at a request).
  const [shownMood, setShownMood] = useState(mood);
  const [workingSince, setWorkingSince] = useState(() => now());
  if (mood !== shownMood) {
    setShownMood(mood);
    if (mood === 'working') setWorkingSince(now());
  }
  const greeted = useRef(mood);
  useEffect(() => {
    const from = greeted.current;
    greeted.current = mood;
    const hello = from === mood ? null : greeting(from, mood);
    if (hello) play.current(hello);
  }, [mood]);

  // Idle moments on a random timer, only while the bird fidgets and can be seen.
  useEffect(() => {
    if (!live || reducedMotion || !fidgets(mood) || mode === null) return;
    const pace = mode;
    let timer: ReturnType<typeof setTimeout>;
    const plan = () => {
      timer = setTimeout(
        () => {
          play.current(idleMoment(pace, dice.current()));
          plan();
        },
        nextMomentIn(pace, dice.current()),
      );
    };
    plan();
    return () => clearTimeout(timer);
  }, [live, reducedMotion, mood, mode]);

  // Pecking slows down after a while: one re-render at that point is enough.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (mood !== 'working') return;
    const left = SLOW_AFTER_MS - (clock.current() - workingSince);
    if (left <= 0) return;
    const timer = setTimeout(() => setTick((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [mood, workingSince]);

  // Start and end of work, told in the island (it follows "Show alerts in the notch" in Rust).
  const before = useRef<Signals>(signals);
  const lastWorkingAt = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    const previous = before.current;
    before.current = signals;
    const at = clock.current();
    const notice = on ? noticeOf(previous, signals, rows, lastWorkingAt.current, at) : null;
    if (previous.working > 0 || signals.working > 0) lastWorkingAt.current = at;
    if (!notice) return;
    if (notice.kind === 'started') {
      const name =
        notice.row.agent === 'codex'
          ? 'Codex'
          : !notice.row.agent || notice.row.agent === 'claude'
            ? 'Claude'
            : notice.row.agent;
      void api.activity(t('mascot.notice.started', { name }), notice.row.title).catch(() => {});
    } else {
      void api
        .activity(
          t('mascot.notice.finished', { count: notice.count }),
          t('mascot.notice.finishedDetail'),
        )
        .catch(() => {});
    }
  }, [signals, rows, on, api, t]);

  const still = !live || reducedMotion;
  return {
    on,
    mood,
    moment: still ? null : moment,
    loop: still ? null : loopOf(mood, now() - workingSince),
    sweat: sweating(fiveHour),
    still,
    badge: badgeOf(urgent, signals),
  };
}
