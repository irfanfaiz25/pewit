import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import { agentName } from '@/features/mascot/ambience';
import { formatTime } from '@/features/todos/due';
import { formatElapsed } from '@/features/usage/format';
import { useReducedMotion } from '@/lib/motion';
import type { DataApi } from '@/lib/ipc/data';
import type { NowKind, NowRow } from '@/lib/ipc/now';
import { HomeHero } from './HomeHero';
import { isAgentState, shownRows, splitLead } from './homeLead';
import type { Now } from './useNow';

const ICONS: Record<NowKind, IconName> = {
  approval: 'link',
  agent_waiting: 'bot',
  agent_done: 'bot',
  agent_working: 'bot',
  reminder: 'bell',
  overdue: 'listChecks',
  due_today: 'listChecks',
};

interface HomeViewProps {
  now: Now;
  api: Pick<DataApi, 'todosSetDone' | 'todosPostpone' | 'remindersDone'>;
  /** Opens the Todos tab (a todo row's "Open"). */
  onOpenTodos: () => void;
  /** Opens Settings → AI access (a request's "Review"). */
  onOpenAgents: () => void;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** A notice above the list (a newer version of Pewit, D-141). */
  banner?: ReactNode;
  /** "Next up" (the calendar), under the list; nothing while it is off. */
  nextUp?: ReactNode;
  /** Small cards under the list (`HomeCards`); kept at the foot of the tab. */
  cards?: ReactNode;
  /** The lapwing is on (Settings): it acts out the lead agent in the banner. */
  bird?: boolean;
  /** How long a working agent has worked, in ms; null when not known (D-133). */
  elapsedMs?: (row: NowRow) => number | null;
}

const quiet =
  'h-6 shrink-0 cursor-default rounded-full bg-white/10 px-2.5 text-[11px] font-medium text-white/85 hover:bg-white/15 disabled:opacity-50';
const loud =
  'bg-clay hover:bg-clay-hover h-6 shrink-0 cursor-default rounded-full px-2.5 text-[11px] font-semibold text-white disabled:opacity-50';

/**
 * Home (D-100): the few things that need the person right now, each with one clear action, and
 * "N more" when there are more. Nothing needs them: one calm line, no counters, no nagging.
 */
