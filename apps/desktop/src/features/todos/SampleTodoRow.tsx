import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { StrikeText } from '@/components/ui/StrikeText';
import type { SampleTodoId } from './useSampleTodos';

interface SampleTodoRowProps {
  id: SampleTodoId;
  done: boolean;
  onToggle: (next: boolean) => void;
}

/** One sample todo: checkbox, label that gets struck through, and a due time or a Space pill. */
export function SampleTodoRow({ id, done, onToggle }: SampleTodoRowProps) {
  const { t } = useTranslation();
  const label = {
    review: t('foundation.sampleTodo'),
    explain: t('notch.todoTwo'),
    pull: t('notch.todoDone'),
  }[id];

  // The first row is the focused one: a clay border while it is still open.
  const surface =
    id === 'review'
      ? `bg-raised ${done ? 'border-line-subtle' : 'border-clay'}`
      : id === 'explain'
        ? 'bg-card border-line'
        : 'bg-card border-line-subtle';

  return (
    <li
      className={`flex h-12 items-center gap-3 rounded-lg border px-3 transition-colors duration-200 ${surface}`}
    >
      <Checkbox label={label} checked={done} onChange={onToggle} />
      <span className={`flex-1 truncate text-[14px] ${id === 'review' ? 'font-medium' : ''}`}>
        <StrikeText done={done}>{label}</StrikeText>
      </span>
      {id === 'review' && (
        <span className="bg-clay-soft text-clay-text rounded-full px-2.5 py-0.5 font-mono text-[11px]">
          {t('foundation.sampleDue')}
        </span>
      )}
      {id === 'explain' && (
        <span
          style={{ background: 'var(--pill-lilac-bg)', color: 'var(--pill-lilac-fg)' }}
          className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
        >
          {t('pill.lilac')}
        </span>
      )}
    </li>
  );
}
