import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { PillButton } from '@/components/ui/PillButton';
import { TickArc } from '@/components/ui/ticks/TickArc';
import { MARKER_SIZE } from '@/components/ui/ticks/arc';
import { Lapwing } from '@/features/mascot/Lapwing';
import type { PrayerDay, PrayerPlace, PrayerPrefs, PrayerState } from '@/lib/ipc/prayer';
import { fastGoal } from './near';
import { RamadanAsk } from './RamadanAsk';
import {
  arcRange,
  hm,
  isElsewhere,
  leftText,
  minutesUntil,
  minuteThere,
  nameToday,
  PRAYERS,
} from './times';
import type { PrayerView } from './usePrayer';

interface PrayerTabProps {
  prayer: PrayerView;
  /** Keeps the button out of the tab order while the panel is closed. */
  focusable: boolean;
  /** The lapwing stands at now (unless it is Off in Settings). */
  bird?: boolean;
  /** Opens the reminders in Settings. */
  onRemind: () => void;
}

/**
 * The notch's Prayer times tab (Phase 20D, D-169): the day from Subuh to Isya as an arc of ticks, how long until the next
 * prayer, and where the times are from. The arc is a picture; a screen reader gets the next prayer first and then a list.
 */
export function PrayerTab({ prayer, focusable, bird = false, onRemind }: PrayerTabProps) {
  const { state, now } = prayer;
  if (!state?.place) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-3 pb-1">
      <RamadanAsk state={state} focusable={focusable} onAnswer={prayer.setRamadan} />
      {state.today ? (
        <>
          <Day state={state} place={state.place} day={state.today} now={now} bird={bird} />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Prayed state={state} focusable={focusable} onMark={prayer.mark} />
            <Reminds prefs={state.prefs} focusable={focusable} onRemind={onRemind} />
          </div>
        </>
      ) : (
        <Nothing prayer={prayer} place={state.place} state={state} focusable={focusable} />
      )}
    </div>
  );
}

