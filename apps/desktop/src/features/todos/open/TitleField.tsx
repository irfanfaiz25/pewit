import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

interface TitleFieldProps {
  title: string;
  done: boolean;
  onChange: (title: string) => void;
  onBlur: () => void;
  /** Enter: the person is done with it. */
  onEnter: () => void;
}

/** The title of an open todo: one line of text on as many lines as it needs. */
export function TitleField({ title, done, onChange, onBlur, onEnter }: TitleFieldProps) {
  const { t } = useTranslation();
  const area = useRef<HTMLTextAreaElement>(null);
  const empty = title.trim() === '';

  const fit = useCallback(() => {
    const node = area.current;
    if (!node) return;
    node.style.height = '0';
    node.style.height = `${node.scrollHeight}px`;
  }, []);
  useLayoutEffect(fit, [fit, title]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  useEffect(() => {
    const node = area.current;
    node?.focus({ preventScroll: true });
    node?.setSelectionRange(node.value.length, node.value.length);
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) {
      return;
    }
    event.preventDefault();
    onEnter();
  };

  return (
    <div className="field -mx-1.5 -my-0.5 min-w-0 flex-1 rounded-lg px-1.5 py-0.5">
      <textarea
        ref={area}
        rows={1}
        value={title}
        maxLength={500}
        // Pasted lines become one: a title has no breaks.
        onChange={(event) => onChange(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        aria-label={t('todos.edit.title')}
        aria-invalid={empty || undefined}
        aria-describedby={empty ? 'todo-title-empty' : undefined}
        placeholder={t('todos.edit.title')}
        className={`placeholder:text-ink-3 block w-full resize-none overflow-hidden bg-transparent text-[20px] leading-[27px] font-semibold outline-none ${
          done ? 'text-ink-2 line-through' : 'text-ink'
        }`}
      />
      {empty && (
        <p id="todo-title-empty" role="status" className="text-warning text-[12px]">
          {t('todos.open.titleEmpty')}
        </p>
      )}
    </div>
  );
}
