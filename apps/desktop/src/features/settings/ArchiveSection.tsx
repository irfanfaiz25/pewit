import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MIN_PASSWORD, type ImportSummary, type KindSummary } from '@/lib/ipc/archive';
import { PasswordField } from './PasswordField';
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
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const tooShort = [...password].length < MIN_PASSWORD;
  const ready = !withSecrets || (!tooShort && password === again);
  const { busy, error, exported, preview, imported } = archive;
  const nothingNew =
    preview !== null &&
    preview.secretsClosed === 0 &&
    KINDS.every((kind) => preview[kind].added === 0);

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
          disabled={busy || !ready}
          onClick={() => {
            void archive.exportAll(withSecrets ? password : null);
          }}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.archive.export')}
        </button>
        <button
          type="button"
          disabled={busy || preview !== null}
          onClick={() => {
            setImportPassword('');
            void archive.chooseImport();
          }}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.archive.import')}
        </button>
      </div>

      <label className="flex items-start gap-2 text-[12px]">
        <input
          type="checkbox"
          checked={withSecrets}
          onChange={(event) => {
            setWithSecrets(event.target.checked);
            setPassword('');
            setAgain('');
          }}
          className="accent-clay mt-0.5"
        />
        <span>
          {t('settings.archive.withSecrets')}
          <span className="text-ink-2 block">{t('settings.archive.withSecretsHint')}</span>
        </span>
      </label>
      {withSecrets && (
        <div className="flex flex-col gap-2 pl-6">
          <div className="flex flex-wrap gap-2">
            <PasswordField
              label={t('settings.archive.password')}
              value={password}
              onChange={setPassword}
            />
            <PasswordField
              label={t('settings.archive.passwordAgain')}
              value={again}
              onChange={setAgain}
            />
          </div>
          <p role="status" className="text-ink-2 text-[12px]">
            {tooShort
              ? t('settings.archive.passwordShort', { count: MIN_PASSWORD })
              : password !== again
                ? t('settings.archive.passwordDiffers')
                : t('settings.archive.passwordKeep')}
          </p>
        </div>
      )}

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
          {preview.secrets > 0 && !nothingNew && (
            <div className="flex flex-col gap-1.5">
              <PasswordField
                label={t('settings.archive.importPassword')}
                value={importPassword}
                onChange={setImportPassword}
              />
              <p className="text-ink-2 text-[12px]">
                {t('settings.archive.importSecrets', { count: preview.secrets })}
              </p>
              {preview.secretsClosed > 0 && (
                <p className="text-ink-2 text-[12px]">
                  {t('settings.archive.importOpens', { count: preview.secretsClosed })}
                </p>
              )}
            </div>
          )}
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              disabled={busy || nothingNew}
              onClick={() => void archive.confirmImport(importPassword || null)}
              className="bg-clay text-on-clay h-8 rounded-md px-3 font-semibold disabled:opacity-50"
            >
              {preview.secrets > 0 && !importPassword
                ? t('settings.archive.confirmWithout')
                : t('settings.archive.confirm')}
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
            <p className="text-ink-2 mt-1">
              {t('settings.archive.exportedSecrets', { count: exported.secrets })}
            </p>
          )}
          {exported.secretsFailed > 0 && (
            <p className="text-warning mt-1">
              {t('settings.archive.secretsFailed', { count: exported.secretsFailed })}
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
          {imported.secretsFailed > 0 && (
            <p className="text-warning">
              {t('settings.archive.importFailed', { count: imported.secretsFailed })}
            </p>
          )}
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.archive.errors.${error}`) : ''}
      </p>
    </section>
  );
}
