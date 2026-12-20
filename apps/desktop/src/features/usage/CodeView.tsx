import { useTranslation } from 'react-i18next';
import type { LimitWindow, UsageSessionView, UsageWindow } from '@/lib/ipc/usage';
import { formatDuration, formatTokens, percentShare, timeAgo, windowShare } from './format';
import type { Usage } from './useUsage';

export type CodeViewKind = 'sessions' | 'today' | 'projects';
const VIEWS: readonly CodeViewKind[] = ['sessions', 'today', 'projects'];

interface CodeViewProps {
  usage: Usage;
  view: CodeViewKind;
  onView: (view: CodeViewKind) => void;
  /** Opens Settings → Agent usage (the budget, the switch). */
  onOpenSettings: () => void;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** The moment "ago" is measured from (a prop so a test can fix it). */
  now?: number;
}

const loud =
  'bg-clay hover:bg-clay-hover h-7 shrink-0 cursor-default rounded-full px-3 text-[12px] font-semibold text-white disabled:opacity-50';
const quiet = 'cursor-default text-[12px] text-white/60 hover:text-white/90';

function Ring({
  label,
  window: share,
  limit,
  now,
  focusable,
  onSetBudget,
}: {
  label: string;
  window: UsageWindow;
  /** What Claude Code itself says about the plan's limit for this window (D-120); it wins over the budget. */
  limit?: LimitWindow | null;
  now: number;
  focusable: boolean;
  onSetBudget: () => void;
}) {
  const { t } = useTranslation();
  const exact = limit !== undefined && limit !== null;
  const { fraction, level, percent } = exact
    ? percentShare(limit.usedPercent)
    : windowShare(share.used, share.budget);
  const resetsIn = exact ? formatDuration(Math.max(0, limit.resetsAt - now)) : '';
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const stroke = level === 'warn' || level === 'over' ? 'stroke-clay' : 'stroke-white/85';
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <svg
        viewBox="0 0 56 56"
        className="h-14 w-14 shrink-0 -rotate-90"
        role="img"
        aria-label={
          exact
            ? t('code.ring.exactLabel', { window: label, percent, time: resetsIn })
            : level === 'none'
              ? t('code.ring.noBudgetLabel', { window: label, used: formatTokens(share.used) })
              : t('code.ring.label', { window: label, percent })
        }
      >
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          strokeWidth="5"
          className="stroke-white/10"
        />
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          className={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
        />
      </svg>
      <div className="flex min-w-0 flex-col text-[12px]">
        <span className="text-white/60">{label}</span>
        <span className="truncate text-[15px] font-semibold text-white/95">
          {level === 'none' ? formatTokens(share.used) : `${percent}%`}
        </span>
        {exact ? (
          <span className={level === 'ok' ? 'truncate text-white/60' : 'text-clay truncate'}>
            {level === 'ok'
              ? t('code.ring.resetsIn', { time: resetsIn })
              : t('code.ring.nearlyReset', {
                  state: level === 'over' ? t('code.ring.over') : t('code.ring.headsUp'),
                  time: resetsIn,
                })}
          </span>
        ) : level === 'none' ? (
          <button
            type="button"
            tabIndex={focusable ? 0 : -1}
            onClick={onSetBudget}
            className={`${quiet} self-start`}
          >
            {t('code.ring.setBudget')}
          </button>
        ) : (
          <span className={level === 'ok' ? 'truncate text-white/60' : 'text-clay truncate'}>
            {level === 'ok'
              ? t('code.ring.of', {
                  used: formatTokens(share.used),
                  budget: formatTokens(share.budget),
                })
              : level === 'warn'
                ? t('code.ring.headsUp')
                : t('code.ring.over')}
          </span>
        )}
      </div>
    </div>
  );
}

function SessionRow({ session, now }: { session: UsageSessionView; now: number }) {
  const { t, i18n } = useTranslation();
  const name = session.provider === 'codex' ? 'Codex' : 'Claude';
  const dot =
    session.state === 'working'
      ? 'bg-white'
      : session.state === 'waiting'
        ? 'bg-clay'
        : session.state === 'done'
          ? 'bg-white/60'
          : 'bg-white/20';
  return (
    <li className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span className="flex min-w-0 flex-1 flex-col text-[12px]">
        <span className="truncate font-semibold text-white/95">{session.folder || name}</span>
        <span className="truncate text-white/60">
          {t(`code.state.${session.state}`, { name })}
          {session.model ? ` · ${session.model}` : ''}
        </span>
      </span>
      <span className="shrink-0 text-[11px] text-white/50">
        {timeAgo(session.lastAt, now, i18n.language)}
      </span>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl bg-white/[0.06] px-3 py-2">
      <span className="truncate text-[11px] text-white/50">{label}</span>
      <span className="truncate text-[14px] font-semibold text-white/95">{value}</span>
    </div>
  );
}

/**
 * The Code tab (Phase 17D, D-103, D-117): how much of the person's own budget the agents used in the last 5 hours and
 * 7 days, the newest sessions, and the day's or week's totals. Read-only: it never sends anything to an agent.
 * While the reader is off it says what it would read and offers the switch.
 */
