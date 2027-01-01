import { useImperativeHandle, useState, type DragEvent, type KeyboardEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { errorMessageKey, type DataApi, type Todo, type TodoStep } from '@/lib/ipc/data';
import { useSteps } from './useSteps';
import { NEW_STEP, useStepWords } from './useStepWords';

/** Lets the open todo save what is still in a field of its steps. */
export interface StepsControl {
  /** False when something could not be saved. */
  settle: () => Promise<boolean>;
}

interface StepsEditorProps {
  api: DataApi;
  todo: Todo;
  /** Every step was just ticked and the todo is still open: offer to complete it. */
  onAllDone?: () => void;
  /** Turns steps into todos (with an undo); resolves true when it worked. */
  onToTasks?: (steps: TodoStep[]) => Promise<boolean>;
  ref?: Ref<StepsControl>;
}

/** Focuses the title field of a step (or the add field) after a change of list. */
function focusStep(id: string) {
  requestAnimationFrame(() =>
    document.querySelector<HTMLInputElement>(`[data-step-field="${id}"]`)?.focus(),
  );
}

/**
 * The checklist of the open todo. Each change is saved by itself (`useStepWords`). Keys in a step's field:
 * Enter saves it and moves to the next (or to "Add a step"), Alt+Up/Down moves it, Backspace on an
 * empty field deletes it. Steps can also be dragged by their handle.
 */
export function StepsEditor({ api, todo, onAllDone, onToTasks, ref }: StepsEditorProps) {
  const { t } = useTranslation();
  const state = useSteps(api, todo.id);
  const words = useStepWords(state);
  useImperativeHandle(ref, () => ({ settle: words.settle }), [words.settle]);
  // A step that is still being written in the line below is not a row yet.
  const steps = state.steps.filter((step) => step.id !== words.unfinished);
  const [dragging, setDragging] = useState<string | null>(null);
  const done = steps.filter((step) => step.doneAt !== null).length;
  const draftOf = (step: TodoStep) => words.draft(step.id) ?? step.title;

  const toggle = async (step: TodoStep, next: boolean) => {
    const allDone = await state.setDone(step, next);
    if (allDone && todo.doneAt === null) onAllDone?.();
  };

  const remove = (step: TodoStep) => {
    words.forget(step.id);
    state.remove(step);
  };

  const toTasks = async (chosen: TodoStep[]) => {
    if (!onToTasks || chosen.length === 0) return;
    // A task gets the words that are in the field, not the ones before.
    if (!(await words.settle())) return;
    if (await onToTasks(chosen)) state.reload();
  };

  const onStepKeyDown = (event: KeyboardEvent<HTMLInputElement>, step: TodoStep, index: number) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      // Leaving the field saves it (onBlur), so Enter only moves on.
      focusStep(steps[index + 1]?.id ?? NEW_STEP);
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      state.move(step, event.key === 'ArrowUp' ? -1 : 1);
      focusStep(step.id);
    } else if (event.key === 'Backspace' && draftOf(step) === '') {
      event.preventDefault();
      remove(step);
      focusStep(steps[index - 1]?.id ?? NEW_STEP);
    }
  };

  const onAddKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) {
      return;
    }
    event.preventDefault();
    void words.commit(NEW_STEP);
  };

  const onDrop = (event: DragEvent, target: TodoStep) => {
    event.preventDefault();
    if (dragging) state.moveTo(dragging, target.id);
    setDragging(null);
  };

  return (
    <section aria-label={t('steps.label')} className="flex flex-col">
      <div
        className={steps.length > 0 ? 'flex min-h-6 items-center justify-between gap-3' : 'sr-only'}
      >
        <h4 className="text-ink-2 text-[12px] tabular-nums">
          {steps.length > 0
            ? t('steps.titleCount', { done, total: steps.length })
            : t('steps.title')}
        </h4>
        {onToTasks && steps.length > 1 && (
          <button
            type="button"
            onClick={() => void toTasks(steps)}
            className="text-ink-2 hover:text-ink shrink-0 text-[12px]"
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
              className={`group flex min-h-8 items-center gap-2 rounded-md ${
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
                className="text-ink-3 cursor-grab w-[7px] font-mono text-[11px] leading-none select-none active:cursor-grabbing"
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
                onChange={(event) => words.type(step.id, event.target.value)}
                onBlur={() => void words.commit(step.id)}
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
                onClick={() => remove(step)}
              />
            </li>
          ))}
        </ul>
      )}

      <div className="flex min-h-8 items-center gap-2 pl-[15px]">
        <span aria-hidden="true" className="text-ink-2 grid w-[18px] shrink-0 place-items-center">
          <Icon name="plus" size="sm" />
        </span>
        <input
          value={words.draft(NEW_STEP) ?? ''}
          maxLength={500}
          data-step-field={NEW_STEP}
          onChange={(event) => words.type(NEW_STEP, event.target.value)}
          onBlur={() => void words.commit(NEW_STEP)}
          onKeyDown={onAddKeyDown}
          aria-label={t('steps.add')}
          placeholder={t('steps.addPlaceholder')}
          className="ring-inset placeholder:text-ink-2 text-ink min-w-0 flex-1 rounded-sm bg-transparent px-1 text-[13px] outline-none"
        />
      </div>

      {state.lastDeleted && (
        <p role="status" className="text-ink-2 flex items-center gap-2 text-[12px]">
          <span className="truncate">{t('steps.deleted', { title: state.lastDeleted.title })}</span>
          <button type="button" onClick={state.undoDelete} className="text-clay-text font-semibold">
            {t('todos.undo')}
          </button>
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-warning text-[12px]">
          {t(errorMessageKey(state.error), { defaultValue: t('errors.unknown') })}
        </p>
      )}
    </section>
  );
}