export function HomeView({
  now,
  api,
  onOpenTodos,
  onOpenAgents,
  focusable,
  banner,
  nextUp,
  cards,
  bird = false,
  elapsedMs,
}: HomeViewProps) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const tab = focusable ? 0 : -1;
  // Nothing moves while the panel is closed or under Reduce Motion (the banner, its line, the dots).
  const reducedMotion = useReducedMotion();
  const still = reducedMotion || !focusable;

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

  const detail = (row: NowRow): string => {
    if (row.kind.startsWith('agent_')) {
      // An agent row carries `claude`, `codex` or the name of the log folder it came from (an APX profile).
      const name = agentName(row.agent);
      if (row.kind === 'agent_waiting') return t('home.now.agentWaiting', { name });
      if (row.kind === 'agent_done') return t('home.now.agentDone', { name });
      return t('home.now.agentWorking', { name });
    }
    if (row.kind === 'approval') return t('home.now.askedBy', { name: row.agent ?? '' });
    if (row.kind === 'reminder') {
      return row.time ? t('home.now.at', { time: formatTime(row.time, i18n.language) }) : '';
    }
    if (row.kind === 'due_today') {
      return row.time
        ? t('home.now.at', { time: formatTime(row.time, i18n.language) })
        : t('home.now.today');
    }
    return t('home.now.overdue');
  };

  if (now.loading) {
    return <div aria-busy="true" className="min-h-24 flex-1" />;
  }

  const clockOf = (row: NowRow): string | null => {
    const ms = elapsedMs?.(row) ?? null;
    return ms === null ? null : formatElapsed(ms);
  };

  // The lead agent gets the banner; the other rows keep their place in the list (D-129).
  const { lead, rest } = splitLead(now.list.rows);
  const shown = shownRows(rest);
  const hiddenOthers = shown.hiddenOthers + now.list.more;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 text-white">
      {banner}
      <h2 className="text-[12px] font-medium text-white/60">{t('home.now.title')}</h2>
      {/* Only this part scrolls, if it ever outgrows the panel: the cards below always stay in view. */}
      <div className="home-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        {lead && (
          <HomeHero
            row={lead}
            detail={detail(lead)}
            bird={bird}
            still={still}
            elapsed={clockOf(lead)}
            action={
              lead.kind === 'approval' ? (
                <button
                  type="button"
                  tabIndex={tab}
                  className={`${loud} relative`}
                  onClick={onOpenAgents}
                >
                  {t('home.now.review')}
                </button>
              ) : undefined
            }
          />
        )}
        {now.list.rows.length === 0 ? (
          <p className="text-[13px] text-white/70">{t('home.now.empty')}</p>
        ) : shown.rows.length > 0 ? (
          <ul aria-label={t('home.now.title')} className="flex flex-col gap-1">
            {shown.rows.map((row) =>
              isAgentState(row) ? (
                <li
                  key={`${row.kind}-${row.id}`}
                  className="relative flex items-center gap-2.5 overflow-hidden rounded-xl bg-white/[0.05] px-3 py-1.5 text-[12px]"
                >
                  <span
                    aria-hidden="true"
                    className="home-dot"
                    data-kind={row.kind}
                    data-still={still ? 'true' : undefined}
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold text-white/95">
                    {row.title}
                  </span>
                  <span className="flex max-w-[55%] shrink-0 items-center gap-1.5 text-white/60">
                    <AgentLogo agent={row.agent} size={12} className="shrink-0 text-white/75" />
                    <span className="truncate">{detail(row)}</span>
                  </span>
                  {row.kind === 'agent_working' && !still && (
                    <i aria-hidden="true" className="home-line home-line-thin" data-tone="work" />
                  )}
                </li>
              ) : (
                <li
                  key={`${row.kind}-${row.id}`}
                  className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      row.kind === 'overdue' ||
                      row.kind === 'approval' ||
                      row.kind === 'agent_waiting'
                        ? 'bg-clay text-white'
                        : 'bg-white/10 text-white'
                    }`}
                  >
                    <Icon name={ICONS[row.kind]} size="sm" className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col text-[12px]">
                    <span className="truncate font-semibold text-white/95">{row.title}</span>
                    <span className="truncate text-white/60">{detail(row)}</span>
                  </span>
                  {row.kind === 'approval' && (
                    <button type="button" tabIndex={tab} className={loud} onClick={onOpenAgents}>
                      {t('home.now.review')}
                    </button>
                  )}
                  {row.kind === 'reminder' && (
                    <button
                      type="button"
                      tabIndex={tab}
                      disabled={busy === row.id}
                      aria-label={t('home.now.doneLabel', { title: row.title })}
                      className={loud}
                      onClick={() => act(row.id, api.remindersDone(row.id))}
                    >
                      {t('home.now.done')}
                    </button>
                  )}
                  {(row.kind === 'overdue' || row.kind === 'due_today') && (
                    <>
                      <button
                        type="button"
                        tabIndex={tab}
                        disabled={busy === row.id}
                        aria-label={t('home.now.tomorrowLabel', { title: row.title })}
                        className={quiet}
                        onClick={() => act(row.id, api.todosPostpone(row.id, 'tomorrow'))}
                      >
                        {t('home.now.tomorrow')}
                      </button>
                      <button
                        type="button"
                        tabIndex={tab}
                        disabled={busy === row.id}
                        aria-label={t('home.now.doneLabel', { title: row.title })}
                        className={loud}
                        onClick={() => act(row.id, api.todosSetDone(row.id, true))}
                      >
                        {t('home.now.done')}
                      </button>
                    </>
                  )}
                </li>
              ),
            )}
          </ul>
        ) : null}
        {(shown.hiddenAgents > 0 || hiddenOthers > 0) && (
          <p className="flex items-center gap-3 text-[12px] text-white/60">
            {shown.hiddenAgents > 0 && (
              <span>{t('home.now.moreAgents', { count: shown.hiddenAgents })}</span>
            )}
            {hiddenOthers > 0 && (
              <button
                type="button"
                tabIndex={tab}
                onClick={onOpenTodos}
                className="cursor-default hover:text-white/90"
              >
                {t('home.now.more', { count: hiddenOthers })}
              </button>
            )}
          </p>
        )}
        {now.failed && (
          <p role="status" className="text-[11px] text-white/50">
            {t('home.now.failed')}
          </p>
        )}
        {nextUp}
      </div>
      {cards && <div className="mt-auto pt-1">{cards}</div>}
    </div>
  );
}
