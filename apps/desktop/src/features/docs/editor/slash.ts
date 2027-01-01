import type { EditorState } from '@codemirror/state';
import type { CommandId } from './commandKeys';
import { insideNode } from './formatting';

/** One choice of the `/` menu, with words in English and Indonesian that find it. */
export interface SlashItem {
  id: CommandId;
  keywords: readonly string[];
}

/** The blocks the `/` menu offers, in the order it shows them until some are used more (15C, 21C, D-099). */
export const SLASH_ITEMS: readonly SlashItem[] = [
  { id: 'text', keywords: ['text', 'paragraph', 'plain', 'teks', 'paragraf', 'biasa'] },
  { id: 'h1', keywords: ['heading', 'title', 'h1', 'judul'] },
  { id: 'h2', keywords: ['heading', 'subtitle', 'h2', 'judul', 'subjudul'] },
  { id: 'h3', keywords: ['heading', 'h3', 'judul'] },
  { id: 'bullet', keywords: ['bullet', 'list', 'unordered', 'daftar', 'poin'] },
  { id: 'ordered', keywords: ['numbered', 'list', 'ordered', 'daftar', 'nomor', 'angka'] },
  { id: 'task', keywords: ['task', 'todo', 'checkbox', 'check', 'tugas', 'centang'] },
  { id: 'quote', keywords: ['quote', 'blockquote', 'kutipan'] },
  { id: 'codeBlock', keywords: ['code', 'block', 'snippet', 'kode', 'blok'] },
  { id: 'divider', keywords: ['divider', 'line', 'separator', 'rule', 'garis', 'pemisah'] },
  { id: 'table', keywords: ['table', 'grid', 'tabel'] },
];

/** For the text of a note only (D-200). */
export const SECRET_ITEM: SlashItem = {
  id: 'secret',
  keywords: ['secret', 'password', 'hide', 'rahasia', 'sandi', 'sembunyi'],
};

/** The items whose label or words start with what was typed after the `/`. */
export function filterSlash(
  items: readonly SlashItem[],
  query: string,
  labelOf: (id: CommandId) => string,
): SlashItem[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [...items];
  return items.filter((item) => {
    const label = labelOf(item.id).toLowerCase();
    const words = [...label.split(/\s+/), ...item.keywords];
    return label.startsWith(wanted) || words.some((word) => word.startsWith(wanted));
  });
}

/** Where the `/` menu may not open: inside code, a link or a table. */
const NO_MENU = ['InlineCode', 'FencedCode', 'CodeBlock', 'Link', 'URL', 'Autolink', 'Table'];

/**
 * The position of a `/` that was just typed and may open the menu: at the start of a line or
 * after a space, with the cursor right after it, outside code, links and tables. Null otherwise
 * (a `/` inside a path such as `a/b` stays text).
 */
export function slashStart(state: EditorState): number | null {
  const { main } = state.selection;
  if (!main.empty || main.head === 0) return null;
  const at = main.head - 1;
  if (state.sliceDoc(at, main.head) !== '/') return null;
  const line = state.doc.lineAt(at);
  if (at > line.from && !/\s/.test(state.sliceDoc(at - 1, at))) return null;
  if (NO_MENU.some((name) => insideNode(state, name))) return null;
  return at;
}

/**
 * What was typed after the `/` at `start`, while the menu stays open: null once the cursor left
 * the word (moved before it, onto another line, or past a space) or the `/` was deleted.
 */
export function slashQuery(state: EditorState, start: number): string | null {
  const { main } = state.selection;
  if (!main.empty || start >= state.doc.length + 1) return null;
  if (state.sliceDoc(start, start + 1) !== '/') return null;
  if (main.head <= start || state.doc.lineAt(main.head).number !== state.doc.lineAt(start).number) {
    return null;
  }
  const query = state.sliceDoc(start + 1, main.head);
  return /\s/.test(query) ? null : query;
}
