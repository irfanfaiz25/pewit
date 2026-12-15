import { useTranslation } from 'react-i18next';
import type { DocsFolder } from './useDocsFolder';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface DocsFolderSectionProps {
  folder: DocsFolder;
}

/**
 * Where the docs (the .md files) are. Moving them shows what would be copied first; nothing is
 * overwritten, the old folder is left as it is, and Pewit uses the new one from the next start.
 */
export function DocsFolderSection({ folder }: DocsFolderSectionProps) {
  const { t } = useTranslation();
  const { state, plan, busy, error } = folder;

  return (
    <section aria-labelledby="docs-folder-title" className="flex flex-col gap-3">
      <div>
        <h3 id="docs-folder-title" className="text-[14px] font-medium">
          {t('settings.docsFolder.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">{t('settings.docsFolder.hint')}</p>
      </div>

      {state && (
        <div className="text-[12px]">
          <p className="text-ink-2 font-mono break-all select-text">{state.path}</p>
          {state.isDefault && (
            <p className="text-ink-2 mt-0.5">{t('settings.docsFolder.default')}</p>
          )}
          {!state.available && (
            <p role="alert" className="text-warning mt-1">
              {t('settings.docsFolder.missing')}
            </p>
          )}
        </div>
      )}

      {state?.restartNeeded && (
        <div
          role="status"
          className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <p className="text-[13px] font-semibold">{t('settings.docsFolder.restartTitle')}</p>
          <p className="text-ink-2 font-mono text-[12px] break-all">{state.nextPath}</p>
          <p className="text-ink-2 text-[12px]">{t('settings.docsFolder.restartBody')}</p>
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void folder.restart()}
              className="bg-clay text-on-clay h-8 rounded-md px-3 text-[12px] font-semibold disabled:opacity-50"
            >
              {t('settings.docsFolder.restart')}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || plan !== null}
          onClick={() => void folder.choose()}
          className="bg-raised border-line text-ink h-8 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.docsFolder.move')}
        </button>
        {state && !state.isDefault && !state.restartNeeded && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void folder.useDefault()}
            className="text-ink-2 hover:text-ink h-8 px-2 text-[12px] disabled:opacity-50"
          >
            {t('settings.docsFolder.useDefault')}
          </button>
        )}
      </div>

      {plan && (
        <div
          role="group"
          aria-labelledby="docs-plan-title"
          className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <p id="docs-plan-title" className="text-[13px] font-semibold">
            {t('settings.docsFolder.planTitle')}
          </p>
          <p className="text-ink-2 font-mono text-[12px] break-all">{plan.target}</p>
          {plan.problem ? (
            <p role="alert" className="text-warning text-[12px]">
              {t(`settings.docsFolder.problems.${plan.problem}`)}
            </p>
          ) : (
            <p className="text-[12px]">
              {t('settings.docsFolder.planCounts', {
                files: plan.files,
                folders: plan.folders,
                size: formatSize(plan.bytes),
              })}
            </p>
          )}
          {plan.conflictCount > 0 && (
            <div role="alert" className="text-warning text-[12px]">
              <p>{t('settings.docsFolder.conflicts', { count: plan.conflictCount })}</p>
              <ul className="mt-1 font-mono text-[11px]">
                {plan.conflicts.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}
          {!plan.problem && plan.conflictCount === 0 && (
            <p className="text-ink-2 text-[12px]">{t('settings.docsFolder.planNote')}</p>
          )}
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              disabled={busy || plan.problem !== null || plan.conflictCount > 0}
              onClick={() => void folder.confirm()}
              className="bg-clay text-on-clay h-8 rounded-md px-3 font-semibold disabled:opacity-50"
            >
              {t('settings.docsFolder.confirm')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={folder.cancel}
              className="text-ink-2 hover:text-ink"
            >
              {t('settings.docsFolder.cancel')}
            </button>
          </div>
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(`settings.docsFolder.errors.${error}`) : ''}
      </p>
    </section>
  );
}
