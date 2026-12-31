import { useTranslation } from 'react-i18next';
import type { RecordingNowApi } from '@/lib/ipc/record';

/** Stops the recording and keeps it. */
export function StopButton({
  api,
  disabled = false,
}: {
  api: RecordingNowApi;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={t('findings.recording.stopLong')}
      onClick={() => void api.end(true).catch(() => undefined)}
      className="bg-clay text-on-clay hover:bg-clay-hover flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap transition-colors disabled:opacity-50"
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-current" />
      {t('findings.recording.stop')}
    </button>
  );
}
