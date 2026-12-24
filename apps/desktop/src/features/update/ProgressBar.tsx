import { useTranslation } from 'react-i18next';

/** How far the download is. Without a size it says so and shows an empty track. */
export function ProgressBar({ percent }: { percent: number | null }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-label={t('update.downloading')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="update-track"
      >
        <i style={{ transform: `scaleX(${(percent ?? 0) / 100})` }} />
      </div>
      <span className="w-10 text-right font-mono text-[11px] opacity-70">
        {percent === null ? '…' : `${percent}%`}
      </span>
    </div>
  );
}
