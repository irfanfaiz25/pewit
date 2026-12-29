import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PillButton } from '@/components/ui/PillButton';
import { keepReply, readReply } from './replyDraft';

/** The most characters of a reply; `domain/findings/talk.rs` refuses a longer one. */
export const MAX_REPLY = 400;
/** From here on it says how much is left. */
const COUNT_FROM = 80;

interface ReplyFieldProps {
  findingId: string;
  /** Sends it. Resolves with whether it was stored; what went wrong is said by whoever shows the field. */
  onSend: (text: string) => Promise<boolean>;
  onClose: () => void;
}

/** The field to reply in: Enter sends, Shift Enter starts a line, Esc cancels. Its keys are its own (`data-own-keys`). */
export function ReplyField({ findingId, onSend, onClose }: ReplyFieldProps) {
  const { t } = useTranslation();
  const [text, setText] = useState(() => readReply(findingId));
  const [busy, setBusy] = useState(false);
  const countId = useId();
  const left = MAX_REPLY - [...text.trim()].length;

  const send = async () => {
    if (busy || text.trim() === '' || left < 0) return;
    setBusy(true);
    if (await onSend(text)) {
      keepReply(findingId, '');
      onClose();
    } else setBusy(false);
  };
  const cancel = () => {
    keepReply(findingId, '');
    onClose();
  };

  return (
    <div data-own-keys className="flex flex-col gap-2">
      <textarea
        // The person just chose "Reply": the field is the answer to that.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        rows={2}
        value={text}
        readOnly={busy}
        aria-label={t('findings.talk.replyField')}
        aria-describedby={countId}
        aria-invalid={left < 0}
        placeholder={t('findings.talk.replyField')}
        onFocus={({ currentTarget }) =>
          currentTarget.setSelectionRange(currentTarget.value.length, currentTarget.value.length)
        }
        onChange={({ target }) => {
          setText(target.value);
          keepReply(findingId, target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void send();
          } else if (event.key === 'Escape') {
            // Only the field closes, not the panel or the card.
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        }}
        className="bg-raised text-ink placeholder:text-field-hint w-full resize-none rounded-lg px-3 py-2 text-[13px] select-text"
      />
      <div className="flex items-center gap-2">
        <PillButton size="sm" tone="ember" disabled={busy || left < 0} onClick={() => void send()}>
          {t('findings.talk.send')}
        </PillButton>
        <PillButton size="sm" disabled={busy} onClick={cancel}>
          {t('findings.cancel')}
        </PillButton>
        <span
          id={countId}
          className={`ml-auto text-[12px] tabular-nums ${left < 0 ? 'text-warning font-semibold' : 'text-ink-2'}`}
        >
          {left < 0
            ? t('findings.talk.over', { count: -left })
            : left <= COUNT_FROM
              ? t('findings.talk.left', { count: left })
              : ''}
        </span>
      </div>
    </div>
  );
}
