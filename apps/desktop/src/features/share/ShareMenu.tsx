import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { showsFindings, type ShareKind } from '@/lib/ipc/share';
import { FindingsShareDialog } from './FindingsShareDialog';
import { ShareDialog } from './ShareDialog';
import { ShareMark } from './ShareMark';
import { shareErrorKey } from './shareErrors';
import { endDate } from './shareTime';
import type { SharesControl } from './useShares';

interface ShareMenuProps {
  kind: ShareKind;
  itemId: string;
  title: string;
  shares: SharesControl;
  disabled?: boolean;
  /** What the item that makes a link says; "Create link…" unless given (a todo list says "Share list…"). */
  createLabel?: string;
  /** Only an icon, for a row of icons above a list. */
  compact?: boolean;
  /** Says little of a link and nothing of what happened: for a list with several of these, which says it once itself. */
  quiet?: boolean;
  /** Accessible name; "Share" unless given (several in one list need their own). */
  label?: string;
}

/**
 * The Share menu of a doc window (and of a Space's todos): make a link, or copy, update and remove the one it has. Says what it did for a
 * moment, or why it could not. Not there at all when sharing is turned off.
 */
export function ShareMenu({
  kind,
  itemId,
  title,
  shares,
  disabled = false,
  createLabel,
  compact = false,
  quiet = false,
  label,
}: ShareMenuProps) {
  const { t, i18n } = useTranslation();
  const [dialog, setDialog] = useState(false);
  const [extending, setExtending] = useState(false);
  if (!shares.enabled) return null;

  const link = shares.forItem(kind, itemId);
  const live = link !== undefined && link.state === 'active';
  const items: DropdownItem[] = live
    ? [
        { key: 'copy', label: t('share.copy'), onSelect: () => void shares.copy(link) },
        {
          key: 'copyText',
          label: t('share.copyText'),
          onSelect: () => void shares.copyText(link),
        },
        { key: 'update', label: t('share.update'), onSelect: () => void shares.update(link) },
        // The end of one that works until everything is done moves by itself.
        ...(link.untilDone
          ? []
          : [{ key: 'extend', label: t('share.extend'), onSelect: () => setExtending(true) }]),
        ...(showsFindings(kind)
          ? [
              {
                key: 'answers',
                label: t('share.findings.answers'),
                checkbox: true,
                checked: link.answers,
                onSelect: () => void shares.setAnswers(link, !link.answers),
              },
              {
                key: 'writing',
                label: t('share.findings.writing'),
                checkbox: true,
                checked: link.answers && link.writing,
                // A text travels with an answer, so there is none without them.
                disabled: !link.answers,
                onSelect: () => void shares.setWriting(link, !link.writing),
              },
            ]
          : []),
        {
          key: 'remove',
          label: t('share.remove'),
          separatorBefore: true,
          onSelect: () => void shares.revoke(link),
        },
      ]
    : [{ key: 'create', label: createLabel ?? t('share.create'), onSelect: () => setDialog(true) }];

  const { notice, error } = shares;
  return (
    <>
      {live && (
        <ShareMark
          share={link}
          brief={quiet}
          disabled={disabled || shares.busyId !== null}
          onUpdate={() => void shares.update(link)}
        />
      )}
      {!quiet && notice && !dialog && !extending && (
        <p role="status" className="text-ink-2 font-mono text-[11px]">
          {t(`share.notice.${notice.kind}`)}
          {(notice.kind === 'created' || notice.kind === 'copied') &&
            ` · ${t('share.notice.ends', { date: endDate(notice.share.expiresAt, i18n.language) })}`}
        </p>
      )}
      {!quiet && error && !dialog && !extending && (
        <p role="alert" className="text-warning font-mono text-[11px]">
          {t(shareErrorKey(error), { defaultValue: t('errors.unknown') })}
        </p>
      )}
      <DropdownMenu
        label={label ?? t('share.menu')}
        disabled={disabled || shares.busyId !== null}
        items={items}
        {...(compact
          ? {
              title: t('share.menu'),
              className:
                'text-ink-2 hover:text-ink grid h-7 w-7 shrink-0 place-items-center rounded-md disabled:opacity-40',
            }
          : {})}
      >
        {compact ? <Icon name="link" /> : t('share.menu')}
      </DropdownMenu>
      {extending && link && (
        <ShareDialog
          kind={kind}
          itemId={itemId}
          title={title}
          shares={shares}
          extend={link}
          onClose={() => setExtending(false)}
        />
      )}
      {dialog &&
        (showsFindings(kind) ? (
          <FindingsShareDialog
            kind={kind}
            itemId={itemId}
            title={title}
            shares={shares}
            onClose={() => setDialog(false)}
          />
        ) : (
          <ShareDialog
            kind={kind}
            itemId={itemId}
            title={title}
            shares={shares}
            onClose={() => setDialog(false)}
          />
        ))}
    </>
  );
}
