import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { plainLine } from '@/lib/plainText';
import { useEscapeLayer } from '@/lib/escapeLayers';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { LinkedText, linkFromClick } from '@/components/ui/LinkedText';
import { linkLabel, linksIn } from '@/lib/linkify';
import { openWebLink } from '@/lib/openLink';
import { checklistOf } from './checklist';
import { NOTE_COLORS } from './noteColors';
import { ReminderField } from '@/features/reminders/ReminderField';
import type { NoteSharing } from '@/features/share/noteSharing';
import { ShareMark } from '@/features/share/ShareMark';
import { draftOf, isComplete, type ReminderDraft } from '@/features/reminders/draft';
import type { LocalNow } from '@/features/todos/due';
import type { Note, NoteColor, Reminder, Space } from '@/lib/ipc/data';
import type { EditorControl } from '@/features/docs/editor/MarkdownEditor';

// The Markdown editor is a chunk of its own, loaded the first time a note is opened (D-070).
const NoteBodyEditor = lazy(() => import('./NoteBodyEditor'));

interface NoteRowProps {
  note: Note;
  /** The reminder of this note, if it has one. */
  reminder?: Reminder;
  now: LocalNow;
  /** Saves the edit and the reminder (`null` = none); resolves true when it was saved. */
  onSave: (
    fields: { title: string; body: string },
    reminder: ReminderDraft | null,
  ) => Promise<boolean>;
  onPin: (pinned: boolean) => void;
  onDelete: () => void;
  /** Turns the note into a doc. */
  onPromote: () => void;
  /** Turns the selected text (or the whole note) into tasks; the note is saved first. */
  onMakeTasks?: (text: string) => void;
  /** The Spaces, for "Move to…" (the note's own is left out). */
  spaces?: Space[];
  /** Moves the note to another Space. */
  onMoveTo?: (space: Space) => void;
  /** Gives the note a paper colour. */
  onColor?: (color: NoteColor) => void;
  /** Pops the note out into its own window, or brings that window to the front (D-071). */
  onPopOut?: () => void;
  /** Puts a popped note back in the list. */
  onPopIn?: () => void;
  /** The note's shared link and what to do with it; absent when sharing is off. */
  sharing?: NoteSharing;
}

/** ⌘⇧P pops a note out (on its row, or while it is open to edit). */
function isPopKey(event: KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'p';
}

/** The first line with words in it, as plain text: for previews and notes that have no title. */
export function firstLine(text: string): string {
  for (const line of text.split('\n')) {
    const words = plainLine(line);
    if (words) return words;
  }
  return '';
}

/** What a sheet shows under its title: the lines after the one that is the heading, as plain text. */
function previewOf(note: Note): string {
  const lines = note.body.split('\n').map(plainLine).filter(Boolean);
  return (note.title ? lines : lines.slice(1)).slice(0, 4).join(' ');
}

/**
 * One note: a title and a short preview; a click opens it to edit, Cmd+Enter or leaving saves.
 * A web address in it opens on ⌘-click, or from the link button by keyboard.
 */
