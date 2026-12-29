import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionLine } from '@/components/ui/ActionLine';
import { IconButton } from '@/components/ui/IconButton';
import { PillButton } from '@/components/ui/PillButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { usePanelSize } from '@/features/panel/panelSize';
import { MoreRows } from '@/features/todos/MoreRows';
import { usePagedList } from '@/features/todos/pagedList';
import { errorMessageKey } from '@/lib/ipc/data';
import { shareErrorKey } from '@/features/share/shareErrors';
import { ShareMenu } from '@/features/share/ShareMenu';
import type { SharesControl } from '@/features/share/useShares';
import { showsFindings } from '@/lib/ipc/share';
import type { Finding, Project } from '@/lib/ipc/findings';
import { CheckView } from './check/CheckView';
import { FindingRow } from './FindingRow';
import { GroupHead } from './GroupHead';
import { agentText } from './agentText';
import { summaryText } from './summary';
import { FILTERS, countsOf, firstOf, groupsOf, inFilter, matches } from './groups';
import type { FindingsState } from './useFindings';

interface FindingsSectionProps {
  state: FindingsState;
  /** The active Space. */
  space: { id: string; name: string } | null;
  shares: SharesControl;
  /** Lets a panel animate each part in; the default shows the part as it is. */
  reveal?: (index: number, node: ReactNode) => ReactNode;
}

const plain = (_index: number, node: ReactNode) => node;
/** From this many on, the list has a field to find one. */
const SEARCH_FROM = 12;
const COPIED_MS = 4000;
const PICTURES = 'image/png,image/jpeg,image/heic,image/heif';

/** The pictures among what was pasted or dropped. */
const picturesIn = (data: DataTransfer | null): File[] =>
  [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));

/**
 * The findings of the active Space by project (D-155), with what waits, what is ready to check and what is done, and the ways
 * to add one: a picture of the screen, a file, a drop, ⌘V, or words alone.
 */
