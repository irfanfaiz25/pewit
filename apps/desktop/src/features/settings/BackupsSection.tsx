import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BackupInfo } from '@/lib/ipc/backups';
import type { Backups } from './useBackups';

/** "12 KB", "3.4 MB": enough to tell a backup that is empty from one that is not. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface BackupsSectionProps {
  backups: Backups;
}

/**
 * The automatic daily backups (the newest 7 are kept), "Back up now", and restoring one. A restore
 * asks first, because Pewit restarts and the data of now is replaced by the backup's (it is kept
 * for a while in a "before restore" backup).
 */
export function BackupsSection({ backups }: BackupsSectionProps) {
  const { t, i18n } = useTranslation();
  const [choice, setChoice] = useState<BackupInfo | null>(null);
  const { backups: list, busy, restarting, error } = backups;

  const when = (backup: BackupInfo) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(backup.createdAt),
    );

  return (
    <section aria-labelledby="backups-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="backups-title" className="text-[14px] font-medium">
            {t('settings.backups.label')}
          </h3>
          <p className="text-ink-2 text-[12px]">{t('settings.backups.hint')}</p>
        </div>
        <button
          type="button"
          disabled={busy || restarting}
          onClick={() => void backups.backUpNow()}
          className="bg-raised border-line text-ink h-8 shrink-0 rounded-md border px-3 text-[12px] disabled:opacity-50"
        >
          {t('settings.backups.now')}
        </button>
      </div>

      {list && list.length === 0 && (
        <p className="text-ink-2 text-[12px]">{t('settings.backups.empty')}</p>
      )}
      {list && list.length > 0 && (
        <ul aria-label={t('settings.backups.label')} className="flex flex-col gap-1.5">
          {list.map((backup) => (
            <li
              key={backup.id}
              className="bg-card border-line flex items-center gap-3 rounded-lg border px-3 py-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{when(backup)}</span>
                <span className="text-ink-2 block font-mono text-[11px]">
                  {t(`settings.backups.kind.${backup.kind}`)} · {formatSize(backup.sizeBytes)}
                </span>
              </span>
              <button
                type="button"
                disabled={busy || restarting}
                aria-label={t('settings.backups.restoreLabel', { when: when(backup) })}
                onClick={() => setChoice(backup)}
                className="text-clay-text h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold disabled:opacity-50"
              >
                {t('settings.backups.restore')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {choice && !restarting && (
        <div
          role="alertdialog"
          aria-labelledby="restore-title"
          aria-describedby="restore-body"
          className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <p id="restore-title" className="text-[13px] font-semibold">
            {t('settings.backups.confirmTitle', { when: when(choice) })}
          </p>
          <p id="restore-body" className="text-ink-2 text-[12px]">
            {t('settings.backups.confirmBody')}
          </p>
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              disabled={busy}
              onClick={() => void backups.restore(choice)}
              className="bg-clay text-on-clay h-8 rounded-md px-3 font-semibold disabled:opacity-50"
            >
              {t('settings.backups.confirm')}
            </button>
            <button
              type="button"
              onClick={() => setChoice(null)}
              className="text-ink-2 hover:text-ink"
            >
              {t('settings.backups.cancel')}
            </button>
          </div>
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {restarting ? (
          <span className="text-ink-2">{t('settings.backups.restarting')}</span>
        ) : error ? (
          t(`settings.backups.errors.${error}`)
        ) : (
          ''
        )}
      </p>
    </section>
  );
}
