// What a developer is writing about a finding, kept in this browser until it is sent (D-187): a page that is closed, a
// connection that drops or somebody who was quicker never costs a text. One per finding, and only for this link.

import { MAX_SAY, type SayKind } from './answers';

export interface Draft {
  kind: SayKind;
  text: string;
  /** The id it was sent with, when it may have arrived without the page hearing of it. A changed text is another one. */
  sent?: string;
}

export interface Drafts {
  get: (finding: string) => Draft | undefined;
  /** An empty text is none. */
  set: (finding: string, draft: Draft) => void;
  drop: (finding: string) => void;
  keys: () => string[];
}

/** More than can be sent, so that a text that is too long is still there to be made shorter. */
const MAX_KEPT = MAX_SAY * 10;

function readDraft(value: unknown): Draft | null {
  if (typeof value !== 'object' || value === null) return null;
  const { kind, text, sent } = value as Record<string, unknown>;
  if ((kind !== 'question' && kind !== 'intended') || typeof text !== 'string') return null;
  return { kind, text, ...(typeof sent === 'string' && { sent }) };
}

export function draftsOf(storage: Storage | null, link: string): Drafts {
  const place = `pewit.share.draft.${link}`;
  let kept = new Map<string, Draft>();
  /** Whether the browser has all of it. If not, what is here counts. */
  let stored = true;
  /** Another tab of the same link may have written meanwhile. */
  const read = () => {
    if (!storage || !stored) return;
    try {
      const data: unknown = JSON.parse(storage.getItem(place) ?? '{}');
      const found = new Map<string, Draft>();
      for (const [finding, value] of Object.entries(data ?? {})) {
        const draft = readDraft(value);
        if (draft) found.set(finding, draft);
      }
      kept = found;
    } catch {
      // Not ours, or a browser that keeps nothing: what is here stays.
    }
  };
  read();
  const save = () => {
    try {
      if (kept.size === 0) storage?.removeItem(place);
      else storage?.setItem(place, JSON.stringify(Object.fromEntries(kept)));
      stored = true;
    } catch {
      // Private mode or a full disk: it lasts until the page closes.
      stored = false;
    }
  };
  const drop = (finding: string) => {
    read();
    if (kept.delete(finding)) save();
  };
  return {
    get: (finding) => kept.get(finding),
    set(finding, draft) {
      if (draft.text.trim() === '') return drop(finding);
      read();
      kept.set(finding, { ...draft, text: draft.text.slice(0, MAX_KEPT) });
      save();
    },
    drop,
    keys: () => [...kept.keys()],
  };
}
