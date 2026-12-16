/** A checklist line of a note: `- [ ] buy milk`, `* [x] done`, `[ ] plain`, indented or not. */
const CHECKLIST_LINE = /^\s*(?:[-*+]\s+)?\[[ xX]\](?:\s|$)/;

/**
 * The checklist of a note (its `- [ ]` lines, indents kept so nested items stay steps), or null
 * when it has none. "Make tasks" on a whole note uses this, so the prose around a list stays out.
 */
export function checklistOf(body: string): string | null {
  const lines = body.split(/\r?\n/).filter((line) => CHECKLIST_LINE.test(line));
  return lines.length > 0 ? lines.join('\n') : null;
}
