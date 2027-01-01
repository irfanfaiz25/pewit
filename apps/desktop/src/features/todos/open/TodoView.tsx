import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { Checkbox } from '@/components/ui/Checkbox';
import { Icon } from '@/components/ui/Icon';
import type { EditorControl } from '@/features/docs/editor/MarkdownEditor';
import { storeReminder } from '@/features/reminders/draft';
import {
  errorMessageKey,
  toUiError,
  type DataApi,
  type TodoSnapshot,
  type TodoStep,
} from '@/lib/ipc/data';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { LocalNow } from '../due';
import { StepsEditor, type StepsControl } from '../StepsEditor';
import { UndoLine } from '../UndoLine';
import type { Workspace } from '../useWorkspace';
import { DueButton } from './DueButton';
import { ReminderButton } from './ReminderButton';
import { RepeatButton } from './RepeatButton';
import { TitleField } from './TitleField';
import { useTodoDraft } from './useTodoDraft';

// The editor of notes is a chunk of its own, loaded the first time it is needed (D-070).
const NoteBodyEditor = lazy(() => import('@/features/notes/NoteBodyEditor'));

/** Where the person came from, and goes back to. */
export type TodoOrigin = 'todos' | 'home' | 'search' | 'back';

interface TodoViewProps {
  id: string;
  from: TodoOrigin;
  api: DataApi;
  now: LocalNow;
  workspace: Pick<Workspace, 'stepsToTasks' | 'offerEdit' | 'lastUndo' | 'undo' | 'spaces'>;
  /** The person is done with it: back to where they came from. */
  onClose: () => void;
}

/** A todo that takes the whole panel (D-198). */
export function TodoView(props: TodoViewProps) {
  const { id, api, from, onClose } = props;
  const [opened, setOpened] = useState<TodoSnapshot | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api
      .todosSnapshot(id)
      .then((snapshot) => {
        if (live) setOpened(snapshot);
      })
      .catch((failure: unknown) => {
        if (!live) return;
        const error = toUiError(failure);
        setProblem(error.code === 'not_found' ? 'todos.open.gone' : errorMessageKey(error));
      });
    return () => {
      live = false;
    };
  }, [api, id]);

  if (opened) return <OpenTodo {...props} opened={opened} />;
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-busy={problem === null}>
      <Waiting from={from} problem={problem} onClose={onClose} />
    </section>
  );
}

/** Before the todo is read (a moment), or when it cannot be. */
function Waiting({
  from,
  problem,
  onClose,
}: Pick<TodoViewProps, 'from' | 'onClose'> & { problem: string | null }) {
  const { t } = useTranslation();
  useEscapeLayer(onClose);
  return (
    <>
      <div className="flex h-8 shrink-0 items-center">
        <BackButton from={from} onClick={onClose} />
      </div>
      {problem && (
        <p role="alert" className="text-ink-2 py-3 text-[14px]">
          {t(problem, { defaultValue: t('errors.unknown') })}
        </p>
      )}
    </>
  );
}

function BackButton({ from, onClick }: { from: TodoOrigin; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-ink-2 hover:text-ink -ml-1 flex h-8 min-w-0 items-center gap-1 rounded-md px-1 text-[13px]"
    >
      <Icon name="chevronLeft" size="sm" className="shrink-0" />
      <span className="truncate">{t(`todos.open.from.${from}`)}</span>
    </button>
  );
}

