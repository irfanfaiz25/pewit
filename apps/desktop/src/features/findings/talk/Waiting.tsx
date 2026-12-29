import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import type { Finding } from '@/lib/ipc/findings';
import { MessageLine } from './Talk';
import { ReplyField } from './ReplyField';
import { readReply } from './replyDraft';

interface WaitingProps {
  finding: Finding;
  title: string;
  onReply: (text: string) => Promise<boolean>;
  /** It is meant to be like this: that makes it done. */
  onAgree: () => void;
}

/** Under a finding in the list: what the developer wrote, and the answers to it (D-187). */
export function Waiting({ finding, title, onReply, onAgree }: WaitingProps) {
  const { t } = useTranslation();
  const [replying, setReplying] = useState(() => readReply(finding.id) !== '');
  const last = finding.talk.at(-1);
  if (!last) return null;
  const agreeable = last.kind === 'intended';
  return (
    <div className="flex flex-col pb-2.5 pl-[76px]">
      <MessageLine message={last} />
      <div className="mt-2">
        {replying ? (
          <ReplyField findingId={finding.id} onSend={onReply} onClose={() => setReplying(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {agreeable && (
              <PillButton
                size="sm"
                tone="ember"
                aria-label={t('findings.talk.agreeNamed', { title })}
                onClick={onAgree}
              >
                {t('findings.talk.agree')}
              </PillButton>
            )}
            <PillButton
              size="sm"
              tone={agreeable ? 'soft' : 'ember'}
              aria-label={t('findings.talk.replyNamed', { title })}
              onClick={() => setReplying(true)}
            >
              {t('findings.talk.reply')}
            </PillButton>
          </div>
        )}
      </div>
    </div>
  );
}
