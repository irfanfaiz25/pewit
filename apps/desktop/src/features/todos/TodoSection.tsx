import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { UNDO_MS } from '@/features/data/undo';
import type { RemindersState } from '@/features/reminders/useReminders';
import { ShareMenu } from '@/features/share/ShareMenu';
import type { SharesControl } from '@/features/share/useShares';
import type { DataApi } from '@/lib/ipc/data';
import type { LocalNow } from './due';
import { QuickAdd } from './QuickAdd';
import type { Todo } from '@/lib/ipc/data';
import { useEscapeLayer } from '@/lib/escapeLayers';
import { MoreRows } from './MoreRows';
import { usePagedList } from './pagedList';
import { moveAfter } from './reorder';
import { SelectionBar } from './SelectionBar';
import { SortMenu } from './SortMenu';
import { TodoRow, type RowReorder, type RowSelection } from './TodoRow';
import { TodoViews } from './TodoViews';
import type { BulkChange, TodoUndo } from './useTodoActions';
import { canHideDone } from './todoListing';
import type { Workspace } from './useWorkspace';

interface TodoSectionProps {
  workspace: Workspace;
  reminders: RemindersState;
  api: DataApi;
  now: LocalNow;
  /**
   * Lets a panel animate each part in (`index` is its place in the stagger). The default shows the
   * part as it is.
   */
  reveal?: (index: number, node: ReactNode) => ReactNode;
  /** Text sent from a note or a scan to make tasks from; previewed in quick add. */
  incoming?: string | null;
  onIncomingTaken?: () => void;
  /** The links to shared items; "Share list…" for the Space's todos shows only when this is given (13E). */
  shares?: SharesControl;
}

/** How long a moved todo plays its settle animation. */
const LANDED_MS = 260;

const plain = (_index: number, node: ReactNode) => node;

/** Focuses the title of a todo once the list has re-rendered. */
function focusTitle(list: HTMLUListElement | null, id: string) {
  requestAnimationFrame(() =>
    list?.querySelector<HTMLElement>(`[data-todo-title="${id}"]`)?.focus(),
  );
}

