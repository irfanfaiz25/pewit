import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import {
  errorMessageKey,
  type DataApi,
  type NewTaskLine,
  type PastePreview as Preview,
  type ReminderLine,
  type UiError,
} from '@/lib/ipc/data';
import { usePanelSize } from '@/features/panel/panelSize';
import { weekdayNames } from '@/features/reminders/WeekdayPicker';
import { formatDue, type LocalNow } from './due';
import { PastePreview } from './PastePreview';
import { asOneLine } from './pastePlan';

const PREVIEW_DEBOUNCE_MS = 150;
const MAX_LINE = 500;
/** How long the line says what it just added (it may be a todo of another day, so nothing else shows it). */
const ADDED_MS = 4000;

/** A paste being previewed, and where in the line it would go as text. */
interface PendingPaste {
  preview: Preview;
  raw: string;
  start: number;
  end: number;
}

interface QuickAddProps {
  api: DataApi;
  now: LocalNow;
  error: UiError | null;
  /** Saves the line; resolves true when it was saved. */
  onSubmit: (text: string, remind?: boolean) => Promise<boolean>;
  /** Saves a "remind me ..." line as a reminder; resolves true when it was saved. */
  onReminder: (text: string) => Promise<boolean>;
  /** Makes the tasks of a pasted list; resolves true when they were saved. */
  onAddMany?: (tasks: NewTaskLine[]) => Promise<boolean>;
  /** Text sent from elsewhere ("Make tasks" on a note or a scan) to preview as a paste. */
  incoming?: string | null;
  /** Called once `incoming` was taken, so it is not previewed twice. */
  onIncomingTaken?: () => void;
}

/**
 * One line to add a todo: "call vendor tomorrow 9am", or a reminder when it starts with "remind me"
 * ("ingatkan"). While typing, a small preview shows what was understood, so there are no surprises.
 * Pasting a list (two lines or more) shows what tasks it would make first (smart paste).
 */
export function QuickAdd({
  api,
  now,
  error,
  onSubmit,
  onReminder,
  onAddMany,
  incoming,
  onIncomingTaken,
}: QuickAddProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [needsTime, setNeedsTime] = useState(false);
  // A todo with a time: whether the setting would remind, and what the bell was set to by hand.
  const [timed, setTimed] = useState<{ time: string; remind: boolean } | null>(null);
  const [bell, setBell] = useState<boolean | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const latest = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const [paste, setPaste] = useState<PendingPaste | null>(null);

  /** Puts text into the line where the paste was, as a plain paste would. */
  const insert = (value: string, start: number, end: number) => {
    setText((current) =>
      `${current.slice(0, start)}${value}${current.slice(end)}`.slice(0, MAX_LINE),
    );
    requestAnimationFrame(() => {
      const caret = Math.min(start + value.length, MAX_LINE);
      field.current?.focus();
      field.current?.setSelectionRange(caret, caret);
    });
  };

  /** Asks what a text would make; a list opens the preview, anything else goes in as text. */
  const offerPaste = async (raw: string, start: number, end: number) => {
    if (onAddMany) {
      try {
        const preview = await api.todosParsePaste(raw);
        if (preview.lines.length >= 2) {
          setPaste({ preview, raw, start, end });
          return;
        }
      } catch {
        // Not understood: it goes in as text, as before.
      }
    }
    insert(asOneLine(raw), start, end);
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const raw = event.clipboardData.getData('text/plain');
    // One line pastes as usual; only a list is worth asking about.
    if (!/[\r\n]/.test(raw.trim())) return;
    event.preventDefault();
    const input = event.currentTarget;
    void offerPaste(raw, input.selectionStart ?? text.length, input.selectionEnd ?? text.length);
  };

  // "Make tasks" from a note or a scan arrives here, as if it had been pasted at the end.
  useEffect(() => {
    if (!incoming) return;
    onIncomingTaken?.();
    const end = field.current?.value.length ?? 0;
    void offerPaste(incoming, end, end);
    // offerPaste is recreated every render; only a new text matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const cancelPaste = () => {
    if (!paste) return;
    setPaste(null);
    insert(asOneLine(paste.raw), paste.start, paste.end);
  };

  const addPasted = async (tasks: NewTaskLine[]) => {
    if (!onAddMany) return false;
    const saved = await onAddMany(tasks);
    if (saved) {
      setPaste(null);
      requestAnimationFrame(() => field.current?.focus());
    }
    return saved;
  };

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
          const repeat = parsed.repeatDays
            ? t('todos.repeat.preview', {
                days: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
                  weekdayNames(i18n.language, 'long').filter(
                    (_, index) => ((parsed.repeatDays ?? 0) >> index) & 1,
                  ),
                ),
              })
            : null;
          const parts = [due && t('todos.due', { when: due.text }), repeat].filter(Boolean);
          setPreview(parts.length > 0 ? parts.join(' · ') : null);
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

  useEffect(() => {
    if (added === null) return;
    const timer = setTimeout(() => setAdded(null), ADDED_MS);
    return () => clearTimeout(timer);
  }, [added]);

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
      setAdded(line);
      setText('');
      setTimed(null);
      setBell(null);
      setPreview(null);
      setNeedsTime(false);
    }
  };

  if (paste) {
    return (
      <div>
        <PastePreview
          api={api}
          preview={paste.preview}
          now={now}
          onAdd={addPasted}
          onCancel={cancelPaste}
        />
        <p
          role={error ? 'alert' : 'status'}
          className={`mt-1.5 min-h-4 px-1 font-mono text-[11px] ${error ? 'text-warning' : 'text-ink-2'}`}
        >
          {error ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') }) : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="field bg-field flex h-[42px] items-center gap-2.5 rounded-xl px-3.5">
        <Icon name="plus" className="text-clay-text h-4 w-4 shrink-0" />
        <input
          ref={field}
          data-quick-add=""
          value={text}
          maxLength={MAX_LINE}
          onChange={(event) => setText(event.target.value)}
          onPaste={onPaste}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            }
          }}
          aria-label={t('todos.add')}
          placeholder={t(narrow ? 'todos.addPlaceholderShort' : 'todos.addPlaceholder')}
          className="text-ink placeholder:text-field-hint min-w-0 flex-1 bg-transparent text-[14px] outline-none"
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
      </div>
      {/* In the space under the field, which the panel keeps free, so nothing moves while typing. */}
      <p
        role={error ? 'alert' : 'status'}
        className={`absolute inset-x-3.5 top-full truncate text-[11px] leading-4 ${error ? 'text-warning' : 'text-ink-2'}`}
      >
        {error
          ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') })
          : text.trim()
            ? needsTime
              ? t('reminders.quick.needsTime')
              : (preview ?? '')
            : added !== null
              ? t('todos.added', { title: added })
              : ''}
      </p>
    </div>
  );
}
