import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { Icon } from '@/components/ui/Icon';
import { PillButton } from '@/components/ui/PillButton';
import { WorkBars } from '@/components/ui/WorkBars';
import { AgentLogo } from '@/features/mascot/AgentLogo';
import type { NowRow } from '@/lib/ipc/now';
import { isFindings } from './homeLead';

interface HomeRowsProps {
  rows: readonly NowRow[];
  titleOf: (row: NowRow) => string;
  /** The row's second half: when it is due, or what the agent does. */
  detailOf: (row: NowRow) => string;
  /** The row whose change is on its way. */
  busy: string | null;
  still: boolean;
  focusable: boolean;
  onDone: (row: NowRow) => void;
  onTomorrow: (row: NowRow) => void;
  onReview: () => void;
  onFindings: (row: NowRow) => void;
  onPrayed: (row: NowRow) => void;
  /** The todo a row is about, if it is about one. */
  todoOf: (row: NowRow) => string | null;
  onOpenTodo: (id: string) => void;
}

/** The rows under Home's headline (D-148): one line each. A todo is ticked off here, or moved to tomorrow. */
export function HomeRows({
  rows,
  titleOf,
  detailOf,
  busy,
  still,
  focusable,
  onDone,
  onTomorrow,
  onReview,
  onFindings,
  onPrayed,
  todoOf,
  onOpenTodo,
}: HomeRowsProps) {
  const { t } = useTranslation();
  const tab = focusable ? 0 : -1;
  return (
    <ul aria-label={t('home.now.title')} className="flex min-w-0 flex-col">
      {rows.map((row) => {
        const todo = row.kind === 'overdue' || row.kind === 'due_today';
        const late = row.kind === 'overdue';
        const todoId = todoOf(row);
        return (
          <li
            key={`${row.kind}-${row.id}`}
            className="group flex h-[38px] shrink-0 items-center gap-3 text-[14px]"
          >
            <span className="grid w-[18px] shrink-0 place-items-center">
              {todo || row.kind === 'reminder' ? (
                <Checkbox
                  label={t('home.now.doneLabel', { title: row.title })}
                  checked={busy === row.id}
                  disabled={busy === row.id}
                  tabIndex={tab}
                  onChange={() => onDone(row)}
                />
              ) : row.kind === 'prayer' || row.kind === 'prayer_ask' ? (
                <Icon name="moon" size="sm" />
              ) : row.kind === 'agent_working' ? (
                <WorkBars still={still} />
              ) : (
                <span aria-hidden="true" className="state-dot" data-kind={row.kind} />
              )}
            </span>
            {todoId === null ? (
              <span className="min-w-0 flex-1 truncate">{titleOf(row)}</span>
            ) : (
              <button
                type="button"
                tabIndex={tab}
                data-open-todo={todoId}
                onClick={() => onOpenTodo(todoId)}
                className="ring-inset min-w-0 flex-1 cursor-default truncate rounded-sm text-left leading-[38px]"
              >
                {titleOf(row)}
              </button>
            )}
            {/* A todo's date and its button share one place, as wide as the wider: nothing moves or overlaps. */}
            <span className="grid max-w-[60%] shrink-0 items-center justify-items-end">
              <span
                className={`col-start-1 row-start-1 flex min-w-0 max-w-full items-center gap-1.5 text-[12px] ${
                  late ? 'text-clay-text font-semibold' : 'text-ink-2'
                } ${todo ? 'group-focus-within:opacity-0 group-hover:opacity-0' : ''}`}
              >
                {row.kind.startsWith('agent_') && (
                  <AgentLogo agent={row.agent} size={13} className="shrink-0" />
                )}
                {row.kind === 'reminder' && <Icon name="bell" size="sm" />}
                <span className="truncate tabular-nums">{detailOf(row)}</span>
              </span>
              {todo && (
                <PillButton
                  size="sm"
                  tabIndex={tab}
                  disabled={busy === row.id}
                  aria-label={t('home.now.tomorrowLabel', { title: row.title })}
                  className="col-start-1 row-start-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                  onClick={() => onTomorrow(row)}
                >
                  {t('home.now.tomorrow')}
                </PillButton>
              )}
            </span>
            {row.kind === 'approval' && (
              <PillButton size="sm" tone="ember" tabIndex={tab} onClick={onReview}>
                {t('home.now.review')}
              </PillButton>
            )}
            {isFindings(row) && (
              <PillButton
                size="sm"
                tone="ember"
                tabIndex={tab}
                aria-label={t(`home.now.${row.kind}.label`, { title: titleOf(row) })}
                onClick={() => onFindings(row)}
              >
                {t(`home.now.${row.kind}.do`)}
              </PillButton>
            )}
            {row.kind === 'prayer_ask' && (
              <PillButton
                size="sm"
                tone="ember"
                tabIndex={tab}
                disabled={busy === row.id}
                aria-label={t('prayer.ask.doneLabel', { name: t(`prayer.names.${row.title}`) })}
                onClick={() => onPrayed(row)}
              >
                {t('prayer.ask.done')}
              </PillButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}
