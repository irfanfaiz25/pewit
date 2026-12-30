import { syntaxTree } from '@codemirror/language';
import { EditorSelection, type EditorState, type TransactionSpec } from '@codemirror/state';

/** A `[text](address)` link the selection is in. */
export interface LinkSpan {
  from: number;
  to: number;
  textFrom: number;
  textTo: number;
  urlFrom: number;
  urlTo: number;
  url: string;
}

/** The link around the main selection, if both ends are inside the same one. */
export function linkAround(state: EditorState): LinkSpan | null {
  const { from, to } = state.selection.main;
  for (let node = syntaxTree(state).resolveInner(from, 1); ;) {
    if (node.name === 'Link' && node.from <= from && node.to >= to) {
      const marks = node.getChildren('LinkMark');
      const url = node.getChild('URL');
      const open = marks[0];
      const close = marks[1];
      if (!url || !open || !close) return null;
      return {
        from: node.from,
        to: node.to,
        textFrom: open.to,
        textTo: close.from,
        urlFrom: url.from,
        urlTo: url.to,
        url: state.sliceDoc(url.from, url.to),
      };
    }
    if (!node.parent) return null;
    node = node.parent;
  }
}

/**
 * What a typed address becomes in the Markdown: web addresses and `mailto:` as they are, a bare
 * domain (`example.com/a`) as `https://…`, a `#heading` as it is. Spaces and brackets are encoded so
 * the link stays one piece. Null when it is none of these (no `javascript:`, `file:` or app schemes).
 */
export function normalizeLink(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const encode = (value: string) =>
    value.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  if (text.startsWith('#')) return text.length > 1 ? encode(text) : null;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(text)) return text;
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return encode(withScheme);
  } catch {
    return null;
  }
}

/**
 * Sets the link of the selection to `url` (already normalised): changes the address of the link
 * it is in, or wraps the selected text as `[text](url)`. The link text ends up selected.
 */
export function applyLink(state: EditorState, url: string): TransactionSpec {
  const current = linkAround(state);
  if (current) {
    return {
      changes: { from: current.urlFrom, to: current.urlTo, insert: url },
      selection: EditorSelection.range(current.textFrom, current.textTo),
    };
  }
  const { from, to } = state.selection.main;
  const text = state.sliceDoc(from, to);
  return {
    changes: { from, to, insert: `[${text}](${url})` },
    selection: EditorSelection.range(from + 1, from + 1 + text.length),
  };
}

/** Takes the link away and keeps its text, selected. */
export function removeLink(state: EditorState): TransactionSpec | null {
  const current = linkAround(state);
  if (!current) return null;
  const text = state.sliceDoc(current.textFrom, current.textTo);
  return {
    changes: { from: current.from, to: current.to, insert: text },
    selection: EditorSelection.range(current.from, current.from + text.length),
  };
}

/** Words for between the brackets of a link: a bracket of their own would end it. */
export const linkWords = (words: string): string => words.replace(/(?<!\\)([[\]])/g, '\\$1');
