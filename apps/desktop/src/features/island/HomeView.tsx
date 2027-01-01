import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { agentName } from '@/features/mascot/pillWords';
import { formatDue, formatTime, type LocalNow } from '@/features/todos/due';
import { formatDuration, formatElapsed } from '@/features/usage/format';
import type { HomeUsage } from '@/features/usage/homeUsage';
import type { DataApi } from '@/lib/ipc/data';
import type { NowRow } from '@/lib/ipc/now';
import type { Prayer, PrayerAsk } from '@/lib/ipc/prayer';
import { askWords } from '@/features/prayer/ask';
import { useReducedMotion } from '@/lib/motion';
import { DayLine } from './DayLine';
import { isMeetingNow, meetingNow, minutesOf, nextMoment, type Moment } from './moments';
import { HomeDial } from './HomeDial';
import { HomeRows } from './HomeRows';
import type { Filter } from '@/features/findings/groups';
import { isFindings, NEEDS_YOU, poseOf, shownRows, splitLead } from './homeLead';
import type { NotchTab } from './NotchTabs';
import type { Now } from './useNow';

interface HomeViewProps {
  now: Now;
  /** The person's local date and time, which the day line stands on. */
  clock: LocalNow;
  /** What has a time today (`momentsOf`). */
  moments: readonly Moment[];
  /** Until when a countdown runs, in minutes from midnight. */
  runsUntil?: number | null;
  api: Pick<DataApi, 'todosSetDone' | 'todosPostpone' | 'remindersDone'>;
  onOpenTab: (tab: NotchTab) => void;
  onOpenTodo: (id: string) => void;
  /** The todo a reminder is about, if it is about one. */
  todoOfReminder?: (reminderId: string) => string | null;
  /** Shows what is ready to check in a Space. */
  onFindings: (spaceId: string | null, filter: Filter) => void;
  /** Opens Settings → AI access (a request's "Review"). */
  onOpenAgents: () => void;
  onJoin: (eventId: string) => void;
  /** Opens the mirror, beside Join while a meeting is on or about to start (D-170). */
  onCheckCamera: () => void;
  /** The prayer that is asked about, and how many minutes its time has left. */
  prayerAsk?: { ask: PrayerAsk; minutes: number } | null;
  /** What a day of fasting counts down to, already in words (D-205). */
  fast?: string | null;
  /** Marks a prayer as prayed (D-177). */
  onPrayed: (prayer: Prayer) => Promise<unknown>;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** Agent usage; null while the reader is off. */
  usage?: HomeUsage | null;
  /** A notice above the line (a newer version of Pewit, D-141). */
  banner?: ReactNode;
  /** What is running: the music and the timer; nothing when neither is. */
  running?: ReactNode;
  /** The line to add a todo, at the foot of the tab. */
  add?: ReactNode;
  /** The lapwing is on (Settings): it stands at now and acts out what leads. */
  bird?: boolean;
  /** How long a working agent has worked, in ms; null when not known (D-133). */
  elapsedMs?: (row: NowRow) => number | null;
}

const noTodo = () => null;

/** What the headline says: one thing, one line about it, and what can be done. */
interface Headline {
  title: string;
  detail: string;
  /** A second line: the prayers in a meeting. */
  also?: string;
  agent?: string | null;
  /** The todo it is about: the title opens it. */
  todo?: string | null;
  actions: ReactNode;
}

/**
 * Home (D-100, D-148): today as a line of ticks with the lapwing at now, one headline with the thing that needs the
 * person most (or the moment they chose on the line), the few other rows, and how much of the agents' limit is used.
 * Nothing needs them: one calm line that says what comes next.
 */
