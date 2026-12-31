import type { TFunction } from 'i18next';
import type { Finding, FindingMessage } from '@/lib/ipc/findings';

/** What a message is, with who wrote it: "Dina asks". A reply has a name only when an agent wrote it (D-212). */
export function voiceOf({ kind, by }: FindingMessage, t: TFunction): string {
  if (kind === 'reply') {
    return by ? t('findings.talk.repliedWith', { name: by }) : t('findings.talk.replied');
  }
  return t(`findings.talk.${kind}`, { name: by || t('findings.talk.somebody') });
}

/** Whether there is somebody to reply to; the same rule as `can_reply` in `domain/findings/talk.rs`. */
export const canReply = ({ state, talk }: Finding): boolean =>
  (state === 'open' || state === 'fixed') && talk.some((one) => one.from === 'developer');
