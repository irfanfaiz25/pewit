// How 1.0.0-beta.20 and the page of its time read a list and an answer, copied from its tag and never changed: links live for up
// to 30 days, so what is made today has to work with them (D-174). Taken out once nobody has beta.20 any more.

/** The most findings a list holds. Pewit stops at the same number. */
export const MAX_FINDINGS = 500;

export type FindingState = 'open' | 'fixed' | 'done';
export type FindingKind = 'issue' | 'idea' | 'question';

export interface SharedPicture {
  file: string;
  width: number;
  height: number;
}

export interface SharedFinding {
  key: string;
  kind: FindingKind;
  title: string;
  expected: string;
  note: string;
  project: string;
  app: string;
  address: string;
  page: string;
  system: string;
  foundAt: number;
  state: FindingState;
  round: number;
  by: string;
  /** The answer that is in `state` already (D-164). It says nothing any more, whatever the tester did since. */
  seen: string | null;
  picture: SharedPicture | null;
}

export interface SharedFindings {
  v: 4;
  kind: 'findings';
  title: string;
  sharedAt: number;
  answers: boolean;
  /** Its pictures are still on their way; there is nothing to show yet. */
  preparing: boolean;
  items: SharedFinding[];
}

const KEY = /^[0-9a-f]{16}$/;
const FILE = /^[A-Za-z0-9_-]{1,64}$/;
const isOneOf = <T extends string>(value: unknown, all: readonly T[]): value is T =>
  all.includes(value as T);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** The picture of a finding, null when it has none, or undefined when it is not what Pewit makes. */
function readPicture(value: unknown): SharedPicture | null | undefined {
  if (value === undefined) return null;
  if (typeof value !== 'object' || value === null) return undefined;
  const { file, width, height } = value as Record<string, unknown>;
  if (typeof file !== 'string' || !FILE.test(file) || !isCount(width) || !isCount(height))
    return undefined;
  return { file, width, height };
}

const TEXTS = ['expected', 'note', 'project', 'app', 'address', 'page', 'system', 'by'] as const;

/** One finding, or null when it is not what Pewit makes. */
function readFinding(value: unknown): SharedFinding | null {
  if (typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const { key, kind, title, foundAt, state, round } = data;
  if (typeof key !== 'string' || !KEY.test(key) || typeof title !== 'string') return null;
  if (!isOneOf(kind, ['issue', 'idea', 'question'])) return null;
  if (!isOneOf(state, ['open', 'fixed', 'done'])) return null;
  if (typeof foundAt !== 'number' || !isCount(round)) return null;
  const picture = readPicture(data['picture']);
  if (picture === undefined) return null;
  const texts: Record<(typeof TEXTS)[number], string> = {
    ...{ expected: '', note: '', project: '', app: '', address: '', page: '', system: '', by: '' },
  };
  for (const name of TEXTS) {
    const text = data[name] ?? '';
    if (typeof text !== 'string') return null;
    texts[name] = text;
  }
  const seen = data['seen'] ?? null;
  if (seen !== null && typeof seen !== 'string') return null;
  return { key, kind, title, foundAt, state, round, seen, picture, ...texts };
}

/** A version 4 payload, or null when it is not one this page understands. */
export function parseFindings(text: string): SharedFindings | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, kind, title, sharedAt, answers, preparing, items } = data as Record<string, unknown>;
  if (v !== 4 || kind !== 'findings' || typeof title !== 'string') return null;
  if (typeof sharedAt !== 'number' || typeof answers !== 'boolean') return null;
  if (!Array.isArray(items) || items.length > MAX_FINDINGS) return null;
  const found: SharedFinding[] = [];
  const keys = new Set<string>();
  for (const value of items) {
    const item = readFinding(value);
    if (item === null || keys.has(item.key)) return null;
    keys.add(item.key);
    found.push(item);
  }
  return { v, kind, title, sharedAt, answers, preparing: preparing === true, items: found };
}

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

export const writeAnswer = ({ round, state, by }: Answer): string =>
  JSON.stringify({ v: 1, round, state, by });