export function NoteRow({
  note,
  reminder,
  now,
  onSave,
  onPin,
  onDelete,
  onPromote,
  onMakeTasks,
  onColor,
  spaces = [],
  onMoveTo,
  onPopOut,
  onPopIn,
  sharing,
}: NoteRowProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [draft, setDraft] = useState<ReminderDraft | null>(null);
  const [roomy, setRoomy] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const bodyEditor = useRef<EditorControl>(null);

  // Opening a note puts the cursor in it.
  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  const heading = note.title || firstLine(note.body) || t('notes.untitled');
  const preview = previewOf(note);
  const links = linksIn(note.title, note.body);

  const open = (event: MouseEvent) => {
    const link = linkFromClick(event);
    if (link) {
      event.preventDefault();
      void openWebLink(link);
      return;
    }
    // A popped note is edited in its own window: bring that to the front instead.
    if (note.popped && onPopOut) {
      onPopOut();
      return;
    }
    setTitle(note.title);
    setBody(note.body);
    setDraft(reminder ? draftOf(reminder) : null);
    setRoomy(false);
    setEditing(true);
  };
  /** Saves the edit; resolves true when it was saved and the editor closed. */
  const finish = async () => {
    if (draft && !isComplete(draft)) return false;
    if (!(await onSave({ title, body }, draft))) return false;
    setEditing(false);
    return true;
  };

  // The selection of the body, or all of it; the note is saved first so nothing typed is lost.
  const makeTasks = async () => {
    if (!onMakeTasks) return;
    const selected = bodyEditor.current?.selectedText() ?? '';
    // Without a selection, a note's checklist ("- [ ]" lines) is taken, or else all of it.
    const source = selected.trim() ? selected : (checklistOf(body) ?? body);
    if (!source.trim()) return;
    if (await finish()) onMakeTasks(source);
  };
  // Esc leaves the editor even when the focus left its fields.
  useEscapeLayer(() => setEditing(false), editing);

  // The edit is saved first, so the window opens with what was typed.
  const popOutFromEditor = async () => {
    if (onPopOut && (await finish())) onPopOut();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (onPopOut && isPopKey(event)) {
      event.preventDefault();
      void popOutFromEditor();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setEditing(false);
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void finish();
    }
  };

  /** Colour, turn into a doc and delete: what the note offers besides the pin and links. */
  function menuItems(): DropdownItem[] {
    const items: DropdownItem[] = [];
    if (onColor) {
      items.push({
        key: 'color',
        label: t('notes.menu.color'),
        items: NOTE_COLORS.map((color) => ({
          key: color,
          label: t(`notes.colors.${color}`),
          checked: note.color === color,
          swatch: `var(--sheet-${color})`,
          onSelect: () => onColor(color),
        })),
      });
    }
    if (note.popped && onPopIn) {
      items.push({ key: 'popIn', label: t('notes.menu.popIn'), onSelect: onPopIn });
    } else if (onPopOut) {
      items.push({
        key: 'popOut',
        label: t('notes.menu.popOut'),
        hint: '⌘⇧P',
        keyshortcuts: 'Meta+Shift+P',
        onSelect: onPopOut,
      });
    }
    const targets = spaces.filter((space) => space.id !== note.spaceId);
    if (onMoveTo && targets.length > 0) {
      items.push({
        key: 'move',
        label: t('notes.menu.move'),
        items: targets.map((space) => ({
          key: space.id,
          label: space.name,
          onSelect: () => onMoveTo(space),
        })),
      });
    }
    if (sharing) {
      if (sharing.share?.state === 'active') {
        items.push(
          { key: 'shareCopy', label: t('share.copy'), onSelect: sharing.onCopy },
          { key: 'shareCopyText', label: t('share.copyText'), onSelect: sharing.onCopyText },
          { key: 'shareUpdate', label: t('share.update'), onSelect: sharing.onUpdate },
          { key: 'shareExtend', label: t('share.extend'), onSelect: sharing.onExtend },
          { key: 'shareRemove', label: t('share.remove'), onSelect: sharing.onRemove },
        );
      } else {
        items.push({ key: 'shareCreate', label: t('share.create'), onSelect: sharing.onCreate });
      }
    }
    items.push(
      { key: 'promote', label: t('notes.promoteTip'), onSelect: onPromote },
      { key: 'delete', label: t('notes.deleteTip'), separatorBefore: true, onSelect: onDelete },
    );
    return items;
  }

  /** Opens the note's link, or lists them when it has several; also the keyboard path to them. */
  function linkButton() {
    const [only] = links;
    if (links.length === 1 && only !== undefined) {
      return (
        <IconButton
          icon="link"
          size="sm"
          label={`${t('notes.links.tip')}: ${linkLabel(only)}`}
          tip={t('notes.links.tip')}
          revealOnHover
          onClick={() => void openWebLink(only)}
        />
      );
    }
    return (
      <DropdownMenu
        label={t('notes.links.label', { title: heading })}
        title={t('notes.links.tip')}
        align="end"
        items={links.map((url) => ({
          key: url,
          label: linkLabel(url),
          onSelect: () => void openWebLink(url),
        }))}
        className="text-ink-2 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
      >
        <Icon name="link" size="sm" />
      </DropdownMenu>
    );
  }

  if (editing) {
    return (
      <li className="field sheet col-span-full flex flex-col gap-1.5 p-3.5" data-color={note.color}>
        <input
          ref={titleInput}
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t('notes.titleLabel')}
          placeholder={t('notes.titleLabel')}
          className="text-ink placeholder:text-ink-3 bg-transparent text-[14px] font-semibold outline-none"
        />
        <Suspense
          fallback={
            // While the editor loads (a moment, once): the text as it is, not yet editable.
            <p className="text-ink-2 min-h-[5.5em] text-[13px] whitespace-pre-wrap">{body}</p>
          }
        >
          <NoteBodyEditor
            initialText={body}
            onChange={setBody}
            onSubmit={() => void finish()}
            control={bodyEditor}
            roomy={roomy}
            onToggleRoomy={() => setRoomy((value) => !value)}
          />
        </Suspense>
        <ReminderField draft={draft} onChange={setDraft} now={now} onKeyDown={onKeyDown} />
        <div className="flex items-center justify-between">
          <span className="text-ink-3 font-mono text-[10px]">{t('notes.saveHint')}</span>
          <div className="flex items-center gap-3">
            {onMakeTasks && body.trim() && (
              <button
                type="button"
                onClick={() => void makeTasks()}
                title={t('notes.makeTasksTip')}
                className="text-ink-2 hover:text-ink text-[12px]"
              >
                {t('notes.makeTasks')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void finish()}
              className="text-clay-text text-[12px] font-semibold"
            >
              {t('notes.done')}
            </button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li
      className="group sheet relative flex h-32 min-w-0 flex-col gap-1 p-3 pb-2"
      data-color={note.color}
    >
      <button
        type="button"
        onClick={open}
        onKeyDown={(event) => {
          if (onPopOut && isPopKey(event)) {
            event.preventDefault();
            onPopOut();
          }
        }}
        aria-label={t(note.popped ? 'notes.showPopped' : 'notes.edit', { title: heading })}
        aria-keyshortcuts={onPopOut ? 'Meta+Shift+P' : undefined}
        className="flex min-h-0 w-full flex-1 flex-col text-left"
      >
        <span className="block truncate pr-6 text-[14px] leading-5 font-semibold">
          <LinkedText text={heading} />
        </span>
        {preview && (
          <span className="text-ink-2 mt-0.5 line-clamp-3 text-[12px] leading-[17px]">
            <LinkedText text={preview} />
          </span>
        )}
      </button>
      <div className="flex h-6 shrink-0 items-center gap-1">
        <span className="min-w-0 flex-1">
          {sharing?.share && <ShareMark share={sharing.share} onUpdate={sharing.onUpdate} />}
        </span>
        {note.popped && <Icon name="popOut" size="sm" />}
        {links.length > 0 && linkButton()}
        <IconButton
          className="absolute top-2 right-2"
          icon="pin"
          size="sm"
          label={t(note.pinned ? 'notes.unpin' : 'notes.pin', { title: heading })}
          tip={t(note.pinned ? 'notes.unpinTip' : 'notes.pinTip')}
          pressed={note.pinned}
          revealOnHover={!note.pinned}
          onClick={() => onPin(!note.pinned)}
        />
        <DropdownMenu
          label={t('notes.menu.label', { title: heading })}
          title={t('notes.menu.tip')}
          align="end"
          items={menuItems()}
          className="text-ink-2 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
        >
          <Icon name="more" size="sm" />
        </DropdownMenu>
      </div>
    </li>
  );
}
