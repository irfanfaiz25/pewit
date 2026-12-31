import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import type { EditorControl } from '@/features/docs/editor/MarkdownEditor';
import { draftOf, isComplete, newDraft, type ReminderDraft } from '@/features/reminders/draft';
import { ReminderField } from '@/features/reminders/ReminderField';
import type { LocalNow } from '@/features/todos/due';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { Note, NoteColor, Reminder } from '@/lib/ipc/data';
import { checklistOf } from './checklist';
import { NOTE_COLORS } from './noteColors';
import { withoutSecrets } from './secrets/references';
import { useNoteDraft, type NoteFields } from './useNoteDraft';
import type { NoteSecrets } from './useNoteSecrets';

// The Markdown editor is a chunk of its own, loaded the first time a note is opened (D-070).
const NoteBodyEditor = lazy(() => import('./NoteBodyEditor'));

export interface NoteEditorProps {
  note: Note;
  /** The reminder of this note, if it has one. */
  reminder?: Reminder;
  now: LocalNow;
  onSave: (fields: NoteFields) => Promise<boolean>;
  /** Saves the reminder (`null` = none). */
  onSaveReminder: (reminder: ReminderDraft | null) => Promise<boolean>;
  /** The person is done with it: show the note as a sheet again. */
  onClose: () => void;
  /** It was left with other words than it had: offer these back. */
  onChanged: (before: NoteFields) => void;
  /** It was left without a word. The words from before are stored again by then, so this can be undone. */
  onEmptied: () => void;
  onColor?: (color: NoteColor) => void;
  /** Makes the note private, or stops that (D-199). */
  onPrivate?: (on: boolean) => void;
  /** Text in it that only the person sees (D-200). */
  secrets?: NoteSecrets;
  /** Turns the selected text (or the whole note) into tasks; the note is saved and closed first. */
  onMakeTasks?: (text: string) => void;
  onPopOut?: () => void;
}

/** ⌘⇧P pops a note out (on its sheet, or while it is open). */
export function isPopKey(event: KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'p';
}

/**
 * An open note, as wide as the panel (21B): the title, the text, the tools for writing, and below a line what belongs to the
 * note itself. However it is left, what was written stays (D-182).
 */
