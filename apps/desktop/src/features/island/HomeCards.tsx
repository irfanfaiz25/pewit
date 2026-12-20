import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import type { PanelTab } from '@/features/spaces/PanelTabs';
import { formatTokens } from '@/features/usage/format';
import type { HomeUsage } from '@/features/usage/homeUsage';
import { formatDue, type LocalNow } from '@/features/todos/due';
import type { Reminder } from '@/lib/ipc/data';

/** What the cards under the Now list say (D-114). All of it is already in the panel session. */
export interface HomeSummary {
  /** The soonest reminder that has not fired yet. */
  nextReminder: Reminder | null;
  /** Open todos due today. */
  today: number;
  notes: number;
  docs: number;
}

interface HomeCardsProps {
  summary: HomeSummary;
  now: LocalNow;
  /** A card's one action: open its tab. */
  onOpenTab: (tab: PanelTab) => void;
  /** Keeps the buttons out of the tab order while the panel is closed. */
  focusable: boolean;
  /** Agent usage, when the reader is on (D-130): the cards then show the 5 hour limit and the tokens of the day. */
  usage?: HomeUsage | null;
}

const card =
  'flex min-w-0 flex-col gap-1.5 rounded-[14px] border border-white/[0.06] bg-white/[0.06] p-3 text-left';
const heading = 'truncate font-mono text-[11px] tracking-wide text-white/50 uppercase';
const line = 'truncate text-[13px] font-semibold text-white/95';
/** How many segments the day's todos fill. */
const SEGMENTS = 5;
const TONES = {
  none: 'var(--accent-fill)',
  ok: 'var(--success)',
  warn: 'var(--mascot-cloud-attention-1)',
  over: 'var(--accent-fill)',
};

/** A card's title row: the words, and a small icon at the end. */
function Head({ name, icon }: { name: string; icon: IconName }) {
  return (
    <span className="flex items-center justify-between gap-2">
      <span className={heading}>{name}</span>
      <Icon name={icon} size="sm" className="h-3.5 w-3.5 shrink-0 text-white/45" />
    </span>
  );
}

/**
 * Small cards under the Now list. Reader off: the next reminder, today's todos, notes and docs. Reader on (D-130): the
 * 5 hour limit as a ring, today's todos as segments (or the next reminder), the tokens of the day with the last
 * week as bars, and notes and docs together. Each shows one number or line; the todo, note and doc cards open their
 * tab. A card with nothing to say stays quiet.
 */
export function HomeCards({ summary, now, onOpenTab, focusable, usage = null }: HomeCardsProps) {
  const { t, i18n } = useTranslation();
  const tabIndex = focusable ? 0 : -1;
  const due = summary.nextReminder
    ? formatDue(summary.nextReminder.date, summary.nextReminder.time, now, i18n.language)
    : null;
  const todos = t('home.cards.todos', { count: summary.today });

  const open = (tab: PanelTab, name: string, value: string, icon: IconName) => (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-label={t('home.cards.open', { name, value })}
      className={`${card} cursor-default hover:bg-white/10`}
      onClick={() => onOpenTab(tab)}
    >
      <Head name={name} icon={icon} />
      <span className={line}>{value}</span>
    </button>
  );

  if (!usage) {
    return (
      <section aria-label={t('home.cards.title')} className="grid grid-cols-4 gap-2">
        <div className={card}>
          <Head name={t('home.cards.reminder')} icon="bell" />
          <span className={line}>{due ? due.text : t('home.cards.none')}</span>
          {summary.nextReminder && (
            <span className="truncate text-[12px] text-white/60">{summary.nextReminder.title}</span>
          )}
        </div>
        {open('todos', t('home.cards.today'), todos, 'listChecks')}
        {open('notes', t('home.cards.notes'), String(summary.notes), 'edit')}
        {open('docs', t('home.cards.docs'), String(summary.docs), 'doc')}
      </section>
    );
  }

  const peak = Math.max(1, ...usage.days);
  const percent = usage.percent;
  return (
    <section aria-label={t('home.cards.title')} className="grid grid-cols-4 gap-2">
      <div className={card}>
        <Head name={t('home.cards.limit')} icon="clock" />
        <span className="flex items-center gap-2.5">
          <span
            role="img"
            aria-label={
              percent === null
                ? t('home.cards.limitUsed', { tokens: formatTokens(usage.usedFiveHour) })
                : usage.account
                  ? t('home.cards.limitAccount', { percent, account: usage.account })
                  : t('home.cards.limitPercent', { percent })
            }
            className="home-gauge"
            style={
              {
                '--p': percent === null ? 0 : Math.min(100, percent),
                '--tone': TONES[usage.level],
              } as React.CSSProperties
            }
          />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className={line}>
              {percent === null ? formatTokens(usage.usedFiveHour) : `${percent}%`}
            </span>
            {usage.account && (
              <span className="truncate text-[11px] text-white/55">{usage.account}</span>
            )}
          </span>
        </span>
      </div>

      <button
        type="button"
        tabIndex={tabIndex}
        aria-label={t('home.cards.open', { name: t('home.cards.today'), value: todos })}
        className={`${card} cursor-default hover:bg-white/10`}
        onClick={() => onOpenTab('todos')}
      >
        <Head name={t('home.cards.today')} icon="listChecks" />
        <span className={line}>{todos}</span>
        {summary.nextReminder ? (
          <span className="truncate text-[12px] text-white/60">
            {due ? `${due.text} · ` : ''}
            {summary.nextReminder.title}
          </span>
        ) : (
          <span aria-hidden="true" className="flex gap-[3px]">
            {Array.from({ length: SEGMENTS }, (_, index) => (
              <i
                key={index}
                className="home-segment"
                data-filled={index < Math.min(summary.today, SEGMENTS) ? 'true' : undefined}
              />
            ))}
          </span>
        )}
      </button>

      <div className={card}>
        <Head name={t('home.cards.tokens')} icon="chart" />
        <span className={line}>{formatTokens(usage.tokensToday)}</span>
        <span aria-hidden="true" className="flex h-4 items-end gap-[3px]">
          {usage.days.map((tokens, index) => (
            <i
              key={index}
              className="home-bar"
              data-today={index === usage.days.length - 1 ? 'true' : undefined}
              style={{ height: `${Math.max(8, Math.round((tokens / peak) * 100))}%` }}
            />
          ))}
        </span>
      </div>

      <div className={card}>
        <Head name={t('home.cards.notesDocs')} icon="edit" />
        <span className={`${line} flex items-center gap-1.5`}>
          <button
            type="button"
            tabIndex={tabIndex}
            aria-label={t('home.cards.open', { name: t('home.cards.notes'), value: summary.notes })}
            className="cursor-default hover:text-white"
            onClick={() => onOpenTab('notes')}
          >
            {summary.notes}
          </button>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <button
            type="button"
            tabIndex={tabIndex}
            aria-label={t('home.cards.open', { name: t('home.cards.docs'), value: summary.docs })}
            className="cursor-default hover:text-white"
            onClick={() => onOpenTab('docs')}
          >
            {summary.docs}
          </button>
        </span>
      </div>
    </section>
  );
}