export function FindingsSection({ state, space, shares, reveal = plain }: FindingsSectionProps) {
  const spaceName = space?.name ?? '';
  const { t } = useTranslation();
  const narrow = usePanelSize() === 'narrow';
  const { findings, projects, error, lastDeleted, addPictures, filter, setFilter, check, look } =
    state;
  const [returning, setReturning] = useState(false);
  const [search, setSearch] = useState('');
  const [dropping, setDropping] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => countsOf(findings), [findings]);
  const searchable = findings.length >= SEARCH_FROM;
  const wanted = searchable ? search.trim() : '';
  const groups = useMemo(
    () =>
      groupsOf(
        findings.filter((one) => inFilter(one, filter) && (!wanted || matches(one, wanted))),
        projects,
      ),
    [findings, projects, filter, wanted],
  );
  const total = groups.reduce((sum, group) => sum + group.findings.length, 0);
  const page = usePagedList(total, `${spaceName}:${filter}:${wanted}`);
  const sizes = new Map(groups.map((group) => [group.key, group.findings.length]));

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = picturesIn(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      void addPictures(files);
    };
    // WebKit offers Paste outside a field only when the page says it wants it.
    const onBeforePaste = (event: Event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('beforepaste', onBeforePaste);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('beforepaste', onBeforePaste);
    };
  }, [addPictures]);

  // The person looks at the findings, also when the panel comes back with them on show.
  useEffect(() => {
    look();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [look]);

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (items: Finding[], place: string) => {
    if (await state.copy(agentText(items, place, t)))
      setCopied(t('findings.copied', { count: items.length }));
  };
  /** How a project stands, or the whole Space, with its link when that works. */
  const copySummary = async (project: Project | null) => {
    if (!space) return;
    const text = project
      ? summaryText(
          findings.filter((one) => one.projectId === project.id),
          project.name,
          t,
        )
      : summaryText(findings, space.name, t, projects);
    const link = shares.enabled
      ? shares.forItem(project ? 'project' : 'findings', project?.id ?? space.id)
      : undefined;
    if (link?.state === 'active' && (await state.copyWithLink(link.id, text)))
      setCopied(t('findings.summary.copiedLink'));
    // A link that ended just now is no reason to copy nothing.
    else if (await state.copy(text)) setCopied(t('findings.summary.copied'));
  };
  // A link of this Space that still shows what was covered after it was made (D-162).
  const links = shares.shares.filter(
    (share) =>
      showsFindings(share.kind) &&
      (share.itemId === space?.id || projects.some((project) => project.id === share.itemId)),
  );
  const uncovered = links.find((share) => share.uncovered);
  const said = error
    ? t(errorMessageKey(error), { defaultValue: t('errors.unknown') })
    : shares.error
      ? t(shareErrorKey(shares.error), { defaultValue: t('errors.unknown') })
      : copied !== null
        ? copied
        : shares.notice
          ? t(`share.notice.${shares.notice.kind}`)
          : '';
  const wrong = error !== null || shares.error !== null;
  const placeOf = (project: Project | null) =>
    project ? `${spaceName} / ${project.name}` : spaceName;

  const onDrag = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDropping(true);
  };

  if (check.step || check.summary) {
    const outdated = links.filter((share) => share.state === 'active' && share.changed);
    return (
      <CheckView
        check={check}
        picture={state.picture}
        onOpenPage={state.openPage}
        onOpenPermission={state.openPermission}
        onUpdateLinks={
          outdated.length > 0
            ? () => {
                // One after the other: each says what became of it.
                void outdated.reduce<Promise<unknown>>(
                  (before, share) => before.then(() => shares.update(share)),
                  Promise.resolve(),
                );
              }
            : null
        }
      />
    );
  }
  const ready = filter === 'fixed' ? groups.flatMap((group) => group.findings) : [];

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={onDrag}
      onDragOver={onDrag}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        const files = picturesIn(event.dataTransfer);
        if (files.length > 0) void addPictures(files);
      }}
    >
      <h2 className="sr-only">{t('findings.title')}</h2>
      {findings.length > 0 && (
        <div className="mb-1 flex shrink-0 flex-wrap items-center gap-x-4">
          <SegmentedControl
            look="text"
            label={t('findings.filter.label')}
            options={FILTERS}
            value={filter}
            onChange={setFilter}
            optionLabel={(option) => `${t(`findings.filter.${option}`)}, ${counts[option]}`}
            renderOption={(option) => (
              <>
                {t(`findings.filter.${option}`)}
                <span className="ml-1.5 font-normal tabular-nums">{counts[option]}</span>
              </>
            )}
          />
          {searchable && (
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t('findings.search')}
              placeholder={t('findings.search')}
              className="bg-field text-ink placeholder:text-field-hint ml-auto h-7 w-36 min-w-0 rounded-md px-2.5 text-[12px]"
            />
          )}
          {space && (
            <div className={`flex min-w-0 items-center gap-1 ${searchable ? '' : 'ml-auto'}`}>
              <IconButton
                icon="message"
                label={t('findings.summary.copyOf', { name: space.name })}
                tip={t('findings.summary.copy')}
                onClick={() => void copySummary(null)}
              />
              <ShareMenu
                kind="findings"
                itemId={space.id}
                title={space.name}
                shares={shares}
                createLabel={t('share.findings.createSpace')}
                label={t('share.findings.menu', { name: space.name })}
                compact
                quiet
              />
            </div>
          )}
        </div>
      )}

      {ready.length > 0 && (
        <div className="mb-1 flex shrink-0 items-center gap-2 py-1">
          <PillButton size="sm" tone="ember" onClick={() => check.start(ready)}>
            {t('findings.check.start', { count: ready.length })}
          </PillButton>
          <PillButton size="sm" onClick={() => setReturning(true)}>
            {t('findings.check.returnAll')}
          </PillButton>
        </div>
      )}
      <ul
        aria-label={t('findings.title')}
        className="-mx-2 flex min-h-0 flex-col gap-1 overflow-y-auto"
      >
        {total === 0 && !state.loading && (
          <li className="text-ink-2 px-2 py-3 text-[14px]">
            {wanted
              ? t('findings.noMatch')
              : findings.length === 0
                ? t('findings.empty')
                : t(`findings.emptyIn.${filter}`)}
          </li>
        )}
        {firstOf(groups, page.shown).map((group, index) => (
          <li key={group.key} className="flex shrink-0 flex-col">
            <GroupHead
              group={group}
              count={sizes.get(group.key) ?? 0}
              onCopy={() => {
                const all = groups.find((one) => one.key === group.key)?.findings ?? [];
                void copy(all, placeOf(group.project));
              }}
              onCopySummary={() => void copySummary(group.project)}
              onRename={async (name) =>
                group.project ? state.renameProject(group.project, name) : true
              }
              onDelete={() => setDeleting(group.project)}
              share={
                group.project && (
                  <ShareMenu
                    kind="project"
                    itemId={group.project.id}
                    title={group.project.name}
                    shares={shares}
                    createLabel={t('share.findings.createProject')}
                    label={t('share.findings.menu', { name: group.project.name })}
                    compact
                    quiet
                  />
                )
              }
            />
            {reveal(
              2 + Math.min(index, 4),
              <ul className="flex flex-col">
                {group.findings.map((finding) => (
                  <FindingRow
                    key={finding.id}
                    finding={finding}
                    project={
                      group.kind === 'waiting'
                        ? projects.find((one) => one.id === finding.projectId)?.name
                        : undefined
                    }
                    thumb={state.thumb}
                    onOpen={() => state.open(finding)}
                    onAct={(action) => state.act(finding, action)}
                    onUrgent={(urgent) => state.setUrgent(finding, urgent)}
                    onDelete={() => state.remove(finding)}
                    onOpenPage={() => state.openPage(finding)}
                    onCopy={() => void copy([finding], placeOf(group.project))}
                    onReply={(text) => state.reply(finding, text)}
                  />
                ))}
              </ul>,
            )}
          </li>
        ))}
        {page.remaining > 0 && (
          <li>
            <MoreRows
              count={page.remaining}
              onMore={page.more}
              label={t('findings.moreRows', { count: page.remaining })}
            />
          </li>
        )}
      </ul>

      {uncovered && (
        <ActionLine
          actions={[{ label: t('share.update'), onSelect: () => void shares.update(uncovered) }]}
        >
          {t('share.findings.uncovered', { title: uncovered.title })}
        </ActionLine>
      )}
      {returning && ready.length > 0 && (
        <ActionLine
          actions={[
            {
              label: t('findings.check.return'),
              onSelect: () => {
                state.returnAll(ready);
                setReturning(false);
              },
            },
            { label: t('findings.cancel'), onSelect: () => setReturning(false) },
          ]}
        >
          {t('findings.check.returnAllAsk', { count: ready.length })}
        </ActionLine>
      )}
      {deleting && (
        <ActionLine
          actions={[
            {
              label: t('findings.deleteProject'),
              onSelect: () => {
                state.removeProject(deleting);
                setDeleting(null);
              },
            },
            { label: t('findings.cancel'), onSelect: () => setDeleting(null) },
          ]}
        >
          {t('findings.deleteProjectAsk', { name: deleting.name })}
        </ActionLine>
      )}
      {lastDeleted && (
        <ActionLine actions={[{ label: t('findings.undo'), onSelect: state.undoDelete }]}>
          {t('findings.deleted', { title: lastDeleted.title || t('findings.untitled') })}
        </ActionLine>
      )}

      <div className="relative mt-auto shrink-0 pt-3">
        {reveal(
          7,
          <div className="flex flex-wrap items-center gap-2">
            <PillButton tone="ember" onClick={state.capture}>
              {t('findings.new')}
            </PillButton>
            {narrow ? (
              <IconButton icon="edit" label={t('findings.write')} onClick={state.write} />
            ) : (
              <PillButton onClick={state.write}>{t('findings.write')}</PillButton>
            )}
            <IconButton
              icon="image"
              label={t('findings.addPictures')}
              tip={t('findings.addPicturesTip')}
              onClick={() => file.current?.click()}
            />
            <input
              ref={file}
              type="file"
              accept={PICTURES}
              multiple
              hidden
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                // The same file can be chosen again.
                event.target.value = '';
                if (files.length > 0) void addPictures(files);
              }}
            />
            <p
              role={wrong ? 'alert' : 'status'}
              className={`min-w-0 text-[12px] ${narrow ? 'basis-full empty:hidden' : 'flex-1 truncate text-right'} ${wrong ? 'text-warning' : 'text-ink-2'}`}
            >
              {said}
            </p>
          </div>,
        )}
      </div>

      {dropping && (
        <div className="bg-paper/90 border-clay pointer-events-none absolute inset-0 grid place-items-center rounded-xl border-2 border-dashed text-[14px] font-semibold">
          {t('findings.drop')}
        </div>
      )}
    </div>
  );
}