/** The todos of the active Space, the undo offer and the quick add line. Shared by both panels. */
export function TodoSection({
  workspace,
  reminders,
  api,
  now,
  reveal = plain,
  incoming,
  onIncomingTaken,
  shares,
}: TodoSectionProps) {
  const { t } = useTranslation();
  const { todos, counts, lastUndo } = workspace;
  const list = useRef<HTMLUListElement>(null);
  // A long list mounts its rows a page at a time (10J, docs/PERFORMANCE.md).
  const paged = usePagedList(
    todos.length,
    `${workspace.activeSpace?.id ?? ''}/${workspace.view}/${workspace.sort}/${workspace.starredOnly}`,
  );
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  // Where a ⇧-click run starts: the row picked last.
  const anchor = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  // Said to screen readers after a move, since the row itself keeps its label.
  const [moved, setMoved] = useState('');
  // Every step of this todo was just ticked: offer to complete it too (a toast, no dialog).
  const [completeOffer, setCompleteOffer] = useState<Todo | null>(null);
  useEffect(() => {
    if (!completeOffer) return;
    const timer = setTimeout(() => setCompleteOffer(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [completeOffer]);

  // Only the Open list has the user's own order, and only while it is shown in that order.
  const canReorder =
    workspace.view === 'open' && workspace.sort === 'manual' && !workspace.starredOnly;

  // A selection only holds todos that are on screen (a reload or a view change drops the rest).
  const selected = todos.filter((todo) => selectedIds.has(todo.id));
  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    anchor.current = null;
  }, []);
  useEscapeLayer(clearSelection, selected.length > 0);

  const selectionFor = (todo: Todo, index: number): RowSelection => ({
    selected: selectedIds.has(todo.id),
    onToggle: (range) => {
      const from =
        range && anchor.current ? todos.findIndex((item) => item.id === anchor.current) : -1;
      setSelectedIds((current) => {
        const next = new Set(current);
        if (from >= 0) {
          const [start, end] = from < index ? [from, index] : [index, from];
          for (const item of todos.slice(start, end + 1)) next.add(item.id);
        } else if (next.has(todo.id)) {
          next.delete(todo.id);
        } else {
          next.add(todo.id);
        }
        return next;
      });
      anchor.current = todo.id;
    },
  });

  // ⌘A selects every todo on screen, from any row (the quick add line keeps its own ⌘A). A
  // listener, because the list itself is not interactive; the keys come from its rows.
  const allIds = todos.map((todo) => todo.id).join(' ');
  useEffect(() => {
    const element = list.current;
    if (!element || allIds === '') return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!event.metaKey || event.key.toLowerCase() !== 'a') return;
      event.preventDefault();
      setSelectedIds(new Set(allIds.split(' ')));
    };
    element.addEventListener('keydown', onKeyDown);
    return () => element.removeEventListener('keydown', onKeyDown);
  }, [allIds]);

  // ⌘⇧H shows or hides the completed todos of this view, wherever the focus is in the panel.
  const { doneHidden, setDoneHidden, view } = workspace;
  useEffect(() => {
    if (!canHideDone(view)) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!event.metaKey || !event.shiftKey || event.key.toLowerCase() !== 'h') return;
      event.preventDefault();
      setDoneHidden(!doneHidden);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, doneHidden, setDoneHidden]);

  const applyToSelection = (change: BulkChange) => {
    const targets = selected;
    clearSelection();
    void workspace.bulk(targets, change);
  };

  const removeAndFocusNext = (todo: Todo, index: number) => {
    const next = todos[index + 1] ?? todos[index - 1];
    workspace.remove(todo);
    if (next) focusTitle(list.current, next.id);
  };

  const undoText = (undo: TodoUndo) => {
    const space = workspace.spaces.find((item) => item.id === undo.spaceId)?.name ?? '';
    return undo.count === 1
      ? t(`todos.undoable.${undo.kind}`, { title: undo.title, space })
      : t(`todos.undoable.${undo.kind}Many`, { count: undo.count, space });
  };

  const moveTo = useCallback(
    (todo: Todo, toIndex: number) => {
      const after = moveAfter(todos, todo.id, toIndex);
      if (after === undefined) return false;
      workspace.move(todo, after);
      setLandedId(todo.id);
      setMoved(t('todos.moved', { title: todo.title, position: toIndex + 1, total: todos.length }));
      return true;
    },
    [todos, workspace, t],
  );

  // The settle animation is short; clear it so the same todo can land again.
  useEffect(() => {
    if (landedId === null) return;
    const timer = setTimeout(() => setLandedId(null), LANDED_MS);
    return () => clearTimeout(timer);
  }, [landedId]);

  const endDrag = () => {
    setDraggingId(null);
    setOverId(null);
  };

  const reorderFor = (todo: Todo, index: number): RowReorder | undefined => {
    if (!canReorder || todo.doneAt !== null) return undefined;
    const draggingIndex = todos.findIndex((item) => item.id === draggingId);
    const isTarget = draggingId !== null && overId === todo.id && draggingId !== todo.id;
    return {
      dragging: draggingId === todo.id,
      dropEdge: isTarget ? (draggingIndex < index ? 'after' : 'before') : null,
      landed: landedId === todo.id,
      onKeyMove: (direction) => {
        // Moving past the last mounted row mounts the next page, so the row stays in sight.
        paged.reach(index + direction);
        if (!moveTo(todo, index + direction)) return;
        // The row is re-inserted by the move, which can drop its focus.
        focusTitle(list.current, todo.id);
      },
      onDragStart: () => setDraggingId(todo.id),
      onDragOver: (event) => {
        if (draggingId === null) return;
        event.preventDefault();
        if (overId !== todo.id) setOverId(todo.id);
      },
      onDrop: () => {
        const dragged = todos.find((item) => item.id === draggingId);
        endDrag();
        if (dragged && dragged.id !== todo.id) moveTo(dragged, index);
      },
      onDragEnd: endDrag,
    };
  };

  return (
    <div className="contents">
      {reveal(
        1,
        <div className="flex items-end justify-between gap-3">
          <h2 className="shrink-0 font-serif text-[28px] leading-8 italic">{t('todos.title')}</h2>
          <div className="flex min-w-0 items-center gap-1 pb-0.5">
            <span className="text-ink-2 shrink-0 font-mono text-[11px]">
              {t('todos.openCount', { count: counts?.open ?? 0 })}
            </span>
            <SortMenu
              sort={workspace.sort}
              starredOnly={workspace.starredOnly}
              onSort={workspace.setSort}
              onStarredOnly={workspace.setStarredOnly}
              showDone={canHideDone(workspace.view) ? !workspace.doneHidden : undefined}
              onShowDone={(show) => workspace.setDoneHidden(!show)}
            />
            {shares && workspace.activeSpace && (
              <ShareMenu
                kind="todos"
                itemId={workspace.activeSpace.id}
                title={workspace.activeSpace.name}
                shares={shares}
                createLabel={t('share.list.create')}
              />
            )}
          </div>
        </div>,
      )}

      <div className="mt-2">
        <TodoViews view={workspace.view} counts={counts} onChange={workspace.selectView} />
      </div>

      {(workspace.view === 'open' || workspace.view === 'today') && (counts?.overdue ?? 0) > 0 && (
        <div className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]">
          <span>{t('todos.overdue.offer', { count: counts?.overdue ?? 0 })}</span>
          <button
            type="button"
            onClick={() =>
              void workspace
                .carryOver()
                .then((count) => setMoved(t('todos.overdue.done', { count })))
            }
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('todos.overdue.action')}
          </button>
        </div>
      )}

      <ul
        ref={list}
        aria-label={t('todos.title')}
        className="-mx-1 mt-3 flex min-h-0 flex-col gap-2 overflow-y-auto px-1"
      >
        {todos.length === 0 && !workspace.loading ? (
          <li className="text-ink-2 px-1 py-3 text-[14px]">
            {workspace.starredOnly
              ? t('todos.empty.starred')
              : workspace.doneHidden && workspace.completedCount > 0
                ? t('todos.empty.allDone')
                : t(`todos.empty.${workspace.view}`)}
          </li>
        ) : (
          todos.slice(0, paged.shown).map((todo, index) => (
            <Fragment key={todo.id}>
              {reveal(
                2 + Math.min(index, 4),
                <TodoRow
                  todo={todo}
                  reminder={reminders.forTarget('todo', todo.id)}
                  now={now}
                  onToggle={(done) => workspace.setDone(todo, done)}
                  onDelete={() => removeAndFocusNext(todo, index)}
                  onPostpone={(preset) => workspace.postpone(todo, preset)}
                  onFlag={(flag, on) => workspace.setFlag(todo, flag, on)}
                  onDuplicate={() =>
                    void workspace.duplicate(todo).then((copy) => {
                      if (copy) focusTitle(list.current, copy.id);
                    })
                  }
                  spaces={workspace.spaces}
                  onMoveTo={(spaceId) => void workspace.bulk([todo], { kind: 'move', spaceId })}
                  selection={selectionFor(todo, index)}
                  onSave={async (fields, draft) =>
                    (await workspace.update(todo, fields)) &&
                    (await reminders.saveFor({ kind: 'todo', id: todo.id }, draft))
                  }
                  reorder={reorderFor(todo, index)}
                  steps={workspace.stepCounts.get(todo.id)}
                  repeat={workspace.repeatBadges.get(todo.id)}
                  onSkip={() => workspace.skip(todo)}
                  api={api}
                  onAllStepsDone={() => setCompleteOffer(todo)}
                  onStepsToTasks={workspace.stepsToTasks}
                />,
              )}
            </Fragment>
          ))
        )}
        {paged.remaining > 0 && (
          <li>
            <MoreRows
              count={paged.remaining}
              onMore={paged.more}
              label={t('todos.more', { count: paged.remaining })}
            />
          </li>
        )}
      </ul>

      {workspace.doneHidden && workspace.completedCount > 0 && (
        <button
          type="button"
          onClick={() => workspace.setDoneHidden(false)}
          aria-keyshortcuts="Meta+Shift+H"
          className="text-ink-2 hover:text-ink mt-2 self-start px-1 font-mono text-[11px]"
        >
          {t('todos.hiddenDone', { count: workspace.completedCount })}
        </button>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {moved}
      </div>

      {completeOffer && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">{t('steps.allDone', { title: completeOffer.title })}</span>
          <button
            type="button"
            onClick={() => {
              workspace.setDone(completeOffer, true);
              setCompleteOffer(null);
            }}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('steps.completeTask')}
          </button>
        </div>
      )}

      {lastUndo && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">{undoText(lastUndo)}</span>
          <button
            type="button"
            onClick={workspace.undo}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('todos.undo')}
          </button>
        </div>
      )}

      <div className="shrink-0 pt-2">
        {selected.length > 0 ? (
          <SelectionBar
            selected={selected}
            spaces={workspace.spaces}
            onChange={applyToSelection}
            onClear={clearSelection}
          />
        ) : (
          reveal(
            7,
            <QuickAdd
              api={api}
              now={now}
              error={workspace.error ?? reminders.error}
              onSubmit={workspace.quickAdd}
              onReminder={reminders.quickAdd}
              onAddMany={workspace.addMany}
              incoming={incoming}
              onIncomingTaken={onIncomingTaken}
            />,
          )
        )}
      </div>
    </div>
  );
}
