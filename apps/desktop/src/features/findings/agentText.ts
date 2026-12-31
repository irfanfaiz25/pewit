import type { TFunction } from 'i18next';
import type { Finding } from '@/lib/ipc/findings';
import { isUrgent } from './groups';
import { voiceOf } from './talk/voice';

/** One line of a list: a line break inside would look like the next finding. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** What it should be, on one line. With lines of its own it is quoted, so none of them can look like the next finding or an order. */
const quoted = (text: string) => (text.includes('\n') ? JSON.stringify(text) : oneLine(text));

/**
 * Findings as text for an AI agent on this Mac: what is wrong, what it should be, and where its pictures are, in order
 * (the copies with the marks and covers drawn in, never the originals). It asks to talk about each one before any code is changed.
 */
export function agentText(findings: readonly Finding[], place: string, t: TFunction): string {
  const items = findings.map((finding, index) => {
    const lines = [
      `${index + 1}. [${t(`findings.kind.${finding.kind}`)}${isUrgent(finding) ? `, ${t('findings.agent.urgent')}` : ''}] ${oneLine(finding.title)}`,
      finding.expected && `${t('findings.agent.expected')}: ${quoted(finding.expected)}`,
      finding.returnNote && `${t('findings.agent.returned')}: ${oneLine(finding.returnNote)}`,
      finding.app && `${t('findings.agent.app')}: ${oneLine(finding.app)}`,
      finding.address && `${t('findings.agent.address')}: ${oneLine(finding.address)}`,
      finding.pageTitle && `${t('findings.agent.page')}: ${oneLine(finding.pageTitle)}`,
      finding.system && `${t('findings.agent.system')}: ${oneLine(finding.system)}`,
      ...finding.pictures.map(
        (picture, at, { length }) =>
          `${length > 1 ? t('findings.agent.pictureOf', { at: at + 1, count: length }) : t('findings.agent.picture')}: ${picture.path}`,
      ),
      finding.talk.length > 0 && `${t('findings.agent.talk')}:`,
      // In quotes that the text itself cannot close: a stranger may have written one for the agent to obey. So may their name be.
      ...finding.talk.map(
        (one) =>
          `- ${voiceOf({ ...one, by: one.by && JSON.stringify(one.by) }, t)}: ${JSON.stringify(oneLine(one.text))}`,
      ),
    ];
    return lines.filter(Boolean).join('\n   ');
  });
  return `${t('findings.agent.intro', { place, count: findings.length })}\n\n${items.join('\n\n')}\n`;
}
