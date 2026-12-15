import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { headingForAnchor } from '../render/markdownIt';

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
 * Moves the cursor to the heading a link like `#how-to-read` names, and scrolls it into view.
 * Returns false when no heading has that name.
 */
export function jumpToHeading(
  view: Pick<EditorView, 'state' | 'dispatch' | 'focus'>,
  anchor: string,
): boolean {
  const heading = headingForAnchor(view.state.doc.toString(), anchor);
  if (!heading || heading.line >= view.state.doc.lines) return false;
  view.dispatch({
    selection: { anchor: view.state.doc.line(heading.line + 1).from },
    scrollIntoView: true,
  });
  view.focus();
  return true;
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
  jump: (anchor: string) => boolean = () => false,
): boolean {
  if (event.button !== 0 || !(event.metaKey || event.ctrlKey)) return false;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (pos === null) return false;
  const target = linkAt(view.state, pos);
  // A link to a heading of the same doc goes there; anything else must be a web address.
  if (target?.startsWith('#')) {
    if (!jump(target)) return false;
    event.preventDefault();
    return true;
  }
  const url = safeWebUrl(target);
  if (!url) return false;
  event.preventDefault();
  open(url);
  return true;
}

/**
 * Cmd+click (or Ctrl+click) on a link opens it, or goes to the heading it names; a plain click only
 * places the cursor.
 */
export function linkOpener(open: (url: string) => void): Extension {
  return EditorView.domEventHandlers({
    mousedown: (event, view) =>
      handleLinkClick(event, view, open, (anchor) => jumpToHeading(view, anchor)),
  });
}
