import { useTranslation } from 'react-i18next';
import type { RecordingNowApi } from '@/lib/ipc/record';
import { StopButton } from './StopButton';
import { clock } from './time';
import type { RecordingShown } from './useRecordingNow';

/** The closed notch while it records (D-214): how long, and Stop. Nothing is behind the camera housing in the middle. */
export function RecordStrip({
  now,
  gap,
  api,
}: {
  now: RecordingShown;
  /** The width of the notch in the middle. */
  gap: number;
  api: RecordingNowApi;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="grid h-full items-center px-2.5 text-[12px]"
      style={{ gridTemplateColumns: `minmax(0,1fr) ${gap}px minmax(0,1fr)` }}
      data-testid="record-strip"
    >
      <span className="flex min-w-0 items-center gap-1.5 tabular-nums">
        {!now.finishing && <span className="record-dot" data-on />}
        <span className="truncate font-semibold">
          {now.finishing ? t('findings.recording.finishing') : clock(now.ms)}
          {!now.finishing && <span className="text-ink-2 font-normal"> / {clock(now.maxMs)}</span>}
        </span>
      </span>
      <span />
      <span className="flex justify-end">{!now.finishing && <StopButton api={api} />}</span>
    </div>
  );
}
