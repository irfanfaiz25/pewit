import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from './IconButton';

/** The most matches that are counted; more are said as "999+". */
export const COUNT_LIMIT = 999;

interface FindBarProps {
  query: string;
  onQuery: (query: string) => void;
  /** How many matches there are, up to `COUNT_LIMIT` + 1. */
  count: number;
  /** Which one is shown, from 0; null while none is. */
  current: number | null;
  /** To the next match (1) or the one before (-1); past an end it starts again at the other. */
  onStep: (direction: 1 | -1) => void;
  onClose: () => void;
  /** Changes when find is asked for again while the bar is open: the field takes the focus then. */
  asked?: number;
}

/** The find bar of a doc (D-151): a field, how many matches, previous and next, and close. */
export function FindBar({
  query,
  onQuery,
  count,
  current,
  onStep,
  onClose,
  asked = 0,
}: FindBarProps) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [asked]);

  const total = count > COUNT_LIMIT ? `${COUNT_LIMIT}+` : String(count);
  const said =
    query === ''
      ? ''
      : count === 0
        ? t('find.none')
        : t('find.count', { current: current === null ? '–' : current + 1, total });

  return (
    // Esc and ⌘G work from any of its controls.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="search"
      aria-label={t('find.label')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        } else if (event.metaKey && event.key.toLowerCase() === 'g') {
          event.preventDefault();
          onStep(event.shiftKey ? -1 : 1);
        }
      }}
      className="no-print border-line flex items-center gap-2 border-b px-6 py-1.5"
    >
      <input
        ref={field}
        // The editor finds its field by this mark, to give it the focus.
        main-field="true"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onStep(event.shiftKey ? -1 : 1);
        }}
        placeholder={t('find.label')}
        aria-label={t('find.label')}
        autoComplete="off"
        spellCheck={false}
        className="bg-sunken text-ink placeholder:text-ink-2 h-7 min-w-0 flex-[0_1_260px] rounded-md px-2.5 text-[13px] outline-offset-[-1px]"
      />
      <span
        role="status"
        className="text-ink-2 min-w-20 text-[12px] whitespace-nowrap tabular-nums"
      >
        {said}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-0.5">
        <IconButton
          icon="chevronLeft"
          label={t('find.previous')}
          tip={`${t('find.previous')} (⇧⌘G)`}
          aria-keyshortcuts="Meta+Shift+G"
          disabled={count === 0}
          onClick={() => onStep(-1)}
          className="rotate-90 disabled:opacity-40"
        />
        <IconButton
          icon="chevronRight"
          label={t('find.next')}
          tip={`${t('find.next')} (⌘G)`}
          aria-keyshortcuts="Meta+G"
          disabled={count === 0}
          onClick={() => onStep(1)}
          className="rotate-90 disabled:opacity-40"
        />
        <IconButton icon="close" size="md" label={t('find.close')} onClick={onClose} />
      </span>
    </div>
  );
}
