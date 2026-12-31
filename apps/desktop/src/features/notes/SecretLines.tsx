import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import type { Note } from '@/lib/ipc/data';
import type { NoteSecrets, SecretMessage } from './useNoteSecrets';

/** How long a plain message stays; a question stays until it is answered. */
const TOLD_MS = 6000;
const TOLD: readonly SecretMessage['kind'][] = ['cleaned', 'copied', 'nested', 'missed'];

interface SecretLinesProps {
  secrets: NoteSecrets;
  onPrivate: (note: Note) => void;
  onPromote?: (note: Note) => void;
  className?: string;
}

/** What secret text tells or asks: what is left of it elsewhere, and whether to hide what looks like a password. */
export function SecretLines({ secrets, onPrivate, onPromote, className }: SecretLinesProps) {
  const { t } = useTranslation();
  const { message, dismiss } = secrets;
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!message) return;
    line.current?.scrollIntoView?.({ block: 'nearest' });
    if (!TOLD.includes(message.kind)) return;
    const timer = setTimeout(dismiss, TOLD_MS);
    return () => clearTimeout(timer);
  }, [message, dismiss]);
  if (!message) return null;

  const show = (words: ReactNode, actions: { label: string; onSelect: () => void }[]) => (
    <div ref={line} className="shrink-0">
      <ActionLine wrap className={className} actions={actions}>
        {words}
      </ActionLine>
    </div>
  );
  switch (message.kind) {
    case 'made': {
      const { link, failed } = message;
      const words = failed
        ? t(`notes.secret.${failed}Failed`)
        : t(link ? 'notes.secret.linkOld' : 'notes.secret.made');
      return show(words, [
        link
          ? { label: t('notes.secret.updateLink'), onSelect: secrets.updateLink }
          : { label: t('notes.secret.deleteBackups'), onSelect: secrets.replaceBackups },
        { label: t('notes.secret.later'), onSelect: dismiss },
      ]);
    }
    case 'found': {
      const { note } = message;
      return show(t('notes.secret.found', { title: note.title || t('notes.untitled') }), [
        { label: t('notes.secret.hideFound'), onSelect: secrets.hideFound },
        {
          label: t('notes.private.start'),
          onSelect: () => {
            dismiss();
            onPrivate(note);
          },
        },
        { label: t('notes.secret.leave'), onSelect: dismiss },
      ]);
    }
    case 'promote':
      return show(t('notes.secret.promote'), [
        {
          label: t('notes.promoteTip'),
          onSelect: () => {
            dismiss();
            onPromote?.(message.note);
          },
        },
        { label: t('notes.private.cancel'), onSelect: dismiss },
      ]);
    default:
      return show(t(`notes.secret.${message.kind}`), []);
  }
}
