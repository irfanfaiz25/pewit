import type { TFunction } from 'i18next';
import type { Finding, Project } from '@/lib/ipc/findings';
import { countsOf, isUrgent } from './groups';

/** The most titles of what is urgent; a chat is not a list. */
export const MAX_TITLES = 10;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * How a project or a Space stands, as plain text for a chat (D-186): "Checkout: 8 of 12 done, 3 ready to check, 2 urgent", and
 * under it what is urgent. The numbers are those of the list. Drafts are nobody else's business and never counted.
 */
export function summaryText(
  all: readonly Finding[],
  place: string,
  t: TFunction,
  /** Names the project of each title: for a Space, which has several. */
  projects: readonly Project[] = [],
): string {
  const findings = all.filter((finding) => finding.state !== 'draft');
  const name = oneLine(place);
  if (findings.length === 0) return t('findings.summary.none', { place: name });
  const counts = countsOf(findings);
  const returned = findings.filter((one) => one.state === 'open' && one.round > 1).length;
  const urgent = findings.filter(isUrgent);
  const parts = [
    t('findings.summary.done', { done: counts.done, count: findings.length }),
    counts.fixed > 0 && t('findings.summary.ready', { count: counts.fixed }),
    returned > 0 && t('findings.summary.returned', { count: returned }),
    urgent.length > 0 && t('findings.summary.urgent', { count: urgent.length }),
  ].filter(Boolean);
  const lines = [`${name}: ${parts.join(', ')}`];
  if (urgent.length > 0) {
    const nameOf = new Map(projects.map((project) => [project.id, oneLine(project.name)]));
    lines.push('', `${t('findings.urgent')}:`);
    for (const { title, projectId } of urgent.slice(0, MAX_TITLES)) {
      const project = projectId && nameOf.get(projectId);
      lines.push(`- ${oneLine(title)}${project ? ` (${project})` : ''}`);
    }
    if (urgent.length > MAX_TITLES)
      lines.push(`- ${t('findings.summary.more', { count: urgent.length - MAX_TITLES })}`);
  }
  return lines.join('\n');
}