export function CodeView({ usage, view, onView, onOpenSettings, focusable, now }: CodeViewProps) {
  const { t, i18n } = useTranslation();
  const tab = focusable ? 0 : -1;
  const at = now ?? usage.now;
  const { enabled, status, summary, sessions } = usage;

  if (enabled === null) return <div aria-busy="true" className="min-h-24 flex-1" />;

  if (!enabled) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 text-white">
        <h2 className="text-[12px] font-medium text-white/60">{t('code.title')}</h2>
        <p className="text-[13px] text-white/85">{t('code.off.what')}</p>
        <p className="text-[12px] text-white/60">{t('code.off.privacy')}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            tabIndex={tab}
            disabled={usage.busy}
            className={loud}
            onClick={() => void usage.setEnabled(true)}
          >
            {t('code.off.turnOn')}
          </button>
          <button type="button" tabIndex={tab} className={quiet} onClick={onOpenSettings}>
            {t('code.settings')}
          </button>
        </div>
        {usage.failed && (
          <p role="status" className="text-[11px] text-white/50">
            {t('code.failed')}
          </p>
        )}
      </div>
    );
  }

  const empty = status !== null && status.sessions === 0 && !status.reading;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-white">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[12px] font-medium text-white/60">{t('code.title')}</h2>
        <button type="button" tabIndex={tab} className={quiet} onClick={onOpenSettings}>
          {t('code.settings')}
        </button>
      </div>

      {status?.denied && (
        <p role="alert" className="text-clay text-[12px]">
          {t('code.denied')}
        </p>
      )}
      {status?.reading && (
        <p role="status" className="text-[12px] text-white/60">
          {t('code.reading')}
        </p>
      )}

      {summary && (
        <div className="flex gap-4">
          <Ring
            label={t('code.ring.fiveHour')}
            window={summary.fiveHour}
            limit={summary.limits?.fiveHour}
            now={at}
            focusable={focusable}
            onSetBudget={onOpenSettings}
          />
          <Ring
            label={t('code.ring.sevenDay')}
            window={summary.sevenDay}
            limit={summary.limits?.sevenDay}
            now={at}
            focusable={focusable}
            onSetBudget={onOpenSettings}
          />
        </div>
      )}

      <div
        role="group"
        aria-label={t('code.views.label')}
        className="flex gap-1 rounded-full bg-white/[0.06] p-0.5"
      >
        {VIEWS.map((option) => (
          <button
            key={option}
            type="button"
            tabIndex={tab}
            aria-pressed={option === view}
            onClick={() => onView(option)}
            className={`h-6 flex-1 cursor-default rounded-full text-[11px] font-medium ${
              option === view ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white/90'
            }`}
          >
            {t(`code.views.${option}`)}
          </button>
        ))}
      </div>

      {empty && <p className="text-[13px] text-white/70">{t('code.empty')}</p>}

      {view === 'sessions' && sessions.length > 0 && (
        <ul
          aria-label={t('code.views.sessions')}
          className="flex min-h-0 flex-col gap-1 overflow-y-auto"
        >
          {sessions.map((session) => (
            <SessionRow
              key={`${session.provider}-${session.sessionId}`}
              session={session}
              now={at}
            />
          ))}
        </ul>
      )}

      {view === 'today' && summary && summary.total.messages > 0 && (
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          <div className="grid grid-cols-3 gap-1.5">
            <Stat label={t('code.stats.messages')} value={String(summary.total.messages)} />
            <Stat label={t('code.stats.tokens')} value={formatTokens(summary.budgetTokens)} />
            <Stat
              label={t('code.stats.cache')}
              value={
                summary.cacheHitRatio === null ? '–' : `${Math.round(summary.cacheHitRatio * 100)}%`
              }
            />
            <Stat label={t('code.stats.toolSteps')} value={String(summary.total.toolSteps)} />
            <Stat
              label={t('code.stats.thinking')}
              value={summary.total.thinkingMs > 0 ? formatDuration(summary.total.thinkingMs) : '–'}
            />
            <Stat
              label={t('code.stats.subAgents')}
              value={String(summary.total.subAgentMessages)}
            />
          </div>
          {summary.byModel.length > 0 && (
            <ul aria-label={t('code.stats.models')} className="flex flex-col gap-1">
              {summary.byModel.slice(0, 3).map((group) => (
                <li
                  key={`${group.provider ?? ''}-${group.name}`}
                  className="flex items-center justify-between rounded-xl bg-white/[0.06] px-3 py-1.5 text-[12px]"
                >
                  <span className="truncate text-white/90">{group.name}</span>
                  <span className="shrink-0 text-white/60">{formatTokens(group.budgetTokens)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {view === 'today' && summary && summary.total.messages === 0 && !empty && (
        <p className="text-[13px] text-white/70">{t('code.noneToday')}</p>
      )}

      {view === 'projects' && summary && summary.byFolder.length > 0 && (
        <ul
          aria-label={t('code.views.projects')}
          className="flex min-h-0 flex-col gap-1 overflow-y-auto"
        >
          {summary.byFolder.slice(0, 8).map((group) => {
            const top = summary.byFolder[0]?.budgetTokens || 1;
            return (
              <li key={group.name} className="rounded-xl bg-white/[0.06] px-3 py-2 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-white/95">{group.name}</span>
                  <span className="shrink-0 text-white/60">{formatTokens(group.budgetTokens)}</span>
                </div>
                <div aria-hidden="true" className="mt-1 h-1 rounded-full bg-white/10">
                  <div
                    className="h-1 rounded-full bg-white/70"
                    style={{ width: `${Math.max(2, (group.budgetTokens / top) * 100)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {view === 'projects' && <p className="text-[11px] text-white/40">{t('code.projectsNote')}</p>}

      {usage.failed && (
        <p role="status" className="text-[11px] text-white/50">
          {t('code.failed')}
        </p>
      )}
      {status?.lastReadAt && (
        <p className="text-[11px] text-white/40">
          {t('code.readAt', { time: timeAgo(status.lastReadAt, at, i18n.language) })}
        </p>
      )}
    </div>
  );
}
