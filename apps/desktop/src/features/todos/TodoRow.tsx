import {
  useContext,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { FocusTodoContext } from '@/features/timer/focusContext';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  DropdownMenu,
  type DropdownItem,
  type DropdownMenuHandle,
} from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { LinkedText, linkFromClick } from '@/components/ui/LinkedText';
import { StrikeText } from '@/components/ui/StrikeText';
import type { ReminderDraft } from '@/features/reminders/draft';
import type {
  DataApi,
  Postpone,
  Reminder,
  SeriesBadge,
  Space,
  StepCount,
  Todo,
  TodoStep,
} from '@/lib/ipc/data';
import { linkLabel, linksIn } from '@/lib/linkify';
import { openWebLink } from '@/lib/openLink';
import { whenOf, type TodoLayout } from './agenda';
import { formatDue, type LocalNow } from './due';
import { TodoEditor, type TodoFields } from './TodoEditor';
import type { TodoFlag } from './useTodoActions';

/** How a row takes part in selecting many: ⌘-click or ⌘Enter adds it, ⇧-click selects a run. */
export interface RowSelection {
  selected: boolean;
  /** `range` is a ⇧-click (from the last picked row to this one). */
  onToggle: (range: boolean) => void;
}

/** What a row needs to be moved: by keyboard (Alt+Up, Alt+Down) or by dragging. */
export interface RowReorder {
  dragging: boolean;
  /** Where the dragged todo would land relative to this row, while the pointer is over it. */
  dropEdge: 'before' | 'after' | null;
  /** Just moved: plays a short settle animation. */
  landed: boolean;
  onKeyMove: (direction: -1 | 1) => void;
  onDragStart: () => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

interface TodoRowProps {
  todo: Todo;
  /** How the row stands in its list; `lines` unless given. */
  layout?: TodoLayout;
  /** The reminder of this todo, if it has one. */
  reminder?: Reminder;
  now: LocalNow;
  onToggle: (done: boolean) => void;
  onDelete: () => void;
  /**
   * Stars the todo, or marks it up next or blocked (the check-in reads those two, which a done
   * todo does not offer).
   */
  onFlag?: (flag: TodoFlag, on: boolean) => void;
  /** Makes a copy right under it. */
  onDuplicate?: () => void;
  /** Moves it to another Space; `spaces` are the Spaces it can go to. */
  onMoveTo?: (spaceId: string) => void;
  spaces?: readonly Space[];
  selection?: RowSelection;
  /** Pushes the todo to tomorrow or next Monday; absent for a todo that is done. */
  onPostpone?: (preset: Postpone) => void;
  /** Saves an edit and the reminder; resolves true when it was saved. */
  onSave: (fields: TodoFields, reminder: ReminderDraft | null) => Promise<boolean>;
  /** Absent when the list cannot be reordered (other views) or the todo is done. */
  reorder?: RowReorder;
  /** Ticked and total steps, shown as "2/3" when the todo has steps. */
  steps?: StepCount;
  /** Its place in a repeat series: "2 of 3", or a repeat mark (D-072). */
  repeat?: SeriesBadge;
  /** "Skip this one", for an open occurrence of a repeat series. */
  onSkip?: () => void;
  /** Lets the editor show and change the steps. */
  api?: DataApi;
  /** Every step was just ticked while the todo is open (offer to complete it). */
  onAllStepsDone?: () => void;
  /** Turns steps into todos, with an undo. */
  onStepsToTasks?: (steps: TodoStep[]) => Promise<boolean>;
}

/**
 * One todo: checkbox, title (a click opens it to edit) that gets struck through, due label, the
 * star, and a menu with everything else. Keys on the title: S star, ⌘D duplicate, M move,
 * ⌫ delete, ⌘Enter select, Alt+arrows reorder and postpone. A web address in the title opens on
 * ⌘-click; the menu's "Open link" reaches the ones in the title and the notes by keyboard.
 */
export function TodoRow({
  todo,
  layout = 'lines',
  reminder,
  now,
  onToggle,
  onDelete,
  onPostpone,
  onFlag,
  onDuplicate,
  onMoveTo,
  spaces = [],
  selection,
  onSave,
  reorder,
  steps,
  repeat,
  onSkip,
  api,
  onAllStepsDone,
  onStepsToTasks,
}: TodoRowProps) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  /**
   * The hover actions (star, move to tomorrow, the menu) are made the first time the pointer or
   * the focus reaches the row, and kept after that so an open menu is never taken away. They were
   * about half of a row's memory, and most rows of a long list are never touched (10J).
   */
  const [actionsMade, setActionsMade] = useState(false);
  const makeActions = () => {
    if (!actionsMade) setActionsMade(true);
  };
  const focus = useContext(FocusTodoContext);
  const menuRef = useRef<DropdownMenuHandle>(null);
  const done = todo.doneAt !== null;
  const inColumns = layout !== 'lines';
  const due = done || inColumns ? null : formatDue(todo.dueDate, todo.dueTime, now, i18n.language);
  const when = inColumns ? whenOf(todo, now, i18n.language) : null;
  /** "Move to today" is offered while the todo is open and not already due today. */
  const canToday = onPostpone !== undefined && !done && todo.dueDate !== now.date;
  const targets = spaces.filter((space) => space.id !== todo.spaceId);
  const links = linksIn(todo.title, todo.notes);

