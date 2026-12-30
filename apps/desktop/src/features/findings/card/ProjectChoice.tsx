import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { SpaceDot } from '@/features/spaces/SpaceDot';
import { SpacePill } from '@/features/spaces/SpacePill';
import { useEscape } from '@/lib/useEscape';
import type { Space } from '@/lib/ipc/data';
import type { Project, TestingSession } from '@/lib/ipc/findings';
import { isOn, nameOf, onText } from '../testing/testing';

interface ProjectChoiceProps {
  spaces: Space[];
  projects: Project[];
  spaceId: string;
  projectId: string | null;
  onChoose: (spaceId: string, projectId: string | null) => void;
  /** Resolves true when the project is there and chosen. */
  onCreate: (spaceId: string, name: string) => Promise<boolean>;
  /** Says that this is where testing goes on, when it is (D-190). */
  testing?: TestingSession | null;
}

/**
 * Where a finding goes: its project, with the colour of its Space (D-193). The Space is named only when the project does not say
 * where it is: there is none, or another one has the same name. The projects of this Space come first, the other Spaces after them.
 */
export function ProjectChoice({
  spaces,
  projects,
  spaceId,
  projectId,
  onChoose,
  onCreate,
  testing = null,
}: ProjectChoiceProps) {
  const { t } = useTranslation();
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const field = useRef<HTMLDivElement>(null);
  /** The button is back after the name was given up, and takes the keyboard again. */
  const gaveUp = useRef(false);
  useEscape(
    field,
    useCallback(() => {
      gaveUp.current = true;
      setNaming(null);
    }, []),
    naming !== null,
  );
  const space = spaces.find((one) => one.id === spaceId) ?? null;
  const project = projects.find((one) => one.id === projectId);
  const tested =
    isOn(testing) && testing.spaceId === spaceId && testing.projectId === projectId
      ? onText(testing, nameOf(testing), t)
      : null;
  const alike = projects.filter((one) => one.name === project?.name).length > 1;
  const namesSpace = tested ? alike : !project || alike;
  const place = t('findings.chooseProject', {
    space: space?.name ?? '',
    project: project?.name ?? t('findings.noProject'),
  });

  const itemsOf = (of: string): DropdownItem[] => [
    ...projects
      .filter((one) => one.spaceId === of)
      .map((one) => ({
        key: one.id,
        label: one.name,
        checked: one.id === projectId,
        onSelect: () => onChoose(of, one.id),
      })),
    {
      key: `${of}:none`,
      label: t('findings.noProject'),
      checked: of === spaceId && projectId === null,
      onSelect: () => onChoose(of, null),
    },
    {
      key: `${of}:new`,
      label: t('findings.newProject'),
      separatorBefore: true,
      onSelect: () => {
        setName('');
        setNaming(of);
      },
    },
  ];

  if (naming !== null) {
    const add = async () => {
      if (name.trim() && (await onCreate(naming, name))) setNaming(null);
    };
    return (
      <div ref={field} className="flex min-w-0 flex-1 items-center gap-2">
        <SpacePill space={spaces.find((one) => one.id === naming) ?? null} />
        <input
          // The person just chose "New project": the field is the answer to that.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          data-own-keys
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              void add();
            }
          }}
          aria-label={t('findings.projectName')}
          placeholder={t('findings.projectName')}
          className="bg-field text-ink placeholder:text-field-hint h-7 min-w-0 flex-1 rounded-md px-2.5 text-[13px]"
        />
        <button
          type="button"
          disabled={!name.trim()}
          onClick={() => void add()}
          className="text-clay-text h-7 shrink-0 text-[13px] font-semibold disabled:opacity-50"
        >
          {t('findings.addProject')}
        </button>
      </div>
    );
  }

  const others = spaces.filter((one) => one.id !== spaceId);
  return (
    <DropdownMenu
      label={tested ? `${tested}. ${place}` : place}
      title={place}
      align="start"
      buttonRef={(node) => {
        if (!node || !gaveUp.current) return;
        gaveUp.current = false;
        node.focus();
      }}
      className="hover:bg-card flex h-7 max-w-[300px] items-center gap-2 rounded-md pr-2 text-[13px]"
      items={[
        ...itemsOf(spaceId),
        ...others.map((one, index) => ({
          key: one.id,
          label: one.name,
          separatorBefore: index === 0,
          items: itemsOf(one.id),
        })),
      ]}
    >
      {namesSpace ? <SpacePill space={space} /> : space && <SpaceDot color={space.color} />}
      <span className={`truncate ${project || tested ? '' : 'text-ink-2'}`}>
        {tested ?? project?.name ?? t('findings.noProject')}
      </span>
      <span aria-hidden="true" className="text-ink-2 text-[10px]">
        ▾
      </span>
    </DropdownMenu>
  );
}
