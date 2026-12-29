import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { usePanelSize } from '@/features/panel/panelSize';
import type { Finding, FindingAction } from '@/lib/ipc/findings';
import { isUrgent } from './groups';
import { canOpen, shortAddress } from './page';
import { Waiting } from './talk/Waiting';

interface FindingRowProps {
  finding: Finding;
  /** Its project, where the heading does not say it. */
  project?: string | undefined;
  /** The small picture as a `data:` address. */
  thumb: (finding: Finding) => Promise<string>;
  onOpen: () => void;
  onAct: (action: FindingAction) => void;
  onUrgent: (urgent: boolean) => void;
  onDelete: () => void;
  onCopy: () => void;
  onOpenPage: () => void;
  onReply: (text: string) => Promise<boolean>;
}

/** The small picture of a finding, with its marks; an icon for one that has none, or whose file is gone. */
function Thumb({ finding, load }: { finding: Finding; load: FindingRowProps['thumb'] }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState<{ key: string; src: string | null } | null>(null);
  // The version changes with the marks, so an edited picture is read again and a list that reloads reads nothing.
  const key = finding.picture ? `${finding.id}:${finding.picture.version}` : null;
  useEffect(() => {
    if (!key) return;
    let gone = false;
    load(finding).then(
      (src) => !gone && setShown({ key, src }),
      () => !gone && setShown({ key, src: null }),
    );
    return () => {
      gone = true;
    };
    // Only another picture is a reason to read again, not every new copy of the same finding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load]);
  const src = shown?.src ?? null;
  const missing = key !== null && shown?.key === key && src === null;
  return (
    <span
      className="bg-card text-ink-2 grid h-11 w-16 shrink-0 place-items-center overflow-hidden rounded-md"
      title={missing ? t('findings.pictureGone') : undefined}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="h-full w-full object-cover" />
      ) : key === null || missing ? (
        <Icon name={missing ? 'image' : 'message'} />
      ) : null}
    </span>
  );
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

/** One finding in the list: its picture, its sentence, and what can be done with it. */
export function FindingRow({
  finding,
  project,
  thumb,
  onOpen,
  onAct,
  onUrgent,
  onDelete,
  onCopy,
  onOpenPage,
  onReply,
}: FindingRowProps) {
  const { t, i18n } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const { state } = finding;
  const title = finding.title || t('findings.untitled');
  const urgent = isUrgent(finding);
  const returned = state === 'open' && finding.round > 1;
  const details = [
    project,
    returned && t('findings.returned'),
    t(`findings.kind.${finding.kind}`),
    new Intl.DateTimeFormat(i18n.language, DAY).format(finding.createdAt),
    finding.app,
    !finding.waiting &&
      finding.talk.length > 0 &&
      t('findings.talk.count', { count: finding.talk.length }),
    // Last, because it can be long and is cut off.
    shortAddress(finding.address),
  ].filter(Boolean);

  const act = (key: string, action: FindingAction): DropdownItem => ({
    key,
    label: t(`findings.action.${key}`),
    onSelect: () => onAct(action),
  });
  const steps: Record<Finding['state'], DropdownItem[]> = {
    draft: [],
    open: [act('fix', { do: 'fix' }), act('close', { do: 'close' })],
    fixed: [
      act('close', { do: 'close' }),
      act('stillWrong', { do: 'return', note: '' }),
      act('unfix', { do: 'unfix' }),
    ],
    done: [act('reopen', { do: 'return', note: '' })],
  };

  return (
    <li
      className={`group focus-within:bg-card hover:bg-card relative shrink-0 rounded-lg px-2 transition-colors ${finding.waiting ? 'bg-card mb-1' : ''}`}
    >
      <div className="flex min-h-[58px] items-center gap-3">
        <button
          type="button"
          onClick={onOpen}
          aria-label={t(urgent ? 'findings.openUrgent' : 'findings.open', { title })}
          className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left"
        >
          <Thumb finding={finding} load={thumb} />
          <span className="min-w-0 flex-1">
            <span
              title={title}
              className={`block truncate text-[14px] ${finding.title ? 'font-semibold' : 'text-ink-2'} ${
                state === 'done' ? 'text-ink-2' : ''
              }`}
            >
              {title}
            </span>
            <span className="text-ink-2 block truncate text-[12px]">
              {urgent && (
                <>
                  <span className="text-warning font-semibold">{t('findings.urgent')}</span>
                  {' · '}
                </>
              )}
              {details.join(' · ')}
            </span>
          </span>
        </button>
        {(state === 'open' || state === 'fixed') && !narrow && (
          <IconButton
            icon="check"
            label={t('findings.closeNamed', { title })}
            tip={t('findings.action.close')}
            revealOnHover={state === 'open'}
            onClick={() => onAct({ do: 'close' })}
          />
        )}
        <DropdownMenu
          label={t('findings.more', { title })}
          title={t('findings.moreTip')}
          className="text-ink-2 hover:text-ink grid h-7 w-7 shrink-0 place-items-center rounded-md"
          items={[
            { key: 'edit', label: t('findings.action.edit'), onSelect: onOpen },
            ...steps[state],
            ...(state === 'done'
              ? []
              : [
                  {
                    key: 'urgent',
                    label: t('findings.urgent'),
                    checkbox: true,
                    checked: finding.urgent,
                    onSelect: () => onUrgent(!finding.urgent),
                  },
                ]),
            ...(canOpen(finding.address)
              ? [{ key: 'page', label: t('findings.action.page'), onSelect: onOpenPage }]
              : []),
            ...(state === 'draft'
              ? []
              : [{ key: 'copy', label: t('findings.action.copy'), onSelect: onCopy }]),
            {
              key: 'delete',
              label: t('findings.action.delete'),
              separatorBefore: true,
              onSelect: onDelete,
            },
          ]}
        >
          <Icon name="more" />
        </DropdownMenu>
      </div>
      {finding.waiting && (
        // The next message is another one to answer.
        <Waiting
          key={finding.talk.at(-1)?.id}
          finding={finding}
          title={title}
          onReply={onReply}
          onAgree={() => onAct({ do: 'close' })}
        />
      )}
    </li>
  );
}
