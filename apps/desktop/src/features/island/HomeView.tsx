import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { formatTime } from '@/features/todos/due';
import type { DataApi } from '@/lib/ipc/data';
import type { NowKind, NowRow } from '@/lib/ipc/now';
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
  /** "Next up" (the calendar), under the list; nothing while it is off. */
  nextUp?: ReactNode;
  /** Small cards under the list (`HomeCards`); kept at the foot of the tab. */
  cards?: ReactNode;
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
  nextUp,
  cards,
}: HomeViewProps) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const tab = focusable ? 0 : -1;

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
      const name =
        row.agent === 'codex'
          ? 'Codex'
          : !row.agent || row.agent === 'claude'
            ? 'Claude'
            : row.agent;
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 text-white">
      <h2 className="text-[12px] font-medium text-white/60">{t('home.now.title')}</h2>
      {now.list.rows.length === 0 ? (
        <p className="text-[13px] text-white/70">{t('home.now.empty')}</p>
      ) : (
        <ul aria-label={t('home.now.title')} className="flex flex-col gap-1">
          {now.list.rows.map((row) => (
            <li
              key={`${row.kind}-${row.id}`}
              className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2"
            >
              <span
                aria-hidden="true"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  row.kind === 'overdue' || row.kind === 'approval' || row.kind === 'agent_waiting'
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
          ))}
        </ul>
      )}
      {now.list.more > 0 && (
        <button
          type="button"
          tabIndex={tab}
          onClick={onOpenTodos}
          className="cursor-default self-start text-[12px] text-white/60 hover:text-white/90"
        >
          {t('home.now.more', { count: now.list.more })}
        </button>
      )}
      {now.failed && (
        <p role="status" className="text-[11px] text-white/50">
          {t('home.now.failed')}
        </p>
      )}
      {nextUp}
      {cards && <div className="mt-auto pt-1">{cards}</div>}
    </div>
  );
}
