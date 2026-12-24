import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FindBar } from '@/components/ui/FindBar';
import { IconButton } from '@/components/ui/IconButton';
import type { Doc } from '@/lib/ipc/data';
import { errorMessageKey, type UiError } from '@/lib/ipc/data';
import type { DocExport } from './export/useDocExport';
import { RenderedMarkdown } from './render/RenderedMarkdown';
import { useReaderFind } from './useReaderFind';
import type { TaskToggle } from './useTaskToggle';

interface ReaderViewProps {
  doc: Doc | null;
  /** The text of the file; null while it is being read. */
  text: string | null;
  error: UiError | null;
  exporter: DocExport;
  /** Ticking tasks from the page (13F); without it the boxes are read-only. */
  tasks?: TaskToggle;
}

/**
 * The reading view of a doc: the rendered page, for reading, printing and saving as PDF. What is
 * shown went through the sanitizer; only the page itself is printed, not the toolbar.
 */
export function ReaderView({ doc, text, error, exporter, tasks }: ReaderViewProps) {
  const { t } = useTranslation();
  const canUndo = tasks?.canUndo ?? false;
  const undo = tasks?.undo;
  const page = useRef<HTMLDivElement>(null);
  const find = useReaderFind(page, text);

  // ⌘Z puts back the last tick made here, as in the editor.
  useEffect(() => {
    if (!canUndo || !undo) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'z' && event.metaKey && !event.shiftKey) {
        event.preventDefault();
        void undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canUndo, undo]);
  return (
    <main className="bg-paper text-ink flex h-full flex-col">
      <header className="no-print border-line flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-6 py-3">
        {/* As in the editor: the actions go on a second line when they leave the title less than 220px. */}
        <div className="min-w-0 flex-[1_1_220px]">
          <p className="truncate font-serif text-[18px] leading-normal font-semibold">
            {doc?.title ?? ''}
          </p>
          <p className="text-ink-2 font-mono text-[11px]">{t('export.reader.title')}</p>
        </div>
        {exporter.note && (
          <p
            role={exporter.note.kind === 'error' ? 'alert' : 'status'}
            className={`font-mono text-[11px] ${
              exporter.note.kind === 'error' ? 'text-warning' : 'text-ink-2'
            }`}
          >
            {exporter.note.kind === 'error'
              ? t(`export.errors.${exporter.note.key}`)
              : t(`export.notes.${exporter.note.key}`, { name: exporter.note.name })}
          </p>
        )}
        {tasks?.error && (
          <p role="alert" className="text-warning font-mono text-[11px]">
            {t(
              tasks.error.code === 'conflict'
                ? 'docs.tasks.conflict'
                : errorMessageKey(tasks.error),
              { defaultValue: t('errors.unknown') },
            )}
          </p>
        )}
        {canUndo && undo && (
          <button
            type="button"
            onClick={() => void undo()}
            aria-keyshortcuts="Meta+Z"
            title="⌘Z"
            className="text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium"
          >
            {t('docs.tasks.undo')}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2 whitespace-nowrap">
          <IconButton
            icon="search"
            label={t('find.label')}
            tip={`${t('find.label')} (⌘F)`}
            aria-keyshortcuts="Meta+F"
            disabled={text === null}
            onClick={find.show}
            className="disabled:opacity-40"
          />
          <button
            type="button"
            disabled={text === null}
            onClick={() => void exporter.copyRichText()}
            className="text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40"
          >
            {t('export.copyRichText')}
          </button>
          <button
            type="button"
            disabled={text === null}
            onClick={() => void exporter.print()}
            className="text-ink-2 hover:text-ink h-7 rounded-md px-2 text-[12px] font-medium disabled:opacity-40"
          >
            {t('export.reader.print')}
          </button>
          <button
            type="button"
            disabled={text === null}
            onClick={() => void exporter.exportPdf()}
            className="bg-clay text-on-clay h-7 rounded-md px-3 text-[12px] font-semibold disabled:opacity-40"
          >
            {t('export.reader.exportPdf')}
          </button>
        </div>
      </header>

      {find.open && (
        <FindBar
          query={find.query}
          onQuery={find.look}
          count={find.count}
          current={find.current}
          onStep={find.step}
          onClose={find.close}
          asked={find.asked}
        />
      )}

      <div ref={page} className="reading-scroll min-h-0 flex-1 overflow-auto">
        {error ? (
          <p role="alert" className="text-warning px-6 py-4">
            {t(errorMessageKey(error), { defaultValue: t('errors.unknown') })}
          </p>
        ) : text === null ? (
          <p className="text-ink-2 px-6 py-4">{t('export.reader.loading')}</p>
        ) : text.trim() === '' ? (
          <p className="text-ink-2 px-6 py-4">{t('export.reader.empty')}</p>
        ) : (
          <RenderedMarkdown
            text={text}
            className="reading"
            onToggleTask={tasks ? (index) => void tasks.toggle(index) : undefined}
          />
        )}
      </div>
    </main>
  );
}
