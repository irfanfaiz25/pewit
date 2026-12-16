import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RemindersState } from '@/features/reminders/useReminders';
import type { DataApi } from '@/lib/ipc/data';
import type { LocalNow } from './due';
import { QuickAdd } from './QuickAdd';
import type { Todo } from '@/lib/ipc/data';
import { moveAfter } from './reorder';
import { TodoRow, type RowReorder } from './TodoRow';
import { TodoViews } from './TodoViews';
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
}

/** How long a moved todo plays its settle animation. */
const LANDED_MS = 260;

const plain = (_index: number, node: ReactNode) => node;

/** The todos of the active Space, the undo offer and the quick add line. Shared by both panels. */
export function TodoSection({ workspace, reminders, api, now, reveal = plain }: TodoSectionProps) {
  const { t } = useTranslation();
  const { todos, counts, lastDeleted } = workspace;
  const list = useRef<HTMLUListElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  // Said to screen readers after a move, since the row itself keeps its label.
  const [moved, setMoved] = useState('');

  // Only the Open list has the user's own order; the other views are sorted by date.
  const canReorder = workspace.view === 'open';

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
        if (!moveTo(todo, index + direction)) return;
        // The row is re-inserted by the move, which can drop its focus.
        requestAnimationFrame(() =>
          list.current?.querySelector<HTMLElement>(`[data-todo-title="${todo.id}"]`)?.focus(),
        );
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
    <>
      {reveal(
        1,
        <div className="flex items-end justify-between">
          <h2 className="font-serif text-[28px] leading-8 italic">{t('todos.title')}</h2>
          <span className="text-ink-2 pb-1 font-mono text-[11px]">
            {t('todos.openCount', { count: counts?.open ?? 0 })}
          </span>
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
        className="mt-3 flex min-h-0 flex-col gap-2 overflow-y-auto"
      >
        {todos.length === 0 && !workspace.loading ? (
          <li className="text-ink-2 px-1 py-3 text-[14px]">{t(`todos.empty.${workspace.view}`)}</li>
        ) : (
          todos.map((todo, index) => (
            <Fragment key={todo.id}>
              {reveal(
                2 + Math.min(index, 4),
                <TodoRow
                  todo={todo}
                  reminder={reminders.forTarget('todo', todo.id)}
                  now={now}
                  onToggle={(done) => workspace.setDone(todo, done)}
                  onDelete={() => workspace.remove(todo)}
                  onPostpone={(preset) => workspace.postpone(todo, preset)}
                  onFlag={(flag, on) => workspace.setFlag(todo, flag, on)}
                  onSave={async (fields, draft) =>
                    (await workspace.update(todo, fields)) &&
                    (await reminders.saveFor({ kind: 'todo', id: todo.id }, draft))
                  }
                  reorder={reorderFor(todo, index)}
                />,
              )}
            </Fragment>
          ))
        )}
      </ul>

      <div role="status" aria-live="polite" className="sr-only">
        {moved}
      </div>

      {lastDeleted && (
        <div
          role="status"
          className="bg-sunken text-ink-2 mt-2 flex items-center justify-between rounded-lg px-3 py-1.5 text-[12px]"
        >
          <span className="truncate">{t('todos.deleted', { title: lastDeleted.title })}</span>
          <button
            type="button"
            onClick={workspace.undoDelete}
            className="text-clay-text ml-3 shrink-0 font-semibold"
          >
            {t('todos.undo')}
          </button>
        </div>
      )}

      <div className="mt-auto pt-2">
        {reveal(
          7,
          <QuickAdd
            api={api}
            now={now}
            error={workspace.error ?? reminders.error}
            onSubmit={workspace.quickAdd}
            onReminder={reminders.quickAdd}
          />,
        )}
      </div>
    </>
  );
}
