import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconButton } from '@/components/ui/IconButton';
import { errorMessageKey, type DataApi, type Todo, type TodoStep } from '@/lib/ipc/data';
import { useSteps } from './useSteps';

interface StepsEditorProps {
  api: DataApi;
  todo: Todo;
  /** Every step was just ticked and the todo is still open: offer to complete it. */
  onAllDone?: () => void;
  /** Turns steps into todos (with an undo); resolves true when it worked. */
  onToTasks?: (steps: TodoStep[]) => Promise<boolean>;
}

/** Focuses the title field of a step (or the add field) after a change of list. */
function focusStep(id: string | 'new') {
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(`[data-step-field="${id}"]`)?.focus(),
  );
}

/**
 * The checklist inside the todo editor. Each change is saved at once. Keys in a step's field:
 * Enter saves it and moves to the next (or to "Add a step"), Alt+Up/Down moves it, Backspace on an
 * empty field deletes it. Steps can also be dragged by their handle.
 */
export function StepsEditor({ api, todo, onAllDone, onToTasks }: StepsEditorProps) {
  const { t } = useTranslation();
  const state = useSteps(api, todo.id);
  const { steps } = state;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState('');
  const [dragging, setDragging] = useState<string | null>(null);
  const done = steps.filter((step) => step.doneAt !== null).length;

  const draftOf = (step: TodoStep) => drafts[step.id] ?? step.title;
  const clearDraft = (id: string) =>
    setDrafts((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
    );

  const commit = async (step: TodoStep) => {
    const title = draftOf(step);
    if (!title.trim()) {
      // An emptied step is put back as it was rather than saved empty.
      clearDraft(step.id);
      return;
    }
    if (await state.rename(step, title)) clearDraft(step.id);
  };

  const toggle = async (step: TodoStep, next: boolean) => {
    const allDone = await state.setDone(step, next);
    if (allDone && todo.doneAt === null) onAllDone?.();
  };

  const toTasks = async (chosen: TodoStep[]) => {
    if (!onToTasks || chosen.length === 0) return;
    if (await onToTasks(chosen)) state.reload();
  };

  const onStepKeyDown = (event: KeyboardEvent<HTMLInputElement>, step: TodoStep, index: number) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      // Leaving the field saves it (onBlur), so Enter only moves on.
      focusStep(steps[index + 1]?.id ?? 'new');
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      state.move(step, event.key === 'ArrowUp' ? -1 : 1);
      focusStep(step.id);
    } else if (event.key === 'Backspace' && draftOf(step) === '') {
      event.preventDefault();
      clearDraft(step.id);
      state.remove(step);
      focusStep(steps[index - 1]?.id ?? 'new');
    }
  };

  const onAddKeyDown = async (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    if (await state.add(adding)) setAdding('');
  };

  const onDrop = (event: DragEvent, target: TodoStep) => {
    event.preventDefault();
    if (dragging) state.moveTo(dragging, target.id);
    setDragging(null);
  };

  return (
    <section aria-label={t('steps.label')} className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <h4 className="text-ink-2 font-mono text-[11px]">
          {steps.length > 0
            ? t('steps.titleCount', { done, total: steps.length })
            : t('steps.title')}
        </h4>
        {onToTasks && steps.length > 1 && (
          <button
            type="button"
            onClick={() => void toTasks(steps)}
            className="text-ink-2 hover:text-ink text-[11px]"
          >
            {t('steps.allToTasks')}
          </button>
        )}
      </div>

      {steps.length > 0 && (
        <ul aria-label={t('steps.list', { title: todo.title })} className="flex flex-col">
          {steps.map((step, index) => (
            <li
              key={step.id}
              onDragOver={(event) => {
                if (dragging && dragging !== step.id) event.preventDefault();
              }}
              onDrop={(event) => onDrop(event, step)}
              className={`group flex items-center gap-1.5 rounded-md py-0.5 ${
                dragging === step.id ? 'opacity-50' : ''
              }`}
            >
              <span
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', step.id);
                  setDragging(step.id);
                }}
                onDragEnd={() => setDragging(null)}
                aria-hidden="true"
                title={t('steps.dragTip')}
                className="text-ink-3 cursor-grab font-mono text-[11px] leading-none select-none active:cursor-grabbing"
              >
                ⠿
              </span>
              <Checkbox
                label={step.title}
                checked={step.doneAt !== null}
                onChange={(next) => void toggle(step, next)}
              />
              <input
                value={draftOf(step)}
                maxLength={500}
                data-step-field={step.id}
                onChange={(event) =>
                  setDrafts((current) => ({ ...current, [step.id]: event.target.value }))
                }
                onBlur={() => void commit(step)}
                onKeyDown={(event) => onStepKeyDown(event, step, index)}
                aria-label={t('steps.field', { n: index + 1 })}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                className={`ring-inset min-w-0 flex-1 rounded-sm bg-transparent px-1 text-[13px] outline-none ${
                  step.doneAt !== null ? 'text-ink-3 line-through' : 'text-ink'
                }`}
              />
              {onToTasks && (
                <IconButton
                  icon="arrowRight"
                  size="sm"
                  label={t('steps.toTask', { title: step.title })}
                  tip={t('steps.toTaskTip')}
                  revealOnHover
                  onClick={() => void toTasks([step])}
                />
              )}
              <IconButton
                icon="close"
                size="sm"
                label={t('steps.delete', { title: step.title })}
                tip={t('steps.deleteTip')}
                revealOnHover
                onClick={() => state.remove(step)}
              />
            </li>
          ))}
        </ul>
      )}

      <input
        value={adding}
        maxLength={500}
        data-step-field="new"
        onChange={(event) => setAdding(event.target.value)}
        onKeyDown={(event) => void onAddKeyDown(event)}
        aria-label={t('steps.add')}
        placeholder={t('steps.addPlaceholder')}
        className="ring-inset placeholder:text-ink-3 text-ink rounded-sm bg-transparent py-0.5 pl-6 text-[13px] outline-none"
      />

      {state.lastDeleted && (
        <p role="status" className="text-ink-2 flex items-center gap-2 text-[11px]">
          <span className="truncate">{t('steps.deleted', { title: state.lastDeleted.title })}</span>
          <button type="button" onClick={state.undoDelete} className="text-clay-text font-semibold">
            {t('todos.undo')}
          </button>
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-warning font-mono text-[11px]">
          {t(errorMessageKey(state.error), { defaultValue: t('errors.unknown') })}
        </p>
      )}
    </section>
  );
}
