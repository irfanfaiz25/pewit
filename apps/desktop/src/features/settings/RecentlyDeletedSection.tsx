import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '@/lib/ipc/data';
import type { TrashItem } from '@/lib/ipc/trash';
import type { Trash } from './useTrash';

const DAY_MS = 24 * 60 * 60 * 1000;

interface RecentlyDeletedSectionProps {
  trash: Trash;
  /** The current time; a prop so tests can fix it. */
  nowMs?: number;
}

/**
 * Recently deleted todos, notes and docs: each can be restored, or removed for good before its 30
 * days are up ("Delete now" asks first, since it cannot be undone).
 */
export function RecentlyDeletedSection({ trash, nowMs }: RecentlyDeletedSectionProps) {
  const { t } = useTranslation();
  // Read once: "gone in N days" does not need to tick while Settings is open.
  const [now] = useState(() => nowMs ?? Date.now());
  const [confirming, setConfirming] = useState<TrashItem | null>(null);
  const { items, busyId, error } = trash;

  const nameOf = (item: TrashItem) =>
    item.title || t(item.kind === 'note' ? 'notes.untitled' : 'settings.trash.untitled');
  const daysLeft = (item: TrashItem) => Math.max(0, Math.ceil((item.purgeAt - now) / DAY_MS));

  return (
    <section aria-labelledby="trash-title" className="flex flex-col gap-3">
      <div>
        <h3 id="trash-title" className="text-[14px] font-medium">
          {t('settings.trash.label')}
        </h3>
        <p className="text-ink-2 text-[12px]">{t('settings.trash.hint')}</p>
      </div>

      {items && items.length === 0 && (
        <p className="text-ink-2 text-[12px]">{t('settings.trash.empty')}</p>
      )}
      {items && items.length > 0 && (
        <ul aria-label={t('settings.trash.label')} className="flex flex-col gap-1.5">
          {items.map((item) => (
            <li
              key={`${item.kind}:${item.id}`}
              className="bg-card border-line flex items-center gap-3 rounded-lg border px-3 py-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{nameOf(item)}</span>
                <span className="text-ink-2 block truncate font-mono text-[11px]">
                  {[
                    t(`settings.trash.kind.${item.kind}`),
                    trash.spaceNames[item.spaceId],
                    t('settings.trash.daysLeft', { count: daysLeft(item) }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <button
                type="button"
                disabled={busyId !== null}
                aria-label={t('settings.trash.restoreLabel', { title: nameOf(item) })}
                onClick={() => void trash.restore(item)}
                className="text-clay-text h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold disabled:opacity-50"
              >
                {t('settings.trash.restore')}
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                aria-label={t('settings.trash.deleteLabel', { title: nameOf(item) })}
                onClick={() => setConfirming(item)}
                className="text-ink-2 hover:text-ink h-7 shrink-0 rounded-md px-2 text-[12px] disabled:opacity-50"
              >
                {t('settings.trash.delete')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {confirming && (
        <div
          role="alertdialog"
          aria-labelledby="trash-confirm-title"
          aria-describedby="trash-confirm-body"
          className="bg-clay-soft border-line flex flex-col gap-2 rounded-lg border p-3"
        >
          <p id="trash-confirm-title" className="text-[13px] font-semibold">
            {t('settings.trash.confirmTitle', { title: nameOf(confirming) })}
          </p>
          <p id="trash-confirm-body" className="text-ink-2 text-[12px]">
            {t('settings.trash.confirmBody')}
          </p>
          <div className="flex gap-3 text-[12px]">
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => {
                const item = confirming;
                setConfirming(null);
                void trash.deleteNow(item);
              }}
              className="bg-clay text-on-clay h-8 rounded-md px-3 font-semibold disabled:opacity-50"
            >
              {t('settings.trash.confirm')}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              className="text-ink-2 hover:text-ink"
            >
              {t('settings.trash.cancel')}
            </button>
          </div>
        </div>
      )}

      <p role={error ? 'alert' : 'status'} className="text-warning min-h-4 font-mono text-[11px]">
        {error ? t(errorMessageKey(error)) : ''}
      </p>
    </section>
  );
}
