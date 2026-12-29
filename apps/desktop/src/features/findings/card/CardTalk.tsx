import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import type { Finding } from '@/lib/ipc/findings';
import { ReplyField } from '../talk/ReplyField';
import { Talk } from '../talk/Talk';
import { readReply } from '../talk/replyDraft';
import { canReply } from '../talk/voice';

/**
 * What was written about the finding, on its card, with a field to reply. Its height never changes, because the window is made for
 * it (`TALK` in `domain/findings/card.rs`): only the list gives way.
 */
export function CardTalk({
  finding,
  onReply,
}: {
  finding: Finding;
  onReply: (text: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [replying, setReplying] = useState(() => readReply(finding.id) !== '');
  const list = useRef<HTMLDivElement>(null);
  const count = finding.talk.length;
  // The newest is what the person came for, also when the field to reply takes room from the list.
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [count, replying]);
  return (
    <section className="bg-card flex h-[196px] shrink-0 flex-col gap-2 rounded-lg px-3 py-2">
      <div
        ref={list}
        // A list that scrolls has to be reachable with the keyboard.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="group"
        aria-label={t('findings.talk.label')}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <Talk talk={finding.talk} />
      </div>
      {canReply(finding) &&
        (replying ? (
          <ReplyField findingId={finding.id} onSend={onReply} onClose={() => setReplying(false)} />
        ) : (
          <div>
            <PillButton size="sm" onClick={() => setReplying(true)}>
              {t('findings.talk.reply')}
            </PillButton>
          </div>
        ))}
    </section>
  );
}