export function NoteEditor({
  note,
  reminder,
  now,
  onSave,
  onSaveReminder,
  onClose,
  onChanged,
  onEmptied,
  onColor,
  onPrivate,
  secrets,
  onMakeTasks,
  onPopOut,
}: NoteEditorProps) {
  const { t } = useTranslation();
  const words = useNoteDraft(note, onSave);
  const { flush, before, state } = words;
  /**
   * What the person did to the reminder here; undefined while they left it alone. It may be done, moved or added elsewhere
   * meanwhile, so an untouched one is shown as it is now and never stored again.
   */
  const [touched, setTouched] = useState<ReminderDraft | null>();
  const remind = touched !== undefined ? touched : reminder ? draftOf(reminder) : null;
  /** The reminder misses its day or time, and the person wanted to leave. */
  const [unfinished, setUnfinished] = useState(false);
  const [roomy, setRoomy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const body = useRef<EditorControl>(null);
  const left = useRef(false);

  useEffect(() => {
    title.current?.focus();
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  /** Everything that has to be stored before the note may go. */
  const settle = async (): Promise<boolean> => {
    if (state().emptied) {
      if (!(await onSave(before))) return false;
      onEmptied();
      return true;
    }
    if (!(await flush())) return false;
    if (touched !== undefined && !(await onSaveReminder(touched))) return false;
    if (state().changed) onChanged(before);
    secrets?.closed({ ...note, body: words.body });
    return true;
  };

  const finish = async () => {
    if (left.current) return false;
    if (remind && !isComplete(remind)) {
      setUnfinished(true);
      return false;
    }
    left.current = true;
    if (!(await settle())) {
      // It stays open with what was written; the list says why.
      left.current = false;
      return false;
    }
    onClose();
    return true;
  };

  // Another tab, another Space, another note: the note goes away without being asked.
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      if (left.current) return;
      if (remind && !isComplete(remind)) void flush();
      else void settle();
    };
  });
  useEffect(() => () => leave.current(), []);

  useEscapeLayer(() => void finish());

  const makeTasks = async () => {
    if (!onMakeTasks) return;
    const selected = body.current?.selectedText() ?? '';
    // Without a selection, a note's checklist ("- [ ]" lines) is taken, or else all of it.
    const source = selected.trim() ? selected : (checklistOf(words.body) ?? words.body);
    if (!source.trim()) return;
    if (await finish()) onMakeTasks(withoutSecrets(source, note.secrets));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (onPopOut && isPopKey(event)) {
      event.preventDefault();
      // It is saved first, so the window opens with what was typed.
      void finish().then((done) => done && onPopOut());
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void finish();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void finish();
    }
  };
  const changeRemind = useCallback((next: ReminderDraft | null) => {
    setTouched(next);
    setUnfinished(false);
  }, []);

  return (
    <div
      ref={box}
      className="note-open field sheet @container flex flex-col gap-1.5 px-4 pt-3.5 pb-3"
      data-color={note.color}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) void flush();
      }}
    >
      <input
        ref={title}
        value={words.title}
        maxLength={200}
        onChange={(event) => words.setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            body.current?.focus();
          } else onKeyDown(event);
        }}
        aria-label={t('notes.titleLabel')}
        placeholder={t('notes.titleLabel')}
        className="text-ink placeholder:text-ink-3 min-w-0 bg-transparent text-[16px] font-semibold outline-none"
      />
      <Suspense
        fallback={
          // While the editor loads (a moment, once): the text as it is, not yet editable.
          <p className="text-ink-2 min-h-[5.5em] text-[13px] whitespace-pre-wrap">
            {withoutSecrets(words.body, note.secrets)}
          </p>
        }
      >
        <NoteBodyEditor
          initialText={before.body}
          onChange={words.setBody}
          onSubmit={() => void finish()}
          control={body}
          roomy={roomy}
          onToggleRoomy={() => setRoomy((value) => !value)}
          secrets={secrets && { noteId: note.id, ids: note.secrets, secrets, keep: words.forget }}
        />
      </Suspense>
      {remind && (
        <ReminderField draft={remind} onChange={changeRemind} now={now} onKeyDown={onKeyDown} />
      )}
      {unfinished && (
        <p role="alert" className="text-warning text-[12px]">
          {t('reminders.field.unfinished')}
        </p>
      )}
      <div className="border-line mt-0.5 flex items-center gap-0.5 border-t pt-2">
        {!remind && (
          <button
            type="button"
            title={t('reminders.field.add')}
            aria-label={t('reminders.field.add')}
            onClick={() => changeRemind(newDraft(now))}
            className={ACTION}
          >
            <Icon name="bell" size="sm" />
            <Label>{t('reminders.field.label')}</Label>
          </button>
        )}
        {onColor && (
          <DropdownMenu
            label={t('notes.menu.color')}
            title={t('notes.menu.color')}
            align="start"
            className={ACTION}
            items={NOTE_COLORS.map((color) => ({
              key: color,
              label: t(`notes.colors.${color}`),
              checked: note.color === color,
              swatch: `var(--sheet-${color})`,
              onSelect: () => onColor(color),
            }))}
          >
            <Icon name="palette" size="sm" />
            <Label>{t('notes.menu.color')}</Label>
          </DropdownMenu>
        )}
        {onMakeTasks && words.body.trim() && (
          <button
            type="button"
            title={t('notes.makeTasksTip')}
            aria-label={t('notes.makeTasks')}
            onClick={() => void makeTasks()}
            className={ACTION}
          >
            <Icon name="listChecks" size="sm" />
            <Label>{t('notes.makeTasks')}</Label>
          </button>
        )}
        {onPrivate && (
          <button
            type="button"
            aria-pressed={note.private}
            title={t('notes.private.tip')}
            aria-label={t('notes.private.label')}
            onClick={() => onPrivate(!note.private)}
            className={`${ACTION} aria-pressed:text-ink`}
          >
            <Icon name="lock" size="sm" />
            <Label>{t(note.private ? 'notes.private.on' : 'notes.private.start')}</Label>
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          title={t('notes.doneTip')}
          onClick={() => void finish()}
          className="bg-ink text-raised h-7 shrink-0 rounded-full px-4 text-[12px] font-semibold whitespace-nowrap"
        >
          {t('notes.done')}
        </button>
      </div>
    </div>
  );
}

const ACTION =
  'text-ink-2 hover:text-ink hover:bg-sunken aria-expanded:bg-sunken flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] whitespace-nowrap transition-colors';

/** The words of a button, where there is room for them; its name says them in any case. */
function Label({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="hidden @min-[400px]:inline">
      {children}
    </span>
  );
}
