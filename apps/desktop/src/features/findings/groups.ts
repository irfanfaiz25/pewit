import type { Finding, Project } from '@/lib/ipc/findings';

/** The three views of the list. Drafts wait on top of what is not done. */
export const FILTERS = ['open', 'fixed', 'done'] as const;
export type Filter = (typeof FILTERS)[number];

export const inFilter = (finding: Finding, filter: Filter) =>
  finding.state === filter || (filter === 'open' && finding.state === 'draft');

export function countsOf(findings: readonly Finding[]): Record<Filter, number> {
  const counts = { open: 0, fixed: 0, done: 0 };
  for (const finding of findings) counts[finding.state === 'draft' ? 'open' : finding.state] += 1;
  return counts;
}

/** Whether it cannot wait. Once it is done the mark says nothing (D-175). */
export const isUrgent = (finding: Finding) => finding.urgent && finding.state !== 'done';

/** Whether every word of the search is somewhere in the finding. */
export function matches(finding: Finding, search: string): boolean {
  const text =
    `${finding.title} ${finding.expected} ${finding.app} ${finding.address} ${finding.pageTitle}`.toLocaleLowerCase();
  return search
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface Group {
  key: string;
  kind: 'waiting' | 'drafts' | 'project' | 'none';
  project: Project | null;
  findings: Finding[];
}

/**
 * The findings under their headings: those a developer waits for an answer about (D-187), drafts, then each project by name, then those without one. In each, what is urgent comes
 * first; otherwise the order stays.
 */
export function groupsOf(findings: readonly Finding[], projects: readonly Project[]): Group[] {
  const known = new Map(projects.map((project) => [project.id, project]));
  const groups = new Map<string, Group>();
  for (const finding of findings) {
    const project = (finding.projectId && known.get(finding.projectId)) || null;
    const kind = finding.waiting
      ? 'waiting'
      : finding.state === 'draft'
        ? 'drafts'
        : project
          ? 'project'
          : 'none';
    const key = kind === 'project' && project ? project.id : kind;
    const group = groups.get(key);
    if (group) group.findings.push(finding);
    else {
      groups.set(key, {
        key,
        kind,
        project: kind === 'project' ? project : null,
        findings: [finding],
      });
    }
  }
  for (const group of groups.values())
    group.findings.sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)));
  const place = { waiting: 0, drafts: 1, project: 2, none: 3 };
  return [...groups.values()].sort(
    (a, b) =>
      place[a.kind] - place[b.kind] ||
      (a.project?.name ?? '').localeCompare(b.project?.name ?? '', undefined, { numeric: true }),
  );
}

/** The groups cut to the first `count` findings, for a list that mounts a page at a time. */
export function firstOf(groups: readonly Group[], count: number): Group[] {
  const shown: Group[] = [];
  let left = count;
  for (const group of groups) {
    if (left <= 0) break;
    shown.push({ ...group, findings: group.findings.slice(0, left) });
    left -= group.findings.length;
  }
  return shown;
}
