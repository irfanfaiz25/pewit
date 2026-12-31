import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImportSummary, KindSummary } from '@/lib/ipc/archive';
import type { Archive } from './useArchive';

const KINDS = [
  'spaces',
  'todos',
  'steps',
  'series',
  'notes',
  'docs',
  'reminders',
  'projects',
  'findings',
] as const;

/** One line per kind: what is new, what is already here, what is left out. */
function SummaryTable({ summary }: { summary: ImportSummary }) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-left text-[12px]">
      <thead className="text-ink-2 font-mono text-[11px]">
        <tr>
          <th scope="col" className="py-1 font-normal">
            <span className="sr-only">{t('settings.archive.kind')}</span>
          </th>
          <th scope="col" className="py-1 font-normal">
            {t('settings.archive.added')}
          </th>
          <th scope="col" className="py-1 font-normal">
            {t('settings.archive.existing')}
          </th>
          <th scope="col" className="py-1 font-normal">
            {t('settings.archive.skipped')}
          </th>
        </tr>
      </thead>
      <tbody>
        {KINDS.map((kind) => {
          const row: KindSummary = summary[kind];
          return (
            <tr key={kind} className="border-line border-t">
              <th scope="row" className="py-1 font-normal">
                {t(`settings.archive.kinds.${kind}`)}
              </th>
              <td className="py-1 font-mono">{row.added}</td>
              <td className="py-1 font-mono">{row.existing}</td>
              <td className="py-1 font-mono">{row.skipped}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface ArchiveSectionProps {
  archive: Archive;
}

/**
 * Export everything to a folder (JSON and the docs as .md files) and import such a folder back.
 * An import shows what it would do first; nothing is overwritten, and what is already here stays.
 */
export function ArchiveSection({ archive }: ArchiveSectionProps) {
  const { t } = useTranslation();
  const [withSecrets, setWithSecrets] = useState(false);
  const { busy, error, exported, preview, imported } = archive;
  const nothingNew = preview !== null && KINDS.every((kind) => preview[kind].added === 0);

  return (
    <section aria-labelledby="archive-title" className="flex flex-col gap-3">
      <div>
        <h3 id="archive-title" className="text-[14px] font-medium">
          {t('settings.archive.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">{t('settings.archive.hint')}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void archive.exportAll(withSecrets)}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.archive.export')}
        </button>
        <button
          type="button"
          disabled={busy || preview !== null}
          onClick={() => void archive.chooseImport()}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.archive.import')}
        </button>
      </div>

      <label className="flex items-start gap-2 text-[12px]">
        <input
          type="checkbox"
          checked={withSecrets}
          onChange={(event) => setWithSecrets(event.target.checked)}
          className="accent-clay mt-0.5"
        />
        <span>
          {t('settings.archive.withSecrets')}
          <span className="text-ink-2 block">{t('settings.archive.withSecretsHint')}</span>
        </span>
      </label>

      {preview && (
        <div
          role="group"
          aria-labelledby="archive-preview-title"
          className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <p id="archive-preview-title" className="text-[13px] font-semibold">
            {t('settings.archive.previewTitle')}
          </p>
          <SummaryTable summary={preview} />
          <p className="text-ink-2 text-[12px]">
            {nothingNew ? t('settings.archive.nothingNew') : t('settings.archive.previewNote')}
          </p>
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              disabled={busy || nothingNew}
              onClick={() => void archive.confirmImport()}
              className="bg-clay text-on-clay h-8 rounded-md px-3 font-semibold disabled:opacity-50"
            >
              {t('settings.archive.confirm')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={archive.cancelImport}
              className="text-ink-2 hover:text-ink"
            >
              {t('settings.archive.cancel')}
            </button>
          </div>
        </div>
      )}

      {exported && (
        <div role="status" className="text-[12px]">
          <p>{t('settings.archive.exportedTo')}</p>
          <p className="text-ink-2 font-mono break-all select-text">{exported.path}</p>
          <p className="text-ink-2 mt-1">
            {t('settings.archive.exportedCounts', {
              todos: exported.todos,
              notes: exported.notes,
              docs: exported.docs,
              reminders: exported.reminders,
            })}
          </p>
          {exported.secrets > 0 && (
            <p className="text-warning mt-1">
              {t('settings.archive.exportedSecrets', { count: exported.secrets })}
            </p>
          )}
          {exported.findings > 0 && (
            <p className="text-ink-2 mt-1">
              {t('settings.archive.exportedFindings', { count: exported.findings })}{' '}
              {t('settings.archive.coversNote')}
            </p>
          )}
          {exported.picturesFailed > 0 && (
            <p className="text-warning mt-1">
              {t('settings.archive.picturesFailed', { count: exported.picturesFailed })}
            </p>
          )}
          {exported.docsFailed > 0 && (
            <p className="text-warning mt-1">
              {t('settings.archive.docsFailed', { count: exported.docsFailed })}
            </p>
          )}
        </div>
      )}

      {imported && (
        <div role="status" className="flex flex-col gap-2 text-[12px]">
          <p>{t('settings.archive.imported')}</p>
          <SummaryTable summary={imported} />
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.archive.errors.${error}`) : ''}
      </p>
    </section>
  );
}
