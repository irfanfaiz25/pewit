import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import type { RecordingNowApi } from '@/lib/ipc/record';
import { StopButton } from './StopButton';
import { clock } from './time';
import { useRecordingNow } from './useRecordingNow';

/** The bar beside the area that is recorded (D-214). Its window has the size in `recording/area.rs`. */
export function RecordBar({ api }: { api: RecordingNowApi }) {
  const { t } = useTranslation();
  const now = useRecordingNow(api);
  const runs = now !== null && !now.finishing;
  return (
    <main className="record-bar" aria-label={t('findings.recording.bar')}>
      <span className="record-dot" data-on={runs ? true : undefined} />
      <span className="min-w-0 flex-1 truncate tabular-nums">
        {now ? `${clock(now.ms)} / ${clock(now.maxMs)}` : clock(0)}
      </span>
      <PillButton
        size="sm"
        disabled={!runs}
        aria-label={t('findings.recording.discardLong')}
        onClick={() => void api.end(false).catch(() => undefined)}
      >
        {t('findings.recording.discard')}
      </PillButton>
      <StopButton api={api} disabled={!runs} />
    </main>
  );
}
