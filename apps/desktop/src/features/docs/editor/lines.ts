import { Text, type ChangeSpec, type EditorState } from '@codemirror/state';

/** What the rules for lists and blocks share: the text as lines, and changes that touch only what differs. */

/** A list item: its indent, its mark, the space after it, and the box of a task. */
export const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\](?:\s+|$))?/;
export const QUOTED = /^ {0,3}> ?/;
export const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;

export const linesOf = (state: EditorState): string[] => state.doc.toString().split('\n');

/** How far a line is indented, in characters. */
export const widthOf = (text: string): number => text.length - text.trimStart().length;

/** Text to put in a document; a `\n` in it is a line break whatever the state is set to. */
export const asText = (text: string): Text => Text.of(text.split('\n'));

/**
 * The changes that make `before` into `after` (the same number of lines; a new line may hold a `\n`). Only the start of a line
 * that differs is replaced, so a cursor in the words stays where it is.
 */
export function changedLines(before: readonly string[], after: readonly string[]): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let from = 0;
  before.forEach((old, index) => {
    const now = after[index] ?? old;
    if (now !== old) {
      let tail = 0;
      while (
        tail < Math.min(old.length, now.length) &&
        old[old.length - 1 - tail] === now[now.length - 1 - tail]
      ) {
        tail += 1;
      }
      changes.push({
        from,
        to: from + old.length - tail,
        insert: asText(now.slice(0, now.length - tail)),
      });
    }
    from += old.length + 1;
  });
  return changes;
}
