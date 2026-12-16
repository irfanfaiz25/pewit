import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { KeyHint } from '@/components/ui/KeyHint';
import { errorMessageKey, type DataApi, type ReminderLine, type UiError } from '@/lib/ipc/data';
import { usePanelSize } from '@/features/panel/panelSize';
import { formatDue, type LocalNow } from './due';

const PREVIEW_DEBOUNCE_MS = 150;

interface QuickAddProps {
  api: DataApi;
  now: LocalNow;
  error: UiError | null;
  /** Saves the line; resolves true when it was saved. */
  onSubmit: (text: string, remind?: boolean) => Promise<boolean>;
  /** Saves a "remind me ..." line as a reminder; resolves true when it was saved. */
  onReminder: (text: string) => Promise<boolean>;
}

/**
 * One line to add a todo: "call vendor tomorrow 9am", or a reminder when it starts with "remind me"
 * ("ingatkan"). While typing, a small preview shows what was understood, so there are no surprises.
 */
export function QuickAdd({ api, now, error, onSubmit, onReminder }: QuickAddProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [needsTime, setNeedsTime] = useState(false);
  // A todo with a time: whether the setting would remind, and what the bell was set to by hand.
  const [timed, setTimed] = useState<{ time: string; remind: boolean } | null>(null);
  const [bell, setBell] = useState<boolean | null>(null);
  const latest = useRef(0);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const mine = ++latest.current;
    if (!text.trim()) return;
    const timer = setTimeout(() => {
      Promise.all([api.todosParse(text), api.remindersParse(text)])
        .then(([parsed, line]) => {
          if (mine !== latest.current) return;
          setNeedsTime(line.kind === 'needs_time');
          if (line.kind === 'reminder') {
            const when = formatDue(line.date, line.time, now, i18n.language)?.text ?? '';
            setTimed(null);
            setPreview(t('reminders.quick.preview', { when, title: line.title }));
            return;
          }
          setTimed(parsed.dueTime ? { time: parsed.dueTime, remind: parsed.remind } : null);
          const due = formatDue(parsed.dueDate, parsed.dueTime, now, i18n.language);
          setPreview(due ? t('todos.due', { when: due.text }) : null);
        })
        .catch(() => {
          if (mine !== latest.current) return;
          setPreview(null);
          setNeedsTime(false);
          setTimed(null);
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [api, text, now, i18n.language, t]);

  const submit = async () => {
    const line = text.trim();
    if (!line) return;
    // Read the line again now: the preview may be a moment behind what was just typed.
    let kind: ReminderLine['kind'] = 'not_a_reminder';
    try {
      kind = (await api.remindersParse(line)).kind;
    } catch {
      // Not understood as a reminder: it is saved as a todo, as before.
    }
    if (kind === 'needs_time') {
      setNeedsTime(true);
      return;
    }
    const saved =
      kind === 'reminder' ? await onReminder(line) : await onSubmit(line, bell ?? undefined);
    if (saved) {
      setText('');
      setTimed(null);
      setBell(null);
      setPreview(null);
      setNeedsTime(false);
    }
  };

  return (
    <div>
      <div className="field bg-raised border-line flex h-11 items-center gap-2 rounded-lg border px-4">
        <span aria-hidden="true" className="text-clay-text text-[18px] leading-none">
          +
        </span>
        <input
          ref={field}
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
        {timed && text.trim() && (
          <button
            type="button"
            onClick={() => {
              setBell(!(bell ?? timed.remind));
              // Back to the line, so Enter adds the todo instead of pressing the bell again.
              field.current?.focus();
            }}
            aria-pressed={bell ?? timed.remind}
            aria-label={t(
              (bell ?? timed.remind) ? 'todos.remindToggleOn' : 'todos.remindToggleOff',
            )}
            title={t((bell ?? timed.remind) ? 'todos.remindToggleOn' : 'todos.remindToggleOff')}
            className={`shrink-0 rounded px-1 text-[14px] leading-none ${
              (bell ?? timed.remind) ? 'text-clay-text' : 'text-ink-2 line-through opacity-60'
            }`}
          >
            <Icon name="bell" />
          </button>
        )}
        {!narrow && <KeyHint>↵</KeyHint>}
      </div>
      <p
        role={error ? 'alert' : 'status'}
        className={`mt-1.5 min-h-4 px-1 font-mono text-[11px] ${error ? 'text-warning' : 'text-ink-2'}`}
      >
        {error
          ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') })
          : needsTime && text.trim()
            ? t('reminders.quick.needsTime')
            : preview && text.trim()
              ? preview
              : ''}
      </p>
    </div>
  );
}
