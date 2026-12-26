import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import type { Finding, FindingAction } from '@/lib/ipc/findings';

interface FindingRowProps {
  finding: Finding;
  /** The small picture as a `data:` address. */
  thumb: (finding: Finding) => Promise<string>;
  onOpen: () => void;
  onAct: (action: FindingAction) => void;
  onDelete: () => void;
  onCopy: () => void;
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
export function FindingRow({ finding, thumb, onOpen, onAct, onDelete, onCopy }: FindingRowProps) {
  const { t, i18n } = useTranslation();
  const { state } = finding;
  const title = finding.title || t('findings.untitled');
  const returned = state === 'open' && finding.round > 1;
  const status = returned ? t('findings.state.returned') : t(`findings.state.${state}`);
  const details = [
    t(`findings.kind.${finding.kind}`),
    finding.app,
    new Intl.DateTimeFormat(i18n.language, DAY).format(finding.createdAt),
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
    <li className="group focus-within:bg-card hover:bg-card relative flex min-h-[58px] shrink-0 items-center gap-3 rounded-lg px-2 transition-colors">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t('findings.open', { title })}
        className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left"
      >
        <Thumb finding={finding} load={thumb} />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-[14px] ${finding.title ? 'font-semibold' : 'text-ink-2'} ${
              state === 'done' ? 'text-ink-2' : ''
            }`}
          >
            {title}
          </span>
          <span className="text-ink-2 block truncate text-[12px]">{details.join(' · ')}</span>
        </span>
      </button>
      {(returned || state === 'draft') && (
        <span className="text-ink-2 shrink-0 text-[12px]">{status}</span>
      )}
      {(state === 'open' || state === 'fixed') && (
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
    </li>
  );
}
