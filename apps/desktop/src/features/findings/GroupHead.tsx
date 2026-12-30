import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { Icon } from '@/components/ui/Icon';
import type { Group } from './groups';

interface GroupHeadProps {
  group: Group;
  /** How many there are, also those that are not mounted yet. */
  count: number;
  onCopy: () => void;
  onCopySummary: () => void;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => void;
  /** What can be done with the link of this project. */
  share?: ReactNode;
}

/** The heading of a project in the list, with its menu. Renaming happens in place. */
export function GroupHead({
  group,
  count,
  onCopy,
  onCopySummary,
  onRename,
  onDelete,
  share,
}: GroupHeadProps) {
  const { t } = useTranslation();
  const [name, setName] = useState<string | null>(null);
  const { project } = group;
  const title =
    group.kind === 'waiting'
      ? t('findings.talk.waiting')
      : group.kind === 'drafts'
        ? t('findings.drafts')
        : (project?.name ?? t('findings.noProject'));

  if (project && name !== null) {
    const save = async () => {
      if (!name.trim() || name.trim() === project.name || (await onRename(name))) setName(null);
    };
    return (
      <input
        // The person just chose "Rename": the field is the answer to that.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        value={name}
        maxLength={80}
        aria-label={t('findings.projectName')}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') void save();
          if (event.key === 'Escape') {
            event.stopPropagation();
            setName(null);
          }
        }}
        className="bg-card text-ink mx-2 h-7 rounded-md px-2 text-[13px] font-semibold"
      />
    );
  }
  return (
    <div className="flex h-8 items-center gap-2 px-2">
      <h3 className="truncate text-[13px] font-semibold">{title}</h3>
      <span className="text-ink-2 text-[12px] tabular-nums">{count}</span>
      {group.kind !== 'drafts' && (
        <DropdownMenu
          label={t('findings.moreGroup', { name: title })}
          title={t('findings.moreTip')}
          align="start"
          className="text-ink-2 hover:text-ink grid h-6 w-6 place-items-center rounded-md"
          items={[
            { key: 'copy', label: t('findings.action.copy'), onSelect: onCopy },
            ...(project
              ? [
                  {
                    key: 'summary',
                    label: t('findings.summary.copy'),
                    onSelect: onCopySummary,
                  },
                  {
                    key: 'rename',
                    label: t('findings.renameProject'),
                    onSelect: () => setName(project.name),
                  },
                  {
                    key: 'delete',
                    label: t('findings.deleteProject'),
                    separatorBefore: true,
                    onSelect: onDelete,
                  },
                ]
              : []),
          ]}
        >
          <Icon name="more" size="sm" />
        </DropdownMenu>
      )}
      {share && <div className="ml-auto flex min-w-0 items-center gap-1">{share}</div>}
    </div>
  );
}
