import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/Checkbox';
import { KeyHint } from '@/components/ui/KeyHint';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useEscapeLayer } from '@/lib/escapeLayers';
import type { DataApi, NewTaskLine, PastePreview as Preview } from '@/lib/ipc/data';
import { usePanelSize } from '@/features/panel/panelSize';
import { formatDue, type LocalNow } from './due';
import { initialMode, plan, planSize, rowsOf, type PasteMode, type PasteRow } from './pastePlan';

const REPARSE_MS = 150;
const MODES: readonly PasteMode[] = ['tasks', 'one'];

interface PastePreviewProps {
  api: DataApi;
  preview: Preview;
  now: LocalNow;
  /** Makes the tasks; resolves true when they were saved (the card then closes). */
  onAdd: (tasks: NewTaskLine[]) => Promise<boolean>;
  /** Gives up the preview and puts the paste into the line as text, as before (Esc). */
  onCancel: () => void;
}

/**
 * What a pasted list would become, before anything is saved: one editable row a line, each with a
 * checkbox and the due quick add found, and a switch between "N tasks" and "1 task with N steps".
 * Enter adds them, Esc pastes the text as one line instead.
 */
export function PastePreview({ api, preview, now, onAdd, onCancel }: PastePreviewProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const [rows, setRows] = useState<PasteRow[]>(() => rowsOf(preview.lines));
  const [mode, setMode] = useState<PasteMode>(() => initialMode(rowsOf(preview.lines)));
  const [busy, setBusy] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEscapeLayer(onCancel);

  // Enter right after the paste adds the tasks.
  useEffect(() => addButton.current?.focus(), []);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const tasks = useMemo(() => plan(rows, mode), [rows, mode]);
  const size = planSize(tasks);
  const included = rows.filter((row) => row.included).length;

  const change = (key: string, patch: Partial<PasteRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  // An edited line is read again, so its date chip says what will be saved.
  const edit = (key: string, text: string) => {
    change(key, { text });
    const timer = timers.current.get(key);
    if (timer) clearTimeout(timer);
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key);
        api
          .todosParse(text)
          .then((parsed) => change(key, { dueDate: parsed.dueDate, dueTime: parsed.dueTime }))
          .catch(() => change(key, { dueDate: null, dueTime: null }));
      }, REPARSE_MS),
    );
  };

  const add = async () => {
    if (busy || tasks.length === 0) return;
    setBusy(true);
    const saved = await onAdd(tasks);
    // On success the card goes away; on failure it stays, with the error under quick add.
    if (!saved) setBusy(false);
  };

  const onRowKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void add();
    }
  };

  /** Rows that become a task (and so can have a due) rather than a step. */
  const firstIncluded = rows.find((row) => row.included)?.key;
  const isTask = (row: PasteRow) => (mode === 'one' ? row.key === firstIncluded : !row.step);

  return (
    <section
      aria-label={t('todos.paste.label')}
      className="bg-raised border-line flex min-h-0 flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold">
          {t('todos.paste.title', { count: rows.length })}
        </h3>
        <SegmentedControl
          label={t('todos.paste.modeLabel')}
          options={MODES}
          value={mode}
          onChange={setMode}
          renderOption={(option) =>
            option === 'tasks'
              ? t('todos.paste.asTasks', { count: plan(rows, 'tasks').length })
              : t('todos.paste.asOne', { count: Math.max(included - 1, 0) })
          }
        />
      </div>

      <ul aria-label={t('todos.paste.lines')} className="-mx-1 max-h-60 overflow-y-auto px-1">
        {rows.map((row, index) => {
          const due =
            isTask(row) && row.included
              ? formatDue(row.dueDate, row.dueTime, now, i18n.language)
              : null;
          return (
            <li
              key={row.key}
              className={`flex items-center gap-2 py-1 ${isTask(row) ? '' : 'pl-6'}`}
            >
              <Checkbox
                label={t('todos.paste.include', { line: row.text || index + 1 })}
                checked={row.included}
                onChange={(next) => change(row.key, { included: next })}
              />
              <input
                value={row.text}
                maxLength={1000}
                onChange={(event) => edit(row.key, event.target.value)}
                onKeyDown={onRowKeyDown}
                aria-label={t('todos.paste.line', { n: index + 1 })}
                className={`ring-inset min-w-0 flex-1 rounded-sm bg-transparent px-1 text-[13px] outline-none ${
                  row.included ? 'text-ink' : 'text-ink-3 line-through'
                }`}
              />
              {due && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] ${
                    due.overdue ? 'bg-clay-soft text-clay-text' : 'bg-sunken text-ink-2'
                  }`}
                >
                  {due.text}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {preview.truncated && (
        <p className="text-ink-2 font-mono text-[11px]">{t('todos.paste.truncated')}</p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          aria-keyshortcuts="Escape"
          className="text-ink-2 hover:text-ink flex h-8 items-center gap-1.5 rounded-md px-2 text-[12px]"
        >
          {t('todos.paste.asText')}
          {!narrow && <KeyHint>Esc</KeyHint>}
        </button>
        <button
          ref={addButton}
          type="button"
          disabled={busy || tasks.length === 0}
          onClick={() => void add()}
          className="bg-clay text-on-clay flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-semibold disabled:opacity-60"
        >
          {size.tasks === 1 && size.steps > 0
            ? t('todos.paste.addOne', { count: size.steps })
            : t('todos.paste.add', { count: size.tasks })}
          {!narrow && <KeyHint>↵</KeyHint>}
        </button>
      </div>
    </section>
  );
}
