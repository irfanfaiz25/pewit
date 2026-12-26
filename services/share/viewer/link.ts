// Everything the page asks of the service, all of it at its own address. The key stays here: what goes out is an id, an
// encrypted answer and the token made from the key.

import { answerAad, fileAad, fromBase64Url, markToken, open, seal } from '../format.mjs';
import { readAnswer, writeAnswer, type Answer } from './answers';

/** Why something could not be done. `gone`: the link ended. `refused`: it takes no answers. `conflict`: another came first. */
export type Trouble = 'gone' | 'offline' | 'refused' | 'conflict' | 'busy' | 'error';

export class LinkError extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}

const TROUBLES: Record<number, Trouble> = {
  403: 'refused',
  404: 'gone',
  409: 'conflict',
  429: 'busy',
};
/** Longer than any answer of a working connection takes, so a page never waits for good. */
const PATIENCE_MS = 30_000;

async function ask(id: string, part = '', init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/shares/${id}${part}`, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(PATIENCE_MS),
      ...init,
    });
  } catch {
    throw new LinkError('offline');
  }
  if (response.ok || response.status === 304) return response;
  throw new LinkError(TROUBLES[response.status] ?? 'error');
}

/** The body, where a connection that breaks halfway counts as none. */
async function bytes(response: Response): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new LinkError('offline');
  }
}

export interface LoadedShare {
  /** What was shared, still encrypted. */
  blob: Uint8Array;
  expiresAt: number;
}

export async function loadShare(id: string): Promise<LoadedShare> {
  const response = await ask(id);
  return {
    blob: await bytes(response),
    expiresAt: Number(response.headers.get('x-pewit-expires-at')),
  };
}

/** The payload of a link as text. Throws for a wrong key and for a changed blob alike, on purpose. */
export async function openShare(key: Uint8Array, blob: Uint8Array): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true }).decode(await open(key, blob));
}

/** An answer at the service. One that does not open still has its revision: it can be replaced. */
export interface Mark {
  rev: string;
  answer: Answer | null;
}

export interface FindingsLink {
  list(): Promise<{ text: string; expiresAt: number }>;
  marks(): Promise<ReadonlyMap<string, Mark>>;
  /** Stores an answer in place of the one that was seen (`null`: there was none). */
  answer(finding: string, answer: Answer, seen: string | null): Promise<Mark>;
  /** The bytes of a picture, decrypted. */
  picture(file: string): Promise<Uint8Array<ArrayBuffer>>;
}

export function findingsLink(id: string, key: Uint8Array): FindingsLink {
  let tag: string | null = null;
  let marks = new Map<string, Mark>();
  let token: Promise<string> | undefined;

  const openMark = async (finding: string, blob: string, rev: string): Promise<Mark> => {
    const before = marks.get(finding);
    if (before?.rev === rev) return before;
    try {
      const plain = await open(key, fromBase64Url(blob), answerAad(id, finding));
      return { rev, answer: readAnswer(new TextDecoder().decode(plain)) };
    } catch {
      return { rev, answer: null };
    }
  };

  return {
    async list() {
      const { blob, expiresAt } = await loadShare(id);
      return { text: await openShare(key, blob), expiresAt };
    },
    async marks() {
      const response = await ask(
        id,
        '/marks',
        tag === null ? {} : { headers: { 'if-none-match': tag } },
      );
      if (response.status === 304) return marks;
      let found: { marks: { key: string; answer: string; rev: string }[] };
      try {
        found = (await response.json()) as typeof found;
      } catch {
        throw new LinkError('offline');
      }
      const read = await Promise.all(
        found.marks.map(
          async (mark) => [mark.key, await openMark(mark.key, mark.answer, mark.rev)] as const,
        ),
      );
      marks = new Map(read);
      tag = response.headers.get('etag');
      return marks;
    },
    async answer(finding, answer, seen) {
      const blob = await seal(
        key,
        new TextEncoder().encode(writeAnswer(answer)),
        undefined,
        answerAad(id, finding),
      );
      token ??= markToken(key);
      const response = await ask(id, `/marks/${finding}`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${await token}`,
          'content-type': 'application/octet-stream',
          ...(seen === null ? { 'if-none-match': '*' } : { 'if-match': `"${seen}"` }),
        },
        body: blob,
      });
      const { rev } = (await response.json().catch(() => {
        throw new LinkError('offline');
      })) as { rev: string };
      const mark = { rev, answer };
      marks = new Map(marks).set(finding, mark);
      return mark;
    },
    async picture(file) {
      const blob = await bytes(await ask(id, `/files/${file}`));
      return new Uint8Array(await open(key, blob, fileAad(file)));
    },
  };
}
