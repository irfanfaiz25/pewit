// What developers answered to a list of findings (D-157), and what that makes of the list. Pure: the page draws the
// result, and the rule is the same one Pewit uses.

import type { SharedFinding } from './findings';

export type AnswerState = 'fixed' | 'open';

export interface Answer {
  /** The round of the finding it is about; an answer to an earlier one says nothing any more. */
  round: number;
  state: AnswerState;
  /** A name somebody typed: a label, not proof. */
  by: string;
}

/** The most characters of a name. */
export const MAX_NAME = 60;

/** A name as one line of visible text: no control characters, and none that turn the text around them. */
export function cleanName(raw: string): string {
  const line = raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...line].slice(0, MAX_NAME).join('').trim();
}

/** An answer as it was decrypted, or null when it is not one. */
export function readAnswer(text: string): Answer | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, round, state, by } = data as Record<string, unknown>;
  if (v !== 1 || typeof round !== 'number' || !Number.isInteger(round) || round < 1) return null;
  if ((state !== 'fixed' && state !== 'open') || typeof by !== 'string') return null;
  return { round, state, by: cleanName(by) };
}

export const writeAnswer = ({ round, state, by }: Answer): string =>
  JSON.stringify({ v: 1, round, state, by });

/**
 * The finding with the answer on top. What the tester closed stays closed, and only an answer to this round counts that
 * Pewit had not read when it sent the list: otherwise an old one would undo what the tester did after it.
 */
export function withAnswer(
  item: SharedFinding,
  mark: { rev: string; answer: Answer | null } | undefined,
): SharedFinding {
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
