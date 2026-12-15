import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * The address to open for a link, or null when it must not be opened from the editor. Only
 * absolute web addresses (http and https) qualify: no `file:`, `javascript:` or app schemes, and
 * no relative paths. (The native side checks again before it opens anything.)
 */
export function safeWebUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The address of the link (`[text](address)`, `<address>` or a bare address) at a position. */
export function linkAt(state: EditorState, pos: number): string | null {
  for (let node = syntaxTree(state).resolveInner(pos, 1); ; node = node.parent ?? node) {
    if (node.name === 'URL') return state.sliceDoc(node.from, node.to);
    if (node.name === 'Link' || node.name === 'Autolink') {
      const url = node.getChild('URL');
      return url ? state.sliceDoc(url.from, url.to) : null;
    }
    if (!node.parent) return null;
  }
}

/**
 * What a mouse press does about links. Returns true when it opened one (and so the press is
 * handled); a plain click, or a click anywhere else, is left to the editor.
 */
export function handleLinkClick(
  event: Pick<
    MouseEvent,
    'button' | 'metaKey' | 'ctrlKey' | 'clientX' | 'clientY' | 'preventDefault'
  >,
  view: {
    state: EditorState;
    posAtCoords: (coords: { x: number; y: number }) => number | null;
  },
  open: (url: string) => void,
): boolean {
  if (event.button !== 0 || !(event.metaKey || event.ctrlKey)) return false;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos === null) return false;
  const url = safeWebUrl(linkAt(view.state, pos));
  if (!url) return false;
  event.preventDefault();
  open(url);
  return true;
}

/** Cmd+click (or Ctrl+click) on a link opens it; a plain click only places the cursor. */
export function linkOpener(open: (url: string) => void): Extension {
  return EditorView.domEventHandlers({
    mousedown: (event, view) => handleLinkClick(event, view, open),
  });
}
