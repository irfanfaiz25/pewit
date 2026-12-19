import { useTranslation } from 'react-i18next';
import type { PanelTab } from '@/features/spaces/PanelTabs';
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
}

const card = 'flex min-w-0 flex-col gap-1 rounded-[14px] bg-white/[0.06] p-3 text-left';
const heading = 'truncate font-mono text-[11px] tracking-wide text-white/50 uppercase';
const line = 'truncate text-[13px] font-semibold text-white/95';

/**
 * Small cards under the Now list: the next reminder, today's todos, notes and docs. Each shows one
 * number or line; all but the reminder open their tab. A card with nothing to say stays quiet.
 */
export function HomeCards({ summary, now, onOpenTab, focusable }: HomeCardsProps) {
  const { t, i18n } = useTranslation();
  const tabIndex = focusable ? 0 : -1;
  const due = summary.nextReminder
    ? formatDue(summary.nextReminder.date, summary.nextReminder.time, now, i18n.language)
    : null;

  const open = (tab: PanelTab, name: string, value: string) => (
    <button
      type="button"
      tabIndex={tabIndex}
      aria-label={t('home.cards.open', { name, value })}
      className={`${card} cursor-default hover:bg-white/10`}
      onClick={() => onOpenTab(tab)}
    >
      <span className={heading}>{name}</span>
      <span className={line}>{value}</span>
    </button>
  );

  return (
    <section aria-label={t('home.cards.title')} className="grid grid-cols-4 gap-2">
      <div className={card}>
        <span className={heading}>{t('home.cards.reminder')}</span>
        <span className={line}>{due ? due.text : t('home.cards.none')}</span>
        {summary.nextReminder && (
          <span className="truncate text-[12px] text-white/60">{summary.nextReminder.title}</span>
        )}
      </div>
      {open('todos', t('home.cards.today'), t('home.cards.todos', { count: summary.today }))}
      {open('notes', t('home.cards.notes'), String(summary.notes))}
      {open('docs', t('home.cards.docs'), String(summary.docs))}
    </section>
  );
}
