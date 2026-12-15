import { useTranslation } from 'react-i18next';
import type { Doc } from '@/lib/ipc/data';
import { errorMessageKey, type UiError } from '@/lib/ipc/data';
import type { DocExport } from './export/useDocExport';
import { RenderedMarkdown } from './render/RenderedMarkdown';

interface ReaderViewProps {
  doc: Doc | null;
  /** The text of the file; null while it is being read. */
  text: string | null;
  error: UiError | null;
  exporter: DocExport;
}

/**
 * The reading view of a doc: the rendered page, for reading, printing and saving as PDF. What is
 * shown went through the sanitizer; only the page itself is printed, not the toolbar.
 */
export function ReaderView({ doc, text, error, exporter }: ReaderViewProps) {
  const { t } = useTranslation();
  return (
    <main className="bg-paper text-ink flex h-full flex-col">
      <header className="no-print border-line flex shrink-0 items-center gap-4 border-b px-6 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-serif text-[18px] font-semibold">{doc?.title ?? ''}</p>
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
      </header>

      <div className="reading-scroll min-h-0 flex-1 overflow-auto">
        {error ? (
          <p role="alert" className="text-warning px-6 py-4">
            {t(errorMessageKey(error), { defaultValue: t('errors.unknown') })}
          </p>
        ) : text === null ? (
          <p className="text-ink-2 px-6 py-4">{t('export.reader.loading')}</p>
        ) : text.trim() === '' ? (
          <p className="text-ink-2 px-6 py-4">{t('export.reader.empty')}</p>
        ) : (
          <RenderedMarkdown text={text} className="reading" />
        )}
      </div>
    </main>
  );
}