function OpenTodo({
  from,
  api,
  now,
  workspace,
  onClose,
  opened,
}: TodoViewProps & { opened: TodoSnapshot }) {
  const { t } = useTranslation();
  const draft = useTodoDraft(api, opened);
  const { words, latest, settle, state, act, saveForSeries } = draft;
  const { todo } = latest;
  const done = todo.doneAt !== null;
  const steps = useRef<StepsControl>(null);
  const body = useRef<EditorControl>(null);
  const box = useRef<HTMLElement>(null);
  const seriesAnswer = useRef<HTMLButtonElement>(null);
  const left = useRef(false);
  const [asking, setAsking] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [roomy, setRoomy] = useState(false);
  /** An empty note is a button until it is asked for. */
  const [writing, setWriting] = useState(opened.todo.notes !== '');
  const showsNote = writing || words.notes !== '';

  const go = useCallback(() => {
    left.current = true;
    const { changed, gone, before } = state();
    if (changed && !gone) workspace.offerEdit(before);
  }, [state, workspace]);

  const finish = async (answer?: 'one' | 'series') => {
    if (left.current) return;
    const stepsSaved = (await steps.current?.settle()) ?? true;
    // What could not be saved keeps it open, with the reason.
    if (!(await settle()) || !(stepsSaved || state().gone)) return;
    if (answer === undefined && !asking && state().asksForSeries) {
      setAsking(true);
      return;
    }
    if (answer === 'series' && !(await saveForSeries())) return;
    if (left.current) return;
    go();
    onClose();
  };

  // Another tab, another Space, the search: the todo goes away without being asked, and what was typed counts for this one.
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      if (left.current) return;
      left.current = true;
      void settle().then((saved) => {
        const { changed, gone, before } = state();
        if (saved && changed && !gone) workspace.offerEdit(before);
      });
    };
  });
  useEffect(() => {
    left.current = false;
    return () => leave.current();
  }, []);

  useEscapeLayer(() => void finish(asking ? 'one' : undefined));
  // ⌘Enter closes it from any field, as in a note.
  const submit = useRef(() => {});
  useEffect(() => {
    submit.current = () => void finish();
  });
  useEffect(() => {
    const node = box.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      submit.current();
    };
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, []);
  // The usual answer takes the focus when the question shows.
  useEffect(() => {
    if (asking) seriesAnswer.current?.focus();
  }, [asking]);

  const undo = async () => {
    await steps.current?.settle();
    if (await draft.undo()) {
      setAsking(false);
      setAllDone(false);
    }
  };
  const setDone = (next: boolean) => {
    setAllDone(false);
    void act(() => api.todosSetDone(todo.id, next));
  };
  const toTasks = async (chosen: TodoStep[]) => {
    const made = await workspace.stepsToTasks(chosen);
    if (made) draft.forgetSteps(chosen.map((step) => step.id));
    return made;
  };

  const writeNote = () => {
    setWriting(true);
    // The editor comes with the next frames.
    const focus = (tries: number) =>
      requestAnimationFrame(() => {
        if (body.current) body.current.focus();
        else if (tries > 0) focus(tries - 1);
      });
    focus(60);
  };

  return (
    <section
      ref={box}
      aria-label={t('todos.open.label', { title: todo.title })}
      className="@container flex min-h-0 flex-1 flex-col"
    >
      <div className="mb-1 flex h-8 shrink-0 items-center gap-3">
        <BackButton from={from} onClick={() => void finish()} />
        <span className="flex-1" />
        <span
          role="status"
          className="text-ink-2 flex shrink-0 items-center gap-1.5 text-[12px] whitespace-nowrap"
        >
          {draft.changed ? (
            t('todos.open.saved')
          ) : (
            <span className="hidden @min-[320px]:inline">{t('todos.open.autosave')}</span>
          )}
        </span>
        {draft.changed && (
          <button
            type="button"
            onClick={() => void undo()}
            className="text-clay-text -ml-1.5 h-6 shrink-0 text-[12px] font-semibold"
          >
            {t('todos.undo')}
          </button>
        )}
        <button
          type="button"
          onClick={() => void finish()}
          className="bg-ink text-raised h-7 shrink-0 rounded-full px-4 text-[12px] font-semibold whitespace-nowrap"
        >
          {t('todos.open.close')}
        </button>
      </div>

      <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2 pt-1 pb-1">
        <div className="flex shrink-0 items-start gap-3">
          <span className="grid h-[27px] shrink-0 place-items-center">
            <Checkbox label={todo.title} checked={done} onChange={setDone} />
          </span>
          <TitleField
            title={words.title}
            done={done}
            onChange={draft.setTitle}
            onBlur={draft.rest}
            onEnter={() => void finish()}
          />
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 @min-[400px]:pl-[30px]">
          <DueButton api={api} due={words.due} now={now} done={done} onChange={draft.setDue} />
          {!done && (
            <>
              <ReminderButton
                reminder={latest.reminder}
                due={words.due}
                now={now}
                onChange={(next) =>
                  void act(() => storeReminder(api, { kind: 'todo', id: todo.id }, next))
                }
              />
              <RepeatButton
                rule={latest.series?.rule ?? null}
                date={words.due.date}
                today={now.date}
                onChange={(rule) => void act(() => api.todosSetRepeat(todo.id, rule))}
              />
            </>
          )}
        </div>

        {/* The handle of a step stands in the margin, so the boxes line up with the words above. */}
        <div className="shrink-0 @min-[400px]:pl-[15px]">
          <StepsEditor
            ref={steps}
            api={api}
            todo={todo}
            onAllDone={() => setAllDone(true)}
            onToTasks={toTasks}
          />
        </div>

        <div className="shrink-0 @min-[400px]:pl-[30px]">
          {showsNote ? (
            <div className="field bg-card rounded-xl px-3 pt-2 pb-1.5" onBlur={draft.rest}>
              <Suspense
                fallback={
                  <p className="text-ink-2 min-h-[5.5em] text-[13px] whitespace-pre-wrap">
                    {words.notes}
                  </p>
                }
              >
                <NoteBodyEditor
                  key={draft.version}
                  initialText={words.notes}
                  onChange={draft.setNotes}
                  onSubmit={() => void finish()}
                  control={body}
                  label={t('todos.edit.notes')}
                  placeholder={t('todos.open.note.placeholder')}
                  roomy={roomy}
                  onToggleRoomy={() => setRoomy((value) => !value)}
                />
              </Suspense>
            </div>
          ) : (
            <button
              type="button"
              onClick={writeNote}
              className="text-ink-2 hover:text-ink flex h-8 items-center gap-2 rounded-md text-[13px]"
            >
              <span aria-hidden="true" className="grid w-[18px] place-items-center">
                <Icon name="edit" size="sm" />
              </span>
              <span className="px-1">{t('todos.open.note.add')}</span>
            </button>
          )}
        </div>
      </div>

      {(draft.outside || draft.gone) && (
        <p role="status" className="text-ink-2 shrink-0 pt-2 text-[12px]">
          {t(draft.gone ? 'todos.open.gone' : 'todos.open.outside')}
        </p>
      )}
      {draft.error && (
        <p role="alert" className="text-warning shrink-0 pt-2 text-[12px]">
          {t(errorMessageKey(draft.error), { defaultValue: t('errors.unknown') })}
        </p>
      )}
      {allDone && !done && !asking && (
        <ActionLine actions={[{ label: t('steps.completeTask'), onSelect: () => setDone(true) }]}>
          {t('steps.allDone', { title: todo.title })}
        </ActionLine>
      )}
      {workspace.lastUndo?.kind === 'added' && <UndoLine workspace={workspace} />}
      {asking && (
        <div
          role="group"
          aria-label={t('todos.repeat.scope.question')}
          className="bg-card mt-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-xl px-3.5 py-2 text-[12px]"
        >
          <span className="text-ink-2 min-w-[160px] flex-1">
            {t('todos.repeat.scope.question')}
          </span>
          <button
            type="button"
            onClick={() => void finish('one')}
            className="text-ink hover:text-clay-text h-6 font-medium whitespace-nowrap"
          >
            {t('todos.repeat.scope.one')}
          </button>
          <button
            type="button"
            ref={seriesAnswer}
            onClick={() => void finish('series')}
            className="text-clay-text h-6 font-semibold whitespace-nowrap"
          >
            {t('todos.repeat.scope.series')}
          </button>
        </div>
      )}
    </section>
  );
}