  const onTitleClick = (event: MouseEvent) => {
    // ⌘-click on a link opens it; anywhere else on the title it selects, as before.
    const link = linkFromClick(event);
    if (link) {
      event.preventDefault();
      void openWebLink(link);
      return;
    }
    if (selection && (event.metaKey || event.shiftKey)) {
      event.preventDefault();
      selection.onToggle(event.shiftKey);
      return;
    }
    setEditing(true);
  };

  const onTitleKeyDown = (event: KeyboardEvent) => {
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    if (selection && event.metaKey && event.key === 'Enter') {
      event.preventDefault();
      selection.onToggle(false);
      return;
    }
    if (onDuplicate && event.metaKey && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      onDuplicate();
      return;
    }
    if (plain && (event.key === 'Backspace' || event.key === 'Delete')) {
      event.preventDefault();
      onDelete();
      return;
    }
    if (plain && !event.shiftKey && onFlag && event.key.toLowerCase() === 's') {
      event.preventDefault();
      onFlag('starred', !todo.starred);
      return;
    }
    if (
      plain &&
      !event.shiftKey &&
      onMoveTo &&
      targets.length > 0 &&
      event.key.toLowerCase() === 'm'
    ) {
      event.preventDefault();
      menuRef.current?.open('move');
      return;
    }
    // Alt+Left: today (only when it is not already). Alt+Right: tomorrow. Alt+Shift+Right: next Monday.
    if (canToday && event.altKey && !event.shiftKey && event.key === 'ArrowLeft') {
      event.preventDefault();
      onPostpone('today');
      return;
    }
    if (onPostpone && event.altKey && event.key === 'ArrowRight') {
      event.preventDefault();
      onPostpone(event.shiftKey ? 'next_week' : 'tomorrow');
      return;
    }
    if (!reorder || !event.altKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      reorder.onKeyMove(event.key === 'ArrowUp' ? -1 : 1);
    }
  };

