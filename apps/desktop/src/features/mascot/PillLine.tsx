import { useTranslation } from 'react-i18next';
import { formatTime } from '@/features/todos/due';
import type { PillLine as Line } from './pillWords';

/**
 * The middle of a floating pill (D-128), on a Mac without a notch: who works on what and for how long, what waits for
 * you, a finished turn, or the next timed todo of today. One line, cut with an ellipsis; the notch button already names
 * the status for VoiceOver, so this is hidden from it.
 */
export function PillLine({ line }: { line: Line }) {
  const { t, i18n } = useTranslation();
  if (!line) return null;
  let text: string;
  let detail: string | null = null;
  switch (line.kind) {
    case 'approval':
      text = t('mascot.line.approval', { name: line.name });
      detail = line.detail;
      break;
    case 'waiting':
      text = t('mascot.line.waiting', { name: line.name });
      detail = line.detail;
      break;
    case 'working':
      text = `${line.name}, ${line.detail}`;
      detail = line.minutes > 0 ? t('mascot.line.minutes', { count: line.minutes }) : null;
      break;
    case 'workingMany':
      text = t('mascot.line.workingMany', { count: line.count });
      break;
    case 'done':
      text = t('mascot.line.done', { count: line.count });
      break;
    case 'prayer':
      text = t(`prayer.names.${line.prayer}`);
      detail = line.time;
      break;
    case 'next':
      text = line.title;
      detail = formatTime(line.time, i18n.language);
      break;
  }
  return (
    <span
      aria-hidden="true"
      key={line.kind}
      className="pill-line flex min-w-0 items-baseline justify-center gap-1.5 text-[12px] leading-none whitespace-nowrap"
      data-kind={line.kind}
    >
      <span className="truncate font-medium text-ink">{text}</span>
      {detail && <span className="shrink-0 truncate text-ink-2">{detail}</span>}
    </span>
  );
}
