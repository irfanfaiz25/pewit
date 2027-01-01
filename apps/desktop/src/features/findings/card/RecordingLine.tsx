import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { formatSize } from '@/lib/formatSize';
import type { Recording } from '@/lib/ipc/findings';
import { lengthOf } from '../recording/time';
import { QuietButton } from './QuietButton';

/** Asks once more: a recording is not kept anywhere after that. */
export function RemoveRecording({
  onRemove,
  onCancel,
}: {
  onRemove: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <p role="group" className="flex h-6 shrink-0 items-center gap-1 text-[12px]">
      <span className="min-w-0 flex-1 truncate" title={t('findings.recording.removeAsk')}>
        {t('findings.recording.removeAsk')}
      </span>
      <QuietButton onClick={onRemove} className="text-warning">
        {t('findings.recording.removeYes')}
      </QuietButton>
      <QuietButton ref={cancel} onClick={onCancel}>
        {t('findings.recording.cancel')}
      </QuietButton>
    </p>
  );
}

/** Under a picture that is the first of a recording: how long that is, play it, remove it. */
export function RecordingLine({
  recording,
  covered,
  disabled,
  onPlay,
  onRemove,
}: {
  recording: Recording;
  /** Something is covered on the picture, which covers nothing in the recording. */
  covered: boolean;
  disabled: boolean;
  onPlay: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const ask = useRef<HTMLButtonElement>(null);
  if (asking) {
    const cancel = () => {
      flushSync(() => setAsking(false));
      ask.current?.focus();
    };
    return <RemoveRecording onRemove={onRemove} onCancel={cancel} />;
  }
  return (
    <div className="flex shrink-0 flex-col gap-1 text-[12px]">
      <p className="text-ink-2 flex h-6 items-center gap-1">
        <span className="min-w-0 flex-1 truncate tabular-nums">
          {t('findings.recording.info', {
            time: lengthOf(recording.ms),
            size: formatSize(recording.bytes),
          })}
        </span>
        <QuietButton
          aria-label={t('findings.recording.playLong')}
          disabled={disabled}
          onClick={onPlay}
          className="text-ink flex items-center gap-1"
        >
          <Icon name="play" fill="currentColor" className="h-3 w-3" />
          {t('findings.recording.play')}
        </QuietButton>
        <QuietButton ref={ask} disabled={disabled} onClick={() => setAsking(true)}>
          {t('findings.recording.remove')}
        </QuietButton>
      </p>
      <p role="status" className="text-warning empty:hidden">
        {covered && t('findings.recording.coverHere')}
      </p>
    </div>
  );
}