  const titleButton = (
    <button
      type="button"
      onClick={onTitleClick}
      onKeyDown={onTitleKeyDown}
      data-todo-title={todo.id}
      aria-keyshortcuts={
        [
          reorder && 'Alt+ArrowUp Alt+ArrowDown',
          onPostpone && 'Alt+ArrowRight Alt+Shift+ArrowRight',
          canToday && 'Alt+ArrowLeft',
          onFlag && 'S',
          onDuplicate && 'Meta+D',
          onMoveTo && targets.length > 0 && 'M',
          'Backspace',
          selection && 'Meta+Enter',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      aria-label={t('todos.edit.open', { title: todo.title })}
      title={t('todos.edit.openTip')}
      className="min-w-0 flex-[1_1_180px] truncate text-left text-[14px]"
    >
      <StrikeText done={done}>
        <LinkedText text={todo.title} />
      </StrikeText>
    </button>
  );
  const reminderLabel =
    !done && reminder
      ? formatDue(reminder.date, reminder.time, now, i18n.language)?.text
      : undefined;
  const sameMoment =
    reminder !== undefined && reminder.date === todo.dueDate && reminder.time === todo.dueTime;
  const stepsChip = steps && steps.total > 0 && (
    <span
      className={`flex shrink-0 items-center gap-1 text-[12px] tabular-nums ${
        steps.done === steps.total ? 'text-clay-text' : 'text-ink-2'
      }`}
    >
      <Icon name="listChecks" size="sm" />
      <span aria-hidden="true">
        {steps.done}/{steps.total}
      </span>
      <span className="sr-only">{t('steps.count', { done: steps.done, total: steps.total })}</span>
    </span>
  );
  const repeatText =
    repeat &&
    (repeat.index !== null && repeat.total !== null
      ? t('todos.repeat.badge', { index: repeat.index, total: repeat.total })
      : t('todos.repeat.badgeOpen'));
  const repeatChip = repeat && (
    <span
      title={repeatText || undefined}
      className="text-ink-2 flex shrink-0 items-center gap-1 text-[12px] tabular-nums"
    >
      <Icon name="repeat" size="sm" />
      {repeat.index !== null && repeat.total !== null && (
        <span aria-hidden="true">
          {repeat.index}/{repeat.total}
        </span>
      )}
      <span className="sr-only">{repeatText}</span>
    </span>
  );
  const reminderChip = reminderLabel && (
    <span
      title={t('reminders.on', { when: reminderLabel })}
      className="text-ink-2 flex shrink-0 items-center gap-1 text-[12px] tabular-nums"
    >
      <Icon name="bell" size="sm" />
      <span className="sr-only">{t('reminders.on', { when: reminderLabel })}</span>
      {/* The same moment as the due label: the bell alone says it. */}
      {sameMoment ? null : <span aria-hidden="true">{reminderLabel}</span>}
    </span>
  );
  const dueText = due && (
    <span
      className={`shrink-0 text-[12px] whitespace-nowrap tabular-nums ${
        due.overdue ? 'text-clay-text font-semibold' : 'text-ink-2'
      }`}
    >
      {due.text}
    </span>
  );

  const selected = selection?.selected ?? false;

  /** The star: in the row while it is on, among the hover actions while it is off. */
  function starButton() {
    return (
      <IconButton
        icon="star"
        size="sm"
        label={t(todo.starred ? 'todos.star.off' : 'todos.star.on', { title: todo.title })}
        tip={t('todos.star.tip')}
        pressed={todo.starred}
        aria-keyshortcuts="S"
        onClick={() => onFlag?.('starred', !todo.starred)}
      />
    );
  }

  function menuItems(): DropdownItem[] {
    const items: DropdownItem[] = [];
    if (onFlag) {
      items.push({
        key: 'star',
        label: t(todo.starred ? 'todos.menu.unstar' : 'todos.menu.star'),
        hint: 'S',
        keyshortcuts: 'S',
        onSelect: () => onFlag('starred', !todo.starred),
      });
      if (!done) {
        items.push(
          {
            key: 'upNext',
            label: t('todos.menu.upNext'),
            checked: todo.upNext,
            checkbox: true,
            onSelect: () => onFlag('upNext', !todo.upNext),
          },
          {
            key: 'blocked',
            label: t('todos.menu.blocked'),
            checked: todo.blocked,
            checkbox: true,
            onSelect: () => onFlag('blocked', !todo.blocked),
          },
        );
      }
    }
    if (focus && !done) {
      items.push({
        key: 'focus',
        label: t('todos.menu.focus'),
        separatorBefore: items.length > 0,
        onSelect: () => focus({ id: todo.id, title: todo.title }),
      });
    }
    if (onPostpone && canToday) {
      items.push({
        key: 'today',
        label: t('todos.menu.today'),
        hint: '⌥←',
        keyshortcuts: 'Alt+ArrowLeft',
        separatorBefore: items.length > 0,
        onSelect: () => onPostpone('today'),
      });
    }
    if (onPostpone && !done) {
      items.push({
        key: 'tomorrow',
        label: t('todos.menu.tomorrow'),
        hint: '⌥→',
        keyshortcuts: 'Alt+ArrowRight',
        separatorBefore: items.length > 0 && !canToday,
        onSelect: () => onPostpone('tomorrow'),
      });
    }
    if (onMoveTo && targets.length > 0) {
      items.push({
        key: 'move',
        label: t('todos.menu.move'),
        hint: 'M',
        keyshortcuts: 'M',
        separatorBefore: !(onPostpone && !done) && items.length > 0,
        items: targets.map((space) => ({
          key: space.id,
          label: space.name,
          onSelect: () => onMoveTo(space.id),
        })),
      });
    }
    if (onDuplicate) {
      items.push({
        key: 'duplicate',
        label: t('todos.menu.duplicate'),
        hint: '⌘D',
        keyshortcuts: 'Meta+D',
        onSelect: onDuplicate,
      });
    }
    const [firstLink] = links;
    if (firstLink !== undefined) {
      items.push(
        links.length === 1
          ? {
              key: 'openLink',
              label: t('todos.menu.openLink'),
              hint: linkLabel(firstLink, 24),
              onSelect: () => void openWebLink(firstLink),
            }
          : {
              key: 'openLink',
              label: t('todos.menu.openLinks'),
              items: links.map((url) => ({
                key: url,
                label: linkLabel(url),
                onSelect: () => void openWebLink(url),
              })),
            },
      );
    }
    const openOccurrence = todo.seriesId !== null && !done;
    if (onSkip && openOccurrence) {
      items.push({
        key: 'skip',
        label: t('todos.menu.skip'),
        separatorBefore: true,
        onSelect: onSkip,
      });
    }
    items.push({
      key: 'delete',
      // The open occurrence takes its series along; "Skip this one" is the way to drop just it.
      label: t(openOccurrence ? 'todos.menu.deleteSeries' : 'todos.menu.delete'),
      hint: '⌫',
      keyshortcuts: 'Backspace',
      separatorBefore: !(onSkip && openOccurrence),
      onSelect: onDelete,
    });
    return items;
  }

  if (editing) {
    return (
      <TodoEditor
        todo={todo}
        reminder={reminder ?? null}
        now={now}
        onCancel={() => setEditing(false)}
        api={api}
        onAllStepsDone={onAllStepsDone}
        onStepsToTasks={onStepsToTasks}
        onSave={async (fields, draft) => {
          const saved = await onSave(fields, draft);
          if (saved) setEditing(false);
          return saved;
        }}
      />
    );
  }

  return (
    <li
      draggable={reorder !== undefined}
      onDragStart={reorder?.onDragStart}
      onDragOver={reorder?.onDragOver}
      onDrop={reorder?.onDrop}
      onDragEnd={reorder?.onDragEnd}
      data-drop-edge={reorder?.dropEdge ?? undefined}
      data-landed={reorder?.landed ? '' : undefined}
      data-selected={selection?.selected ? '' : undefined}
      onPointerEnter={makeActions}
      onFocus={makeActions}
      className={`group relative flex min-h-10 shrink-0 items-center gap-3.5 rounded-lg px-2 transition-[opacity,transform] duration-150 ${
        selected ? 'bg-clay-soft' : 'focus-within:bg-card hover:bg-card'
      } ${
        reorder ? 'cursor-grab active:cursor-grabbing' : ''
      } ${done && !reorder?.dragging ? 'opacity-70' : ''} ${reorder?.dragging ? 'scale-[0.98] opacity-50' : ''} ${reorder?.landed ? 'row-landed' : ''}`}
    >
      {reorder?.dropEdge && (
        <span
          aria-hidden="true"
          className={`bg-clay pointer-events-none absolute right-2 left-2 h-0.5 rounded-full ${
            reorder.dropEdge === 'before' ? '-top-px' : '-bottom-px'
          }`}
        />
      )}
      {when && (
        <span
          title={
            when.text && when.state === 'done'
              ? t('todos.completedAt', { when: when.text })
              : undefined
          }
          className={`w-[116px] shrink-0 text-right whitespace-nowrap text-[12px] tabular-nums ${
            when.state === 'late' ? 'text-clay-text font-semibold' : 'text-ink-2'
          }`}
        >
          {when.text ?? t('todos.anytime')}
        </span>
      )}
      {when && layout === 'agenda' && (
        <span aria-hidden="true" className="tick-rail" data-state={when.state} />
      )}
      <Checkbox label={todo.title} checked={done} onChange={onToggle} />
      {selection?.selected && <span className="sr-only">{t('todos.select.selected')}</span>}
      {/*
       * The title keeps at least its basis (180px): when the labels leave less than that, they go on
       * a second line, at any panel width, instead of squeezing the title away (D-147).
       */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        {titleButton}
        {(dueText || stepsChip || repeatChip || reminderChip) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            {dueText}
            {stepsChip}
            {repeatChip}
            {reminderChip}
          </div>
        )}
      </div>
      {onFlag && !done && todo.upNext && (
        <IconButton
          icon="sun"
          size="sm"
          label={t('todos.flag.upNextOff', { title: todo.title })}
          pressed
          onClick={() => onFlag('upNext', false)}
        />
      )}
      {onFlag && !done && todo.blocked && (
        <IconButton
          icon="blocked"
          size="sm"
          label={t('todos.flag.blockedOff', { title: todo.title })}
          pressed
          onClick={() => onFlag('blocked', false)}
        />
      )}
      {onFlag && todo.starred && starButton()}
      {/*
       * The actions that only show on hover or focus are laid over the end of the row instead of
       * keeping room for themselves, so the due pill and the bell line up on every row.
       */}
      {actionsMade && (
        <div
          className={`pointer-events-none absolute inset-y-0 right-0 flex items-stretch rounded-r-lg opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100`}
        >
          <span
            aria-hidden="true"
            className={`w-6 bg-linear-to-r from-transparent ${selected ? 'to-clay-soft' : 'to-card'}`}
          />
          <div
            className={`flex items-center gap-1 rounded-r-lg pr-2 ${selected ? 'bg-clay-soft' : 'bg-card'}`}
          >
            {onFlag && !todo.starred && starButton()}
            {onPostpone && !done && (
              <IconButton
                icon="arrowRight"
                size="sm"
                label={t('todos.postpone.tomorrow', { title: todo.title })}
                tip={t('todos.postpone.tip')}
                onClick={() => onPostpone('tomorrow')}
              />
            )}
            <DropdownMenu
              label={t('todos.menu.label', { title: todo.title })}
              title={t('todos.menu.tip')}
              controlRef={menuRef}
              items={menuItems()}
              className="text-ink-2 hover:text-ink grid h-6 w-6 shrink-0 place-items-center rounded-md"
            >
              <Icon name="more" size="sm" />
            </DropdownMenu>
          </div>
        </div>
      )}
    </li>
  );
}
