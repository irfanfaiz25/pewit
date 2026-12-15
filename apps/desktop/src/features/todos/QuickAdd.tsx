import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyHint } from '@/components/ui/KeyHint';
import { errorMessageKey, type DataApi, type UiError } from '@/lib/ipc/data';
import { usePanelSize } from '@/features/panel/panelSize';
import { formatDue, type LocalNow } from './due';

const PREVIEW_DEBOUNCE_MS = 150;

interface QuickAddProps {
  api: DataApi;
  now: LocalNow;
  error: UiError | null;
  /** Saves the line; resolves true when it was saved. */
  onSubmit: (text: string) => Promise<boolean>;
}

/**
 * One line to add a todo: "call vendor tomorrow 9am". While typing, a small preview shows the due
 * date that was understood, so there are no surprises.
 */
export function QuickAdd({ api, now, error, onSubmit }: QuickAddProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const mine = ++latest.current;
    if (!text.trim()) return;
    const timer = setTimeout(() => {
      api
        .todosParse(text)
        .then((parsed) => {
          if (mine !== latest.current) return;
          const due = formatDue(parsed.dueDate, parsed.dueTime, now, i18n.language);
          setPreview(due ? due.text : null);
        })
        .catch(() => {
          if (mine === latest.current) setPreview(null);
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [api, text, now, i18n.language]);

  const submit = async () => {
    const line = text.trim();
    if (!line) return;
    if (await onSubmit(line)) {
      setText('');
      setPreview(null);
    }
  };

  return (
    <div>
      <div className="field bg-raised border-line flex h-11 items-center gap-2 rounded-lg border px-4">
        <span aria-hidden="true" className="text-clay-text text-[18px] leading-none">
          +
        </span>
        <input
          value={text}
          maxLength={500}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
          aria-label={t('todos.add')}
          placeholder={t(narrow ? 'todos.addPlaceholderShort' : 'todos.addPlaceholder')}
          className="text-ink placeholder:text-ink-2 min-w-0 flex-1 bg-transparent text-[14px] outline-none"
        />
        {!narrow && <KeyHint>↵</KeyHint>}
      </div>
      <p
        role={error ? 'alert' : 'status'}
        className={`mt-1.5 min-h-4 px-1 font-mono text-[11px] ${error ? 'text-warning' : 'text-ink-2'}`}
      >
        {error
          ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') })
          : preview && text.trim()
            ? t('todos.due', { when: preview })
            : ''}
      </p>
    </div>
  );
}
