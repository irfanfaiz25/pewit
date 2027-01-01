// The page of a list of findings, put together (19G). It is a script of its own, fetched only for such a link, so somebody
// who opens a doc does not wait for it (`main.ts` loads it, `scripts/build-viewer.mjs` names it).

import { buildBoard } from './board';
import { boardStrings } from './board-strings';
import { draftsOf } from './drafts';
import type { ExportSource } from './export';
import { parseFindings } from './findings';
import { findingsLink } from './link';
import { pictureStore } from './pictures';
import { recordingStore } from './recordings';

/** How long the page waits for the answers before it shows the list without them. */
const ANSWERS_MS = 1500;

export interface FindingsPageOptions {
  id: string;
  key: Uint8Array;
  expiresAt: number;
  storage: Storage | null;
  language: string;
  /** What every page has: the row of options, and the foot with the end date. */
  tools: (source: Omit<ExportSource, 'strings'>) => HTMLElement;
  footer: (expiresAt: number) => HTMLElement;
}

/** The page's parts in order, or why there is nothing to show. */
export async function openFindings(
  text: string,
  options: FindingsPageOptions,
): Promise<HTMLElement[] | 'preparing' | 'incomplete'> {
  const list = parseFindings(text);
  if (list === null) return 'incomplete';
  if (list.preparing) return 'preparing';

  const { id, key, storage, language } = options;
  const link = findingsLink(id, key);
  const setTitle = (title: string) => {
    document.title = title || 'Pewit';
  };
  let foot = options.footer(options.expiresAt);
  const board = buildBoard(list, {
    link,
    pictures: pictureStore(link.picture),
    // A piece of a recording is a file like a picture: the same address, and encrypted the same way.
    recordings: recordingStore(link.picture),
    language,
    storage,
    drafts: draftsOf(storage, id),
    changed: (newer, expiresAt) => {
      setTitle(newer.title);
      const next = options.footer(expiresAt);
      foot.replaceWith(next);
      foot = next;
    },
  });
  setTitle(list.title);
  const tools = options.tools({
    markdown: board.markdown,
    title: list.title,
    ready: { wait: board.picturesReady, saying: boardStrings(language).preparingPdf },
  });
  tools.append(board.agentButton);
  board.head.append(tools);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') board.lookedAt();
  });
  window.addEventListener('focus', board.lookedAt);
  window.addEventListener('online', board.lookedAt);

  // The answers first, so the cards do not change under the reader's eyes; a slow answer does not hold the page up.
  await Promise.race([board.start(), new Promise((resolve) => setTimeout(resolve, ANSWERS_MS))]);
  return [board.head, board.bar, board.article, foot];
}