function Day({
  state,
  place,
  day,
  now,
  bird,
}: {
  state: PrayerState;
  place: PrayerPlace;
  day: PrayerDay;
  now: number;
  bird: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { times } = day;
  const { next } = state;
  const minute = minuteThere(now, place.zone);
  const zone = isElsewhere(now, place.zone) ? ` ${place.zone}` : '';
  const nextAt = next ? hm(minuteThere(next.at, place.zone)) : '';
  // After Isya the next one is not on this arc any more.
  const tomorrow = next !== null && minute >= times.isya;
  const left = next ? leftText(minutesUntil(next.at, now)) : null;
  const nextName = next ? t(`prayer.names.${next.name}`) : '';
  const when = tomorrow ? t('prayer.tomorrow', { time: nextAt + zone }) : nextAt + zone;
  // In Ramadan the middle counts down to imsak or Maghrib, and the next prayer has a line of its own.
  const goal = fastGoal(state, now);
  const goalName = goal ? t(`prayer.names.${goal.name}`) : '';
  const goalLeft = goal && leftText(goal.minutes);
  const goalWhen = goal?.tomorrow ? t('prayer.tomorrow', { time: goal.time }) : (goal?.time ?? '');
  const nextSaid =
    next && left
      ? t('prayer.nextSaid', { name: nextName, time: when, left: t(left.key, left.values) })
      : t('prayer.noNext');
  const others = [
    { key: 'imsak', at: times.imsak },
    { key: 'terbit', at: times.terbit },
  ];
  const estimate = day.estimate || next?.estimate === true || state.fast?.estimate === true;

  return (
    <>
      <div className="sr-only">
        {goalLeft && (
          <p>
            {t('prayer.fastSaid', {
              name: goalName,
              time: goalWhen,
              left: t(goalLeft.key, goalLeft.values),
            })}
          </p>
        )}
        <p>{nextSaid}</p>
        <ul aria-label={t('prayer.listLabel', { place: place.name })}>
          {PRAYERS.map((key) => (
            <li key={key}>{`${t(`prayer.names.${nameToday(key, state)}`)} ${hm(times[key])}`}</li>
          ))}
        </ul>
      </div>
      <TickArc
        range={arcRange(times)}
        now={minute}
        marks={[
          ...PRAYERS.map((key) => ({
            key,
            at: times[key],
            name: t(`prayer.names.${nameToday(key, state)}`),
            time: hm(times[key]),
            next: !tomorrow && next?.name === nameToday(key, state),
          })),
          { key: 'terbit', at: times.terbit },
        ]}
        marker={
          bird ? (
            <Lapwing mood="idle" moment={null} loop={null} sweat={false} still size={MARKER_SIZE} />
          ) : (
            <span className="bg-ink h-2.5 w-2.5 rounded-full" />
          )
        }
      >
        {goalLeft ? (
          <>
            <span className="text-[14px] font-medium">{goalName}</span>
            <span className="figures text-[24px] leading-8 font-semibold whitespace-nowrap">
              {t(goalLeft.key, goalLeft.values)}
            </span>
            <span className="text-ink-2 text-[13px] tabular-nums">{goalWhen}</span>
          </>
        ) : next && left ? (
          <>
            <span className="text-[14px] font-medium">{nextName}</span>
            <span className="figures text-[24px] leading-8 font-semibold whitespace-nowrap">
              {t(left.key, left.values)}
            </span>
            <span className="text-ink-2 text-[13px] tabular-nums">{when}</span>
          </>
        ) : (
          <span className="text-ink-2 text-[13px]">{t('prayer.noNext')}</span>
        )}
      </TickArc>
      {goal && next && next.at !== goal.at && (
        <p aria-hidden="true" className="text-[13px] tabular-nums">
          {nextSaid}
        </p>
      )}
      <p className="flex flex-wrap justify-center gap-x-4 text-[13px]">
        <span className="font-medium">
          {place.name}
          {zone && <span className="text-ink-2 font-normal">{zone}</span>}
        </span>
        {others.map(({ key, at }) => (
          <span key={key} className="text-ink-2 tabular-nums">
            {t(`prayer.names.${key}`)} {hm(at)}
          </span>
        ))}
      </p>
      <p className="text-ink-2 text-center text-[12px]">
        {t(estimate ? 'prayer.estimate' : 'prayer.source')}
        {state.pending && ` ${t('prayer.pending', { place: state.pending.name })}`}
        {state.pausedUntil &&
          ` ${t('prayer.ask.paused', {
            date: new Intl.DateTimeFormat(i18n.language, {
              day: 'numeric',
              month: 'long',
              timeZone: 'UTC',
            }).format(new Date(`${state.pausedUntil}T12:00:00Z`)),
          })}`}
      </p>
    </>
  );
}

/** Marks the prayer that is on now, so it is not asked about; again to take it back. Only for one that is asked about. */
function Prayed({
  state: { ask, prayed },
  focusable,
  onMark,
}: {
  state: PrayerState;
  focusable: boolean;
  onMark: PrayerView['mark'];
}) {
  const { t } = useTranslation();
  if (!ask) return null;
  const name = t(`prayer.names.${ask.name}`);
  return (
    <PillButton
      size="sm"
      tabIndex={focusable ? 0 : -1}
      aria-label={prayed ? t('prayer.ask.unmark', { name }) : undefined}
      className="inline-flex items-center gap-1.5"
      onClick={() => void onMark(ask.prayer, !prayed)}
    >
      {prayed && <Icon name="check" size="sm" />}
      {t(prayed ? 'prayer.ask.marked' : 'prayer.ask.mark', { name })}
    </PillButton>
  );
}

/** Which prayers remind; choosing them is in Settings. */
function Reminds({
  prefs,
  focusable,
  onRemind,
}: {
  prefs: PrayerPrefs;
  focusable: boolean;
  onRemind: () => void;
}) {
  const { t } = useTranslation();
  const names = prefs.remind.map((key) => t(`prayer.names.${key}`)).join(', ');
  return (
    <PillButton size="sm" tabIndex={focusable ? 0 : -1} onClick={onRemind}>
      {names ? t('prayer.reminds', { names }) : t('prayer.remind')}
    </PillButton>
  );
}

function Nothing({
  prayer,
  place,
  state,
  focusable,
}: {
  prayer: PrayerView;
  place: PrayerPlace;
  state: PrayerState;
  focusable: boolean;
}) {
  const { t } = useTranslation();
  const why = state.downloading
    ? t('prayer.downloading', { place: place.name })
    : t(state.problem ? `prayer.problem.${state.problem}` : 'prayer.notYet');
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10">
      <p role="status" className="max-w-[380px] text-center text-[14px]">
        {why}
      </p>
      {!state.downloading && (
        <PillButton tabIndex={focusable ? 0 : -1} onClick={() => void prayer.retry()}>
          {t('prayer.retry')}
        </PillButton>
      )}
    </div>
  );
}
