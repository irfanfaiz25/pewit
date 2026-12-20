import { useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type {
  ClaudeLimits,
  LimitWindow,
  UsageGroup,
  UsageSessionView,
  UsageSummary,
  UsageWindow,
} from '@/lib/ipc/usage';
import {
  formatDuration,
  formatTokens,
  gaugeTone,
  percentShare,
  type GaugeTone,
  timeAgo,
  windowShare,
  type WindowLevel,
} from './format';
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

const ARC: Record<GaugeTone, string> = {
  none: 'stroke-white/80',
  ok: 'stroke-gauge-ok',
  watch: 'stroke-gauge-watch',
  high: 'stroke-gauge-high',
  max: 'stroke-gauge-max',
};
const TEXT: Record<GaugeTone, string> = {
  none: 'text-white/95',
  ok: 'text-gauge-ok',
  watch: 'text-gauge-watch',
  high: 'text-gauge-high',
  max: 'text-gauge-max',
};
const DOT: Record<GaugeTone, string> = {
  none: 'bg-white/60',
  ok: 'bg-gauge-ok',
  watch: 'bg-gauge-watch',
  high: 'bg-gauge-high',
  max: 'bg-gauge-max',
};

/** What a window says: its share, how to read it and what to print under it. */
interface WindowInfo {
  label: string;
  used: number;
  exact: boolean;
  fraction: number;
  level: WindowLevel;
  percent: number;
  tone: GaugeTone;
  /** Time to the plan's reset, for an exact window. */
  resetsIn: string;
  budget: number;
}

function windowInfo(
  label: string,
  share: UsageWindow,
  limit: LimitWindow | null | undefined,
  now: number,
): WindowInfo {
  const exact = limit !== undefined && limit !== null;
  const { fraction, level, percent } = exact
    ? percentShare(limit.usedPercent)
    : windowShare(share.used, share.budget);
  return {
    label,
    used: share.used,
    exact,
    fraction,
    level,
    percent,
    tone: gaugeTone(percent, level),
    resetsIn: exact ? formatDuration(Math.max(0, limit.resetsAt - now)) : '',
    budget: share.budget,
  };
}

/** The name of a window: its own length when the agent says it (Codex), else the slot's (5 hours, 7 days). */
function windowLabel(
  t: TFunction,
  slot: 'fiveHour' | 'sevenDay',
  minutes: number | null | undefined,
): string {
  if (!minutes) return t(`code.ring.${slot}`);
  if (minutes === 300) return t('code.ring.fiveHour');
  if (minutes === 10080) return t('code.ring.sevenDay');
  if (minutes % 1440 === 0) return t('code.ring.days', { count: minutes / 1440 });
  return t('code.ring.hours', { count: Math.max(1, Math.round(minutes / 60)) });
}

/**
 * The windows the card shows for the chosen account. A chosen account (`only`) never borrows the budget for a window it
 * did not report, because the budget counts every source together (D-123); All keeps the budget as the fallback.
 */
function ringWindows(
  summary: UsageSummary,
  account: LimitsOfOrigin,
  at: number,
  t: TFunction,
): [WindowInfo] | [WindowInfo, WindowInfo] {
  const five = account.limits?.fiveHour;
  const seven = account.limits?.sevenDay;
  const first = windowInfo(
    windowLabel(t, 'fiveHour', five?.windowMinutes),
    summary.fiveHour,
    five,
    at,
  );
  const second = windowInfo(
    windowLabel(t, 'sevenDay', seven?.windowMinutes),
    summary.sevenDay,
    seven,
    at,
  );
  if (!account.only || (five && seven)) return [first, second];
  return five ? [first] : [second];
}

/** One ring of the pair, drawn on its own circle so each keeps its own picture name for screen readers. */
function RingArc({
  info,
  radius,
  stroke,
  width,
}: {
  info: WindowInfo;
  radius: number;
  stroke: number;
  width: number;
}) {
  const { t } = useTranslation();
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      viewBox="0 0 92 92"
      className="absolute inset-0 h-full w-full -rotate-90"
      role="img"
      aria-label={
        info.exact
          ? t('code.ring.exactLabel', {
              window: info.label,
              percent: info.percent,
              time: info.resetsIn,
            })
          : info.level === 'none'
            ? t('code.ring.noBudgetLabel', { window: info.label, used: formatTokens(info.used) })
            : t('code.ring.label', { window: info.label, percent: info.percent })
      }
    >
      <circle
        cx="46"
        cy="46"
        r={radius}
        fill="none"
        strokeWidth={stroke}
        className="stroke-white/[0.08]"
      />
      <circle
        cx="46"
        cy="46"
        r={radius}
        fill="none"
        strokeWidth={width}
        strokeLinecap="round"
        className={ARC[info.tone]}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - info.fraction)}
      />
    </svg>
  );
}

