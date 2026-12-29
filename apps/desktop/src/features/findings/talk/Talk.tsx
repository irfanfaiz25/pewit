import { useTranslation } from 'react-i18next';
import type { FindingMessage } from '@/lib/ipc/findings';
import { voiceOf } from './voice';

/**
 * One message: who and what, when, and the words. A stranger may have written them, so they are only ever text: no links and no
 * Markdown (D-179).
 */
export function MessageLine({ message }: { message: FindingMessage }) {
  const { t, i18n } = useTranslation();
  const when = new Intl.DateTimeFormat(i18n.language, {
    ...{ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
  }).format(message.at);
  return (
    <>
      <p className="text-ink-2 text-[12px] break-words">
        <span className="text-ink font-semibold">{voiceOf(message, t)}</span>
        {' · '}
        <span className="tabular-nums">{when}</span>
      </p>
      <p className="text-[13px] break-words whitespace-pre-wrap select-text">{message.text}</p>
    </>
  );
}

/** Everything written about a finding, the oldest first. The person's own have an edge, and say so in words too. */
export function Talk({ talk }: { talk: readonly FindingMessage[] }) {
  const { t } = useTranslation();
  return (
    <ul aria-label={t('findings.talk.label')} className="flex flex-col gap-2">
      {talk.map((message) => (
        <li
          key={message.id}
          className={message.from === 'tester' ? 'border-clay border-l-2 pl-2.5' : undefined}
        >
          <MessageLine message={message} />
        </li>
      ))}
    </ul>
  );
}