export function HomeView({
  now,
  clock,
  moments,
  runsUntil,
  api,
  onOpenTab,
  onOpenTodo,
  todoOfReminder = noTodo,
  onFindings,
  onOpenAgents,
  onJoin,
  onCheckCamera,
  prayerAsk = null,
  fast = null,
  onPrayed,
  focusable,
  usage = null,
  banner,
  running,
  add,
  bird = false,
  elapsedMs,
}: HomeViewProps) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [busy, setBusy] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const tab = focusable ? 0 : -1;
  // Nothing moves while the panel is closed or under Reduce Motion.
  const reducedMotion = useReducedMotion();
  const still = reducedMotion || !focusable;
  // Each opening starts at now, and a chosen moment that is gone gives way to it.
  if (chosen !== null && (!focusable || !moments.some((moment) => moment.key === chosen))) {
    setChosen(null);
  }

  const act = (id: string, work: Promise<unknown>) => {
    setBusy(id);
    // A failed action leaves the row where it is; the list is read again either way.
    void work
      .catch(() => {})
      .finally(() => {
        setBusy(null);
        now.reload();
      });
  };

  if (now.loading) {
    return <div aria-busy="true" className="min-h-24 flex-1" />;
  }

  const minute = minutesOf(clock.time) ?? 0;
  const clockText = (minutes: number) =>
    formatTime(
      `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      language,
    );
  /** "2 h 50 min lagi", counted from now. */
  const away = (minutes: number) => {
    const between = minutes - minute;
    const duration = formatDuration(Math.abs(between) * 60_000, language);
    return between === 0
      ? t('home.day.happening')
      : t(between > 0 ? 'home.day.in' : 'home.day.ago', { duration });
  };

  const timeOf = (moment: Moment) => moment.time ?? clockText(moment.at);

  /** One row stands for the findings of a Space; its own title is the finding, or the Space when there are more. */
  const several = (row: NowRow) => (row.count ?? 1) > 1;
  const showFindings = (row: NowRow) =>
    onFindings(row.spaceId, row.kind === 'findings_ready' ? 'fixed' : 'open');
  const prayed = (row: NowRow) => act(row.id, onPrayed(row.id as Prayer));
  const todoOf = (row: NowRow): string | null =>
    row.kind === 'overdue' || row.kind === 'due_today'
      ? row.id
      : row.kind === 'reminder'
        ? todoOfReminder(row.id)
        : null;
  const titleOf = (row: NowRow): string =>
    row.kind === 'prayer_ask'
      ? t('prayer.ask.title', { name: t(`prayer.names.${row.title}`) })
      : row.kind === 'prayer'
        ? t(`prayer.names.${row.title}`)
        : isFindings(row) && several(row)
          ? t(`home.now.${row.kind}.title`, { count: row.count ?? 1 })
          : row.title;
  const detailOf = (row: NowRow): string => {
    switch (row.kind) {
      case 'findings_ready':
      case 'findings_waiting':
        return several(row) ? row.title : t(`home.now.${row.kind}.one`);
      // An agent row carries `claude`, `codex` or the name of the log folder it came from (an APX profile).
      case 'agent_waiting':
        return t('home.now.agentWaiting', { name: agentName(row.agent) });
      case 'agent_done':
        return t('home.now.agentDone', { name: agentName(row.agent) });
      case 'agent_working':
        return t('home.now.agentWorking', { name: agentName(row.agent) });
      case 'approval':
        return t('home.now.askedBy', { name: row.agent ?? '' });
      case 'reminder':
        return row.time ? t('home.now.at', { time: formatTime(row.time, language) }) : '';
      case 'prayer': {
        const moment = moments.find((one) => one.kind === 'prayer' && one.id === row.title);
        return moment ? `${timeOf(moment)}, ${away(moment.at)}` : (row.time ?? '');
      }
      case 'prayer_ask':
        // Known a moment later than the row, at most.
        return prayerAsk?.ask.prayer === row.id
          ? askWords(prayerAsk.ask, prayerAsk.minutes, t).detail
          : '';
      case 'due_today':
        return row.time ? formatTime(row.time, language) : t('home.now.today');
      default:
        return formatDue(row.date, row.time, clock, language)?.text ?? t('home.now.overdue');
    }
  };

  const nameOf = (moment: Moment): string => {
    switch (moment.kind) {
      case 'usage':
        return t('home.day.usage', { name: moment.title });
      case 'prayer':
        return t(`prayer.names.${moment.id}`);
      case 'checkin':
        return t('home.day.checkin', { name: moment.title });
      case 'meeting':
        return moment.title || t('home.day.untitledEvent');
      case 'reminder':
        return moment.title || t('home.day.untitledReminder');
      default:
        return moment.title;
    }
  };

  const open = (target: NotchTab, label: string) => (
    <PillButton tabIndex={tab} onClick={() => onOpenTab(target)}>
      {label}
    </PillButton>
  );

  const ofMoment = (moment: Moment): Headline => {
    const title = nameOf(moment);
    const on = moment.ends !== undefined && moment.at <= minute && minute < moment.ends;
    const when = [timeOf(moment), on ? t('home.day.happening') : away(moment.at)];
    if (moment.kind === 'usage') when.push(t('home.day.used', { percent: moment.percent ?? 0 }));
    const prayers = moment.prayers
      ?.map(({ name, time }) => `${t(`prayer.names.${name}`)} ${time}`)
      .join(', ');
    const actions = {
      todo: () => (
        <PillButton tabIndex={tab} onClick={() => onOpenTodo(moment.id)}>
          {t('home.day.open')}
        </PillButton>
      ),
      usage: () => open('code', t('home.day.view')),
      prayer: () => open('prayer', t('home.day.view')),
      checkin: () => open('checkin', t('home.day.fill')),
      reminder: () => (
        <PillButton
          tabIndex={tab}
          disabled={busy === moment.id}
          aria-label={t('home.now.doneLabel', { title })}
          onClick={() => act(moment.id, api.remindersDone(moment.id))}
        >
          {t('home.day.done')}
        </PillButton>
      ),
      meeting: () =>
        moment.canJoin ? (
          <>
            {isMeetingNow(moment, minute) && (
              <PillButton
                tabIndex={tab}
                aria-label={t('home.day.cameraLabel', { title })}
                onClick={onCheckCamera}
              >
                {t('home.day.camera')}
              </PillButton>
            )}
            <PillButton
              tone="ember"
              tabIndex={tab}
              aria-label={t('home.day.joinLabel', { title })}
              onClick={() => onJoin(moment.id)}
            >
              {t('home.day.join')}
            </PillButton>
          </>
        ) : null,
    }[moment.kind]();
    return {
      title,
      detail: when.join(', '),
      also: prayers && t('home.day.over', { prayers }),
      todo:
        moment.kind === 'todo'
          ? moment.id
          : moment.kind === 'reminder'
            ? todoOfReminder(moment.id)
            : null,
      actions,
    };
  };

  const ofRow = (row: NowRow): Headline => {
    // An agent's own mark names the tool; a request from another agent shows none.
    const agent =
      row.kind.startsWith('agent_') || row.agent === 'claude' || row.agent === 'codex'
        ? row.agent
        : undefined;
    const worked = elapsedMs?.(row) ?? null;
    const detail = [detailOf(row), worked === null ? '' : formatElapsed(worked, language)]
      .filter(Boolean)
      .join(', ');
    const done = (work: () => Promise<unknown>, tone: 'ember' | 'soft' = 'ember') => (
      <PillButton
        tone={tone}
        tabIndex={tab}
        disabled={busy === row.id}
        aria-label={t('home.now.doneLabel', { title: row.title })}
        onClick={() => act(row.id, work())}
      >
        {t('home.now.done')}
      </PillButton>
    );
    let actions: ReactNode;
    if (row.kind === 'approval') {
      actions = (
        <PillButton tone="ember" tabIndex={tab} onClick={onOpenAgents}>
          {t('home.now.review')}
        </PillButton>
      );
    } else if (row.kind === 'reminder') {
      actions = done(() => api.remindersDone(row.id), 'soft');
    } else if (row.kind === 'prayer_ask') {
      actions = (
        <PillButton
          tone="ember"
          tabIndex={tab}
          disabled={busy === row.id}
          aria-label={t('prayer.ask.doneLabel', { name: t(`prayer.names.${row.title}`) })}
          onClick={() => prayed(row)}
        >
          {t('prayer.ask.done')}
        </PillButton>
      );
    } else if (isFindings(row)) {
      actions = (
        <PillButton
          tone="ember"
          tabIndex={tab}
          aria-label={t(`home.now.${row.kind}.label`, { title: titleOf(row) })}
          onClick={() => showFindings(row)}
        >
          {t(`home.now.${row.kind}.do`)}
        </PillButton>
      );
    } else if (row.kind === 'overdue' || row.kind === 'due_today') {
      actions = (
        <>
          <PillButton
            tabIndex={tab}
            disabled={busy === row.id}
            aria-label={t('home.now.tomorrowLabel', { title: row.title })}
            onClick={() => act(row.id, api.todosPostpone(row.id, 'tomorrow'))}
          >
            {t('home.now.tomorrow')}
          </PillButton>
          {done(() => api.todosSetDone(row.id, true))}
        </>
      );
    } else {
      actions = open(row.kind === 'prayer' ? 'prayer' : 'code', t('home.day.view'));
    }
    return {
      title: titleOf(row) || t('home.day.untitledReminder'),
      detail: row.kind === 'overdue' ? `${t('home.now.overdue')}, ${detail}` : detail,
      agent,
      todo: todoOf(row),
      actions,
    };
  };

  const calm = (): Headline => {
    const next = nextMoment(moments, minute);
    return {
      title: t('home.now.empty'),
      detail: next ? t('home.day.next', { title: nameOf(next), time: timeOf(next) }) : '',
      actions: null,
    };
  };

  // What leads: the chosen moment, else what needs the person, else a meeting that is on or about to start.
  const { lead, rest } = splitLead(now.list.rows);
  const picked = moments.find((moment) => moment.key === chosen);
  const meeting = lead && NEEDS_YOU.includes(lead.kind) ? null : meetingNow(moments, minute);
  const headline = picked
    ? ofMoment(picked)
    : meeting
      ? ofMoment(meeting)
      : lead
        ? ofRow(lead)
        : calm();
  // The row that gave way to a meeting keeps its place in the list.
  const shown = shownRows(meeting && lead ? [lead, ...rest] : rest);
  const hiddenOthers = shown.hiddenOthers + now.list.more;
  const knownAgent = headline.agent !== undefined && headline.agent !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h2 className="sr-only">{t('home.now.title')}</h2>
      {banner}
      <DayLine
        moments={moments}
        now={minute}
        nowText={clockText(minute)}
        runsUntil={runsUntil}
        chosen={chosen}
        onChoose={setChosen}
        nameOf={nameOf}
        bird={bird ? poseOf(lead?.kind ?? null) : null}
        still={still}
        focusable={focusable}
      />
      <div className="home-lead my-4 flex min-h-[50px] shrink-0 items-center gap-2">
        <div className="mr-2 min-w-0 flex-1">
          <p className="truncate text-[21px] leading-[27px] font-semibold" title={headline.title}>
            {headline.todo ? (
              <button
                type="button"
                tabIndex={tab}
                data-open-todo={headline.todo}
                onClick={() => onOpenTodo(headline.todo ?? '')}
                className="ring-inset block w-full cursor-default truncate rounded-sm text-left"
              >
                {headline.title}
              </button>
            ) : (
              headline.title
            )}
          </p>
          {headline.detail && (
            <p className="text-ink-2 flex items-center gap-1.5 text-[13px]">
              {knownAgent && (
                <AgentLogo agent={headline.agent ?? null} size={13} className="shrink-0" />
              )}
              <span className="truncate tabular-nums">{headline.detail}</span>
            </p>
          )}
          {headline.also && (
            <p className="text-ink-2 truncate text-[13px] tabular-nums">{headline.also}</p>
          )}
          {fast && <p className="text-ink-2 truncate text-[13px] tabular-nums">{fast}</p>}
        </div>
        {headline.actions}
      </div>
      {(shown.rows.length > 0 || usage) && (
        <div className="home-scroll flex min-h-0 items-center gap-[30px] overflow-y-auto">
          <div className="min-w-0 flex-1 self-start">
            {shown.rows.length > 0 ? (
              <HomeRows
                rows={shown.rows}
                titleOf={titleOf}
                detailOf={detailOf}
                busy={busy}
                still={still}
                focusable={focusable}
                onDone={(row) =>
                  act(
                    row.id,
                    row.kind === 'reminder'
                      ? api.remindersDone(row.id)
                      : api.todosSetDone(row.id, true),
                  )
                }
                onTomorrow={(row) => act(row.id, api.todosPostpone(row.id, 'tomorrow'))}
                onReview={onOpenAgents}
                onFindings={showFindings}
                onPrayed={prayed}
                todoOf={todoOf}
                onOpenTodo={onOpenTodo}
              />
            ) : (
              <p className="text-ink-2 py-2 text-[13px]">{t('home.now.nothingElse')}</p>
            )}
            {(shown.hiddenAgents > 0 || hiddenOthers > 0) && (
              <p className="text-ink-2 flex items-center gap-3 pl-[30px] text-[12px]">
                {shown.hiddenAgents > 0 && (
                  <span>{t('home.now.moreAgents', { count: shown.hiddenAgents })}</span>
                )}
                {hiddenOthers > 0 && (
                  <button
                    type="button"
                    tabIndex={tab}
                    onClick={() => onOpenTab('todos')}
                    className="hover:text-ink cursor-default"
                  >
                    {t('home.now.more', { count: hiddenOthers })}
                  </button>
                )}
              </p>
            )}
          </div>
          {usage && (
            <HomeDial usage={usage} focusable={focusable} onOpen={() => onOpenTab('code')} />
          )}
        </div>
      )}
      {now.failed && (
        <p role="status" className="text-ink-2 mt-1 text-[12px]">
          {t('home.now.failed')}
        </p>
      )}
      {running}
      {add && <div className="mt-4 shrink-0">{add}</div>}
    </div>
  );
}