function WindowText({
  info,
  focusable,
  onSetBudget,
  compact,
}: {
  info: WindowInfo;
  focusable: boolean;
  onSetBudget: () => void;
  /** The label and the number share one line, so two windows stacked keep the card low (the list needs the room). */
  compact: boolean;
}) {
  const { t } = useTranslation();
  const calm = info.level === 'ok';
  const label = (
    <span className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.18em] text-white/55 uppercase">
      <i aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT[info.tone]}`} />
      {info.label}
    </span>
  );
  const value = (
    <span
      className={`truncate font-mono ${compact ? 'text-[15px]' : 'text-[18px]'} leading-tight font-semibold tabular-nums ${TEXT[info.tone]}`}
    >
      {info.level === 'none' ? formatTokens(info.used) : `${info.percent}%`}
    </span>
  );
  return (
    <div className="flex min-w-0 flex-col">
      {compact ? (
        <span className="flex min-w-0 items-baseline justify-between gap-2">
          {label}
          {value}
        </span>
      ) : (
        <>
          {label}
          {value}
        </>
      )}
      {info.exact ? (
        <span
          className={calm ? 'truncate text-[11px] text-white/55' : 'text-clay truncate text-[11px]'}
        >
          {calm
            ? t('code.ring.resetsIn', { time: info.resetsIn })
            : t('code.ring.nearlyReset', {
                state: info.level === 'over' ? t('code.ring.over') : t('code.ring.headsUp'),
                time: info.resetsIn,
              })}
        </span>
      ) : info.level === 'none' ? (
        <button
          type="button"
          tabIndex={focusable ? 0 : -1}
          onClick={onSetBudget}
          className={`${quiet} self-start text-[11px]`}
        >
          {t('code.ring.setBudget')}
        </button>
      ) : (
        <span
          className={calm ? 'truncate text-[11px] text-white/55' : 'text-clay truncate text-[11px]'}
        >
          {calm
            ? t('code.ring.of', {
                used: formatTokens(info.used),
                budget: formatTokens(info.budget),
              })
            : info.level === 'warn'
              ? t('code.ring.headsUp')
              : t('code.ring.over')}
        </span>
      )}
    </div>
  );
}

/**
 * The hero card, after the v2 design: the first window (5 hours) as the outer ring and the second (7 days) as the inner
 * one, the first window's share in the middle, and what each window says beside them. A chosen account that reported
 * one window only shows that one (D-126).
 */
function Rings({
  windows,
  wide,
  focusable,
  onSetBudget,
  note,
}: {
  /** One or two windows, outer ring first. */
  windows: [WindowInfo] | [WindowInfo, WindowInfo];
  /** A small line in the card's bottom right corner: when the limits were reported. */
  note?: ReactNode;
  /** Nothing beside the card: the two windows sit side by side instead of one above the other. */
  wide: boolean;
  focusable: boolean;
  onSetBudget: () => void;
}) {
  const [outer, inner] = windows;
  return (
    <div className="relative flex min-w-0 flex-1 items-center gap-4 overflow-hidden rounded-[22px] bg-gradient-to-br from-white/[0.09] to-white/[0.03] p-3.5 ring-1 ring-white/[0.07] ring-inset">
      <span
        aria-hidden="true"
        className="bg-clay/25 pointer-events-none absolute -top-10 -right-8 h-32 w-32 rounded-full blur-2xl"
      />
      <div className="relative h-[84px] w-[84px] shrink-0">
        <RingArc info={outer} radius={38} stroke={8} width={8} />
        {inner && <RingArc info={inner} radius={26} stroke={6} width={6} />}
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center font-mono text-[14px] font-semibold text-white tabular-nums"
        >
          {outer.level === 'none' ? formatTokens(outer.used) : `${outer.percent}%`}
        </span>
      </div>
      <div className={`relative flex min-w-0 flex-1 ${wide ? 'flex-row gap-8' : 'flex-col gap-2'}`}>
        {windows.map((info) => (
          <WindowText
            key={info.label}
            info={info}
            focusable={focusable}
            onSetBudget={onSetBudget}
            compact={!wide}
          />
        ))}
      </div>
      {note && <div className="absolute right-4 bottom-2.5">{note}</div>}
    </div>
  );
}

/** The busiest project folders as bars, after the "by project" card of the design. */
function ProjectBars({ groups, title }: { groups: UsageGroup[]; title: string }) {
  const top = groups[0]?.budgetTokens || 1;
  return (
    <div className="flex w-[40%] shrink-0 flex-col gap-2 rounded-[22px] bg-white/[0.05] p-4 ring-1 ring-white/[0.06] ring-inset">
      <p className="font-mono text-[10px] tracking-[0.18em] text-white/45 uppercase">{title}</p>
      <ul className="flex flex-col gap-2">
        {groups.slice(0, 3).map((group, index) => (
          <li key={group.name} className="flex items-center gap-2 text-[11px]">
            <span className="w-16 shrink-0 truncate text-white/85">{group.name}</span>
            <span aria-hidden="true" className="h-1.5 flex-1 rounded-full bg-white/10">
              <span
                className="bg-clay block h-1.5 rounded-full"
                style={{
                  width: `${Math.max(4, (group.budgetTokens / top) * 100)}%`,
                  opacity: 1 - index * 0.25,
                }}
              />
            </span>
            <span className="w-9 shrink-0 text-right font-mono text-white/60">
              {formatTokens(group.budgetTokens)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where a session came from: the name of an added log folder, else the agent itself. */
function originOf(session: UsageSessionView): string {
  if (session.source) return session.source;
  return session.provider === 'codex' ? CODEX : CLAUDE;
}

const CLAUDE = 'Claude';
const CODEX = 'Codex';

/** Every place the numbers can come from, the usual Claude first and Codex last (D-122, D-123). */
function originsOf(sessions: UsageSessionView[], summary: UsageSummary | null): string[] {
  const found = new Set(sessions.map(originOf));
  for (const entry of summary?.sourceLimits ?? []) found.add(entry.source);
  const rank = (name: string) => (name === CLAUDE ? 0 : name === CODEX ? 2 : 1);
  return [...found].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** What Claude Code reported for one origin: its own account. Codex has no limits file; All uses the usual account. */
function limitsOf(summary: UsageSummary, origin: string | null): LimitsOfOrigin {
  if (origin === null) return { limits: summary.limits, only: false };
  if (origin === CLAUDE) return { limits: summary.limits, only: true };
  if (origin === CODEX) return { limits: summary.codexLimits, only: true };
  const entry = summary.sourceLimits.find((e) => e.source === origin);
  return { limits: entry?.limits ?? null, only: true };
}

interface LimitsOfOrigin {
  limits: ClaudeLimits | null;
  /** One account is chosen: never fall back to the budget, which counts every source together. */
  only: boolean;
}

/** Shown in place of the rings when the chosen account has not reported yet. */
function NoReport({ origin }: { origin: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 rounded-[22px] bg-white/[0.05] p-4 ring-1 ring-white/[0.06] ring-inset">
      <p className="font-mono text-[10px] tracking-[0.18em] text-white/45 uppercase">{origin}</p>
      <p className="text-[12px] text-white/70">
        {origin === CODEX ? t('code.ring.codexNone') : t('code.ring.noReport', { name: origin })}
      </p>
    </div>
  );
}

/** After this long without a report, the rings may be behind: say so (D-124). */
const STALE_MS = 30 * 60 * 1000;

/**
 * When the shown limits were reported. Claude Code's status line and APX each hear only their own sessions, so the
 * newest report can still be behind work done elsewhere.
 */
function Freshness({ updatedAt, now }: { updatedAt: number; now: number }) {
  const { t, i18n } = useTranslation();
  const time = timeAgo(updatedAt, now, i18n.language);
  const stale = now - updatedAt > STALE_MS;
  const label = t(stale ? 'code.ring.stale' : 'code.ring.reportedAt', { time });
  // Short on screen (it sits in the card's corner, taking no row from the list); the full sentence for VoiceOver
  // and the pointer.
  return (
    <p
      title={label}
      className={`text-[10px] leading-none ${stale ? 'text-clay' : 'text-white/40'}`}
    >
      <span aria-hidden="true">{t('code.ring.reportedAt', { time })}</span>
      <span className="sr-only">{label}</span>
    </p>
  );
}

function SessionRow({
  session,
  now,
  showOrigin,
}: {
  session: UsageSessionView;
  now: number;
  showOrigin: boolean;
}) {
  const { t, i18n } = useTranslation();
  const name = session.provider === 'codex' ? 'Codex' : 'Claude';
  const waiting = session.state === 'waiting';
  const indicator =
    session.state === 'working' ? (
      <span aria-hidden="true" className="flex h-3.5 w-3 shrink-0 items-end gap-[2px]">
        <i className="bg-clay h-2 w-[2px] rounded" />
        <i className="bg-clay h-3.5 w-[2px] rounded" />
        <i className="bg-clay h-2.5 w-[2px] rounded" />
      </span>
    ) : (
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${
          waiting ? 'bg-clay' : session.state === 'done' ? 'bg-white/60' : 'bg-white/20'
        }`}
      />
    );
  return (
    <li
      className={`flex items-center gap-3 rounded-[18px] bg-white/[0.05] px-3 py-2 ring-1 ring-inset ${
        waiting ? 'ring-clay/40' : 'ring-white/[0.06]'
      }`}
    >
      {indicator}
      <span className="flex min-w-0 flex-1 flex-col text-[12px]">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold text-white/95">
            {session.folder || name}
          </span>
          {showOrigin && (
            <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-[10px] leading-4 text-white/65">
              {originOf(session)}
            </span>
          )}
        </span>
        <span className={`truncate ${waiting ? 'text-clay' : 'text-white/55'}`}>
          {t(`code.state.${session.state}`, { name })}
          {session.model ? ` · ${session.model}` : ''}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end text-[11px]">
        <span className="font-mono text-white/70">{formatTokens(session.budgetTokens)}</span>
        <span className="text-white/45">{timeAgo(session.lastAt, now, i18n.language)}</span>
      </span>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[18px] bg-white/[0.05] px-3 py-2 ring-1 ring-white/[0.06] ring-inset">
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
  // Which origin the Sessions list is limited to; null is all of them (D-122).
  const [origin, setOrigin] = useState<string | null>(null);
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

  const origins = originsOf(sessions, summary);
  const shownOrigin = origin !== null && origins.includes(origin) ? origin : null;
  const shown =
    shownOrigin === null ? sessions : sessions.filter((s) => originOf(s) === shownOrigin);
  const account = summary ? limitsOf(summary, shownOrigin) : { limits: null, only: false };
  const empty = status !== null && status.sessions === 0 && !status.reading;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 text-white">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[12px] font-medium text-white/60">{t('code.title')}</h2>
        <span className="flex items-center gap-3">
          {status?.lastReadAt && (
            <span className="text-[11px] text-white/40">
              {t('code.readAt', { time: timeAgo(status.lastReadAt, at, i18n.language) })}
            </span>
          )}
          <button type="button" tabIndex={tab} className={quiet} onClick={onOpenSettings}>
            {t('code.settings')}
          </button>
        </span>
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

      {origins.length > 1 && (
        <div
          role="group"
          aria-label={t('code.origins.label')}
          className="flex flex-wrap items-center gap-1"
        >
          {[null, ...origins].map((option) => (
            <button
              key={option ?? 'all'}
              type="button"
              tabIndex={tab}
              aria-pressed={option === shownOrigin}
              onClick={() => setOrigin(option)}
              className={`h-6 cursor-default rounded-full px-2.5 text-[11px] font-medium ${
                option === shownOrigin
                  ? 'bg-white/15 text-white'
                  : 'bg-white/[0.06] text-white/60 hover:text-white/90'
              }`}
            >
              {option ?? t('code.origins.all')}
            </button>
          ))}
        </div>
      )}

      {summary && (
        <div className="flex gap-2.5">
          {account.only && account.limits === null ? (
            <NoReport origin={shownOrigin ?? CLAUDE} />
          ) : (
            <Rings
              wide={shownOrigin !== null || view === 'projects' || summary.byFolder.length === 0}
              windows={ringWindows(summary, account, at, t)}
              focusable={focusable}
              onSetBudget={onOpenSettings}
              note={
                account.limits ? (
                  <Freshness updatedAt={account.limits.updatedAt} now={at} />
                ) : undefined
              }
            />
          )}
          {shownOrigin === null && view !== 'projects' && summary.byFolder.length > 0 && (
            <ProjectBars groups={summary.byFolder} title={t('code.bars.today')} />
          )}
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

      {view === 'sessions' && shown.length > 0 && (
        <ul
          aria-label={t('code.views.sessions')}
          className="flex min-h-0 flex-col gap-1 overflow-y-auto"
        >
          {shown.map((session) => (
            <SessionRow
              key={`${session.provider}-${session.sessionId}`}
              session={session}
              now={at}
              showOrigin={origins.length > 1}
            />
          ))}
        </ul>
      )}

      {view !== 'sessions' && shownOrigin !== null && (
        <p className="text-[11px] text-white/45">{t('code.origins.totalsNote')}</p>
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
                  className="flex items-center justify-between rounded-[18px] bg-white/[0.05] px-3 py-1.5 text-[12px] ring-1 ring-white/[0.06] ring-inset"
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
              <li
                key={group.name}
                className="rounded-[18px] bg-white/[0.05] px-3 py-2 text-[12px] ring-1 ring-white/[0.06] ring-inset"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-white/95">{group.name}</span>
                  <span className="shrink-0 text-white/60">{formatTokens(group.budgetTokens)}</span>
                </div>
                <div aria-hidden="true" className="mt-1 h-1 rounded-full bg-white/10">
                  <div
                    className="bg-clay h-1 rounded-full"
                    style={{ width: `${Math.max(2, (group.budgetTokens / top) * 100)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {usage.failed && (
        <p role="status" className="text-[11px] text-white/50">
          {t('code.failed')}
        </p>
      )}
    </div>
  );
}
