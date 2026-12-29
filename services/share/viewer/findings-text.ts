// A list of findings as text: for "Export, Markdown" and for an AI agent. Neither holds the link or its key.

import { isUrgent, stateName, type FindingStrings, type SharedFinding } from './findings';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The words the text for an agent uses, the same as Pewit's own (`findings.agent` in the app). */
export interface AgentStrings {
  intro: (title: string, count: number) => string;
  kinds: FindingStrings['kinds'];
  urgent: string;
  expected: string;
  returned: string;
  app: string;
  address: string;
  page: string;
  system: string;
  pictures: string;
}

/** Findings for an AI agent. It asks to talk about each one before code is changed, and says where the pictures are. */
export function agentText(title: string, items: SharedFinding[], t: AgentStrings): string {
  const parts = items.map((item, index) =>
    [
      `${index + 1}. [${t.kinds[item.kind]}${isUrgent(item) ? `, ${t.urgent}` : ''}] ${oneLine(item.title)}`,
      item.expected && `${t.expected}: ${oneLine(item.expected)}`,
      item.note && `${t.returned}: ${oneLine(item.note)}`,
      item.app && `${t.app}: ${oneLine(item.app)}`,
      item.address && `${t.address}: ${oneLine(item.address)}`,
      item.page && `${t.page}: ${oneLine(item.page)}`,
      item.system && `${t.system}: ${oneLine(item.system)}`,
    ]
      .filter(Boolean)
      .join('\n   '),
  );
  const end = items.some((item) => item.picture) ? `\n${t.pictures}\n` : '';
  return `${t.intro(oneLine(title), items.length)}\n\n${parts.join('\n\n')}\n${end}`;
}

/** The whole list as Markdown. What was typed is text: characters Markdown would read as syntax are escaped. */
export function findingsMarkdown(title: string, items: SharedFinding[], t: FindingStrings): string {
  const text = (raw: string) => oneLine(raw).replace(/([\\`*_[\]<>#|])/g, '\\$1');
  const lines = [`# ${text(title)}`, ''];
  items.forEach((item, index) => {
    lines.push(`## ${index + 1}. ${text(item.title)}`, '');
    const urgent = isUrgent(item) ? t.urgent : '';
    const about = [urgent, stateName(item, t), t.kinds[item.kind], item.project].filter(Boolean);
    lines.push(`- ${about.map(text).join(' · ')}`);
    if (item.note) lines.push(`- ${t.note}: ${text(item.note)}`);
    if (item.expected) lines.push(`- ${t.expected}: ${text(item.expected)}`);
    const place = [item.app, item.page, item.address, item.system].filter(Boolean);
    if (place.length > 0) lines.push(`- ${place.map(text).join(' · ')}`);
    lines.push('');
  });
  return lines.join('\n');
}
