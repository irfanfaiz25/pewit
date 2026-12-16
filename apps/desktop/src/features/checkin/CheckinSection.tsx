import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '@/lib/ipc/data';
import type { Checkin } from '@/lib/ipc/data';
import { CheckinCard } from './CheckinCard';
import type { CheckinsState } from './useCheckins';

interface CheckinSectionProps {
  checkins: CheckinsState;
  /** Opens the Settings window, where templates are made. */
  onOpenSettings: () => void;
}

function useDay() {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return (ms: number | null) => (ms === null ? '' : format.format(new Date(ms)));
}

function HistoryItem({ item }: { item: Checkin }) {
  const { t } = useTranslation();
  const day = useDay();
  return (
    <li className="bg-card border-line rounded-lg border">
      <details>
        <summary className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-[13px]">
          <span className="truncate font-medium">{item.templateName}</span>
          <span className="text-ink-2 shrink-0 font-mono text-[11px]">{day(item.savedAt)}</span>
        </summary>
        <div className="flex flex-col gap-2 px-3 pb-3">
          <pre className="text-ink-2 font-mono text-[12px] whitespace-pre-wrap">{item.body}</pre>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(item.body).catch(() => undefined)}
            className="border-line h-7 w-fit rounded-md border px-3 text-[12px] font-medium"
          >
            {t('checkin.copy')}
          </button>
        </div>
      </details>
    </li>
  );
}

/**
 * The Check-in tab: drafts waiting for you, "Check in now", and the history. Templates (days,
 * time, Spaces, sections) are made in Settings.
 */
export function CheckinSection({ checkins, onOpenSettings }: CheckinSectionProps) {
  const { t } = useTranslation();
  const { pending, history, templates, error } = checkins;

  return (
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1">
      <h2 className="font-serif text-[28px] leading-8 italic">{t('checkin.title')}</h2>

      {error && (
        <p role="alert" className="text-warning font-mono text-[11px]">
          {t(errorMessageKey(error), { defaultValue: t('errors.unknown') })}
        </p>
      )}

      {pending.map((item) => (
        <CheckinCard key={item.id} checkin={item} checkins={checkins} />
      ))}

      {templates.length === 0 ? (
        <div className="bg-sunken text-ink-2 flex flex-col gap-2 rounded-lg p-3 text-[13px]">
          <p>{t('checkin.empty')}</p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-clay-text w-fit font-semibold"
          >
            {t('checkin.openSettings')}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => void checkins.start(template.id)}
              className="border-line h-8 rounded-md border px-3 text-[13px] font-medium"
            >
              {t('checkin.now', { name: template.name })}
            </button>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <>
          <h3 className="text-ink-2 text-[12px] font-medium">{t('checkin.history')}</h3>
          <ul aria-label={t('checkin.history')} className="flex flex-col gap-2">
            {history.map((item) => (
              <HistoryItem key={item.id} item={item} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
