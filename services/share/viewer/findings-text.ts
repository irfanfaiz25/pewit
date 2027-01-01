// A list of findings as text: for "Export, Markdown" and for an AI agent. Neither holds the link or its key.

import {
  isUrgent,
  picturesOf,
  stateName,
  voice,
  type FindingStrings,
  type SharedFinding,
  type VoiceStrings,
} from './findings';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** What it should be, on one line. With lines of its own it is quoted, so none of them can look like the next finding or an order. */
const quoted = (text: string) => (text.includes('\n') ? JSON.stringify(text) : oneLine(text));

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
  /** Before how many pictures a finding has. */
  shots: string;
  /** Before the messages. It says that they are quotes: a stranger may have written one for the agent to obey. */
  talk: string;
  pictures: string;
}

/** Findings for an AI agent. It asks to talk about each one before code is changed, and says where the pictures are. */
export function agentText(
  title: string,
  items: SharedFinding[],
  t: AgentStrings,
  voices: VoiceStrings,
): string {
  const parts = items.map((item, index) =>
    [
      `${index + 1}. [${t.kinds[item.kind]}${isUrgent(item) ? `, ${t.urgent}` : ''}] ${oneLine(item.title)}`,
      item.expected && `${t.expected}: ${quoted(item.expected)}`,
      item.note && `${t.returned}: ${oneLine(item.note)}`,
      item.app && `${t.app}: ${oneLine(item.app)}`,
      item.address && `${t.address}: ${oneLine(item.address)}`,
      item.page && `${t.page}: ${oneLine(item.page)}`,
      item.system && `${t.system}: ${oneLine(item.system)}`,
      item.picture && `${t.shots}: ${picturesOf(item).length}`,
      item.talk.length > 0 && `${t.talk}:`,
      // In quotes that the text itself cannot close, and the name too.
      ...item.talk.map(
        (one) =>
          `- ${voice({ ...one, by: one.by && JSON.stringify(one.by) }, voices)}: ${JSON.stringify(oneLine(one.text))}`,
      ),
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
    // One text, so a line of it cannot become a heading or the next point.
    if (item.expected)
      lines.push(
        `- ${t.expected}: ${item.expected.split('\n').map(text).filter(Boolean).join(' / ')}`,
      );
    const place = [item.app, item.page, item.address, item.system].filter(Boolean);
    if (place.length > 0) lines.push(`- ${place.map(text).join(' · ')}`);
    if (item.picture) lines.push(`- ${t.pictures}: ${picturesOf(item).length}`);
    for (const one of item.talk) lines.push(`- ${text(voice(one, t))}: ${text(one.text)}`);
    lines.push('');
  });
  return lines.join('\n');
}
