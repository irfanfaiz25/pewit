import { useEffect, useRef, type MouseEvent } from 'react';
import { plainLine } from '@/lib/plainText';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { LinkedText, linkFromClick } from '@/components/ui/LinkedText';
import { linkLabel, linksIn } from '@/lib/linkify';
import { openWebLink } from '@/lib/openLink';
import { withoutSecrets } from './secrets/references';
import { isPopKey } from './NoteEditor';
import { NOTE_COLORS } from './noteColors';
import type { NoteSharing } from '@/features/share/noteSharing';
import { ShareMark } from '@/features/share/ShareMark';
import type { Note, NoteColor, Space } from '@/lib/ipc/data';

interface NoteRowProps {
  note: Note;
  /** Opens it to be written in. */
  onOpen: () => void;
  /** It was open until now: the keyboard comes back to it. */
  takeFocus?: boolean;
  onPin: (pinned: boolean) => void;
  onDelete: () => void;
  /** Turns the note into a doc. */
  onPromote: () => void;
  /** The Spaces, for "Move to…" (the note's own is left out). */
  spaces?: Space[];
  /** Moves the note to another Space. */
  onMoveTo?: (space: Space) => void;
  /** Gives the note a paper colour. */
  onColor?: (color: NoteColor) => void;
  /** Makes the note private, or stops that (D-199). */
  onPrivate?: (on: boolean) => void;
  /** Pops the note out into its own window, or brings that window to the front (D-071). */
  onPopOut?: () => void;
  /** Puts a popped note back in the list. */
  onPopIn?: () => void;
  /** The note's shared link and what to do with it; absent when sharing is off. */
  sharing?: NoteSharing;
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
  const lines = withoutSecrets(note.body, note.secrets).split('\n').map(plainLine).filter(Boolean);
  return (note.title ? lines : lines.slice(1)).slice(0, 4).join(' ');
}

/** What a note is called where it is listed: its title, or its first line. A private one never says a line of its text. */
export function nameOf(note: Note): string {
  return note.title || (note.private ? '' : firstLine(withoutSecrets(note.body, note.secrets)));
}

/**
 * One note as a sheet: a title and a short preview; a click opens it (`NoteEditor`).
 * A web address in it opens on ⌘-click, or from the link button by keyboard.
 */
export function NoteRow({
  note,
  onOpen,
  takeFocus = false,
  onPin,
  onDelete,
  onPromote,
  onColor,
  onPrivate,
  spaces = [],
  onMoveTo,
  onPopOut,
  onPopIn,
  sharing,
}: NoteRowProps) {
  const { t } = useTranslation();
  const sheet = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus) sheet.current?.focus({ preventScroll: true });
  }, [takeFocus]);

  const heading = nameOf(note) || t('notes.untitled');
  const preview = note.private ? '' : previewOf(note);
  const links = linksIn(note.title, note.private ? '' : note.body);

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
    onOpen();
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
    if (onPrivate) {
      items.push({
        key: 'private',
        label: t(note.private ? 'notes.private.stop' : 'notes.private.start'),
        onSelect: () => onPrivate(!note.private),
      });
    }
    // A private note has no link and becomes no doc.
    if (sharing && !note.private) {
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
    if (!note.private) {
      items.push({ key: 'promote', label: t('notes.promoteTip'), onSelect: onPromote });
    }
    items.push({
      key: 'delete',
      label: t('notes.deleteTip'),
      separatorBefore: true,
      onSelect: onDelete,
    });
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

  return (
    <div
      className="group sheet relative flex h-32 min-w-0 flex-col gap-1 p-3 pb-2"
      data-color={note.color}
    >
      <button
        ref={sheet}
        type="button"
        onClick={open}
        onKeyDown={(event) => {
          if (onPopOut && isPopKey(event)) {
            event.preventDefault();
            onPopOut();
          }
        }}
        aria-label={
          t(note.popped ? 'notes.showPopped' : 'notes.edit', { title: heading }) +
          (note.private ? `, ${t('notes.private.label')}` : '')
        }
        aria-keyshortcuts={onPopOut ? 'Meta+Shift+P' : undefined}
        className="flex min-h-0 w-full flex-1 flex-col text-left"
      >
        <span className="flex items-center gap-1.5 pr-6 text-[14px] leading-5 font-semibold">
          {note.private && <Icon name="lock" size="sm" className="text-ink-2 shrink-0" />}
          <span className="min-w-0 truncate">
            <LinkedText text={heading} />
          </span>
        </span>
        {note.private && (
          <span className="text-ink-2 mt-0.5 text-[12px] leading-[17px]">
            {t('notes.private.label')}
          </span>
        )}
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
    </div>
  );
}
