import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import type { NotePrivacy } from './useNotePrivacy';

/** What making a note private asks or tells: its link has to go first, or that it is private now. */
export function PrivacyLines({ privacy, className }: { privacy: NotePrivacy; className?: string }) {
  const { t } = useTranslation();
  const { asking, made } = privacy;
  const line = useRef<HTMLDivElement>(null);
  // A question under a long list is brought into sight, or it would look as if nothing happened.
  useEffect(() => {
    if (asking) line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [asking]);
  if (asking) {
    return (
      <div ref={line} className="shrink-0">
        <ActionLine
          wrap
          className={className}
          actions={[
            {
              label: t(asking.failed ? 'notes.private.tryAgain' : 'notes.private.removeLink'),
              onSelect: privacy.removeLink,
            },
            { label: t('notes.private.cancel'), onSelect: privacy.keepLink },
          ]}
        >
          {t(asking.failed ? 'notes.private.linkStays' : 'notes.private.hasLink')}
        </ActionLine>
      </div>
    );
  }
  if (made) {
    return (
      <ActionLine
        wrap
        className={className}
        actions={[{ label: t('notes.undo'), onSelect: privacy.undo }]}
      >
        {t('notes.private.done')}
      </ActionLine>
    );
  }
  return null;
}
