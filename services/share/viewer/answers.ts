// What developers answered to a list of findings (D-157), and what that makes of the list. Pure: the page draws the
// result, and the rule is the same one Pewit uses.

import type { SharedFinding } from './findings';

export type AnswerState = 'fixed' | 'open';

/** What a developer wrote with an answer (D-179). */
export type SayKind = 'question' | 'intended';

export interface Say {
  /** Made by the page, 16 random bytes: Pewit takes each text once, however often it is sent. */
  id: string;
  kind: SayKind;
  /** Who wrote it. Another developer may send it along with an answer of their own. */
  by: string;
  text: string;
}

export interface Answer {
  /** The round of the finding it is about; an answer to an earlier one says nothing any more. */
  round: number;
  state: AnswerState;
  /** A name somebody typed: a label, not proof. */
  by: string;
  /** Only sent when there is something to say, and only to a Pewit that can read it (`replies` in the list). */
  say?: Say;
}

/** The most characters of a name, and of a text. */
export const MAX_NAME = 60;
export const MAX_SAY = 400;

/**
 * What is never shown: control characters, those that turn the text around them, and halves of a character, which Pewit could not
 * read at all.
 */
const UNSEEN = /[\p{Cc}\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu;

const cut = (text: string, most: number) => [...text].slice(0, most).join('').trim();

/** A name as one line of visible text: no control characters, and none that turn the text around them. */
export function cleanName(raw: string): string {
  const line = raw.normalize('NFC').replace(UNSEEN, ' ').replace(/\s+/gu, ' ').trim();
  return cut(line, MAX_NAME);
}

/** A text of a few lines: cleaned like a name, but its line breaks stay, with at most one empty line between two others. */
export function cleanText(raw: string): string {
  const lines = raw
    .normalize('NFC')
    .replace(/\r\n?|[\u2028\u2029]/gu, '\n')
    .split('\n')
    .map((line) => line.replace(UNSEEN, ' ').trimEnd());
  return cut(
    lines
      .join('\n')
      .replace(/\n{3,}/gu, '\n\n')
      .trim(),
    MAX_SAY,
  );
}

const SAY_ID = /^[A-Za-z0-9_-]{22}$/;

/** A text as it was decrypted, or null when it is not one. `by` is who answered, when the text names nobody else. */
function readSay(data: unknown, by: string): Say | null {
  if (typeof data !== 'object' || data === null) return null;
  const { id, kind, text, by: writer = by } = data as Record<string, unknown>;
  if (typeof id !== 'string' || !SAY_ID.test(id) || typeof writer !== 'string') return null;
  if ((kind !== 'question' && kind !== 'intended') || typeof text !== 'string') return null;
  const clean = cleanText(text);
  return clean === '' ? null : { id, kind, by: cleanName(writer), text: clean };
}

/** An answer as it was decrypted, or null when it is not one. Version 2 is one with a text; Pewit has the same rules. */
export function readAnswer(text: string): Answer | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, round, state, by, say } = data as Record<string, unknown>;
  if ((v !== 1 && v !== 2) || typeof round !== 'number' || !Number.isInteger(round) || round < 1)
    return null;
  if ((state !== 'fixed' && state !== 'open') || typeof by !== 'string') return null;
  const answer: Answer = { round, state, by: cleanName(by) };
  if (v === 1) return answer;
  const said = readSay(say, answer.by);
  return said && { ...answer, say: said };
}

/** Version 1 as long as nothing is said, so an older Pewit reads it too. */
export function writeAnswer({ round, state, by, say }: Answer): string {
  if (!say) return JSON.stringify({ v: 1, round, state, by });
  const { id, kind, text } = say;
  const writer = say.by === by ? {} : { by: say.by };
  return JSON.stringify({ v: 2, round, state, by, say: { id, kind, ...writer, text } });
}

type SeenMark = { rev: string; answer: Answer | null } | undefined;

/**
 * An answer that takes the place of `mark`, with the text in that one when Pewit has not read it yet: the service keeps one answer
 * per finding, so the text would be lost. Until it is read there is no room for another.
 */
export function withUnread(item: SharedFinding, mark: SeenMark, next: Answer): Answer {
  const unread = mark && mark.rev !== item.seen ? mark.answer?.say : undefined;
  return unread ? { ...next, say: unread } : next;
}

/**
 * The finding with the answer on top. What the tester closed stays closed, and only an answer to this round counts that
 * Pewit had not read when it sent the list: otherwise an old one would undo what the tester did after it.
 */
export function withAnswer(item: SharedFinding, mark: SeenMark): SharedFinding {
  const answer = mark?.answer;
  if (!answer || item.state === 'done' || answer.round !== item.round) return item;
  if (mark.rev === item.seen) return item;
  return { ...item, state: answer.state, by: answer.state === 'fixed' ? answer.by : '' };
}

const NAME_KEY = 'pewit.share.name';

/** The name this browser kept, or an empty text. */
export function readName(storage: Storage | null): string {
  try {
    return cleanName(storage?.getItem(NAME_KEY) ?? '');
  } catch {
    return '';
  }
}

/** Keeps the name in this browser. One that refuses asks again on the next visit. */
export function saveName(storage: Storage | null, name: string): void {
  try {
    storage?.setItem(NAME_KEY, name);
  } catch {
    // Private mode or a full disk: it lasts until the page closes.
  }
}
