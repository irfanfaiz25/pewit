import { searchPanelOpen } from '@codemirror/search';
import type { EditorState } from '@codemirror/state';
import { insideNode } from './formatting';

/** Where the floating toolbar may not show: styling makes no sense there. */
const NO_STYLING = ['FencedCode', 'CodeBlock', 'Table'];

export interface BubbleContext {
  focused: boolean;
  composing: boolean;
  pointerDown: boolean;
}

/**
 * Whether the floating toolbar should show (15B): one real selection, the editor focused, no IME
 * composition, the mouse not still dragging, find closed, and not inside code or a table.
 */
export function bubbleWanted(state: EditorState, context: BubbleContext): boolean {
  const { main } = state.selection;
  if (main.empty || state.selection.ranges.length > 1) return false;
  if (!context.focused || context.composing || context.pointerDown) return false;
  // While find is open the selection is a match, not something the person picked (D-151).
  if (searchPanelOpen(state)) return false;
  if (state.sliceDoc(main.from, main.to).trim() === '') return false;
  return !NO_STYLING.some((name) => insideNode(state, name));
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The gap between the selection and the toolbar, and the margin it keeps from the edges. */
const GAP = 8;
const MARGIN = 4;

/**
 * Where the toolbar goes: centred over the selection's first line, above it, or below its last
 * line when there is no room above; always inside the editor and the window.
 */
export function placeBubble(
  start: Box,
  end: Box,
  size: { width: number; height: number },
  area: Box,
  window: { width: number; height: number },
): { left: number; top: number; below: boolean } {
  const sameLine = Math.abs(start.top - end.top) < 2;
  const centre = sameLine ? (start.left + end.right) / 2 : (area.left + area.right) / 2;
  const minLeft = Math.max(area.left, MARGIN);
  const maxLeft = Math.min(area.right, window.width - MARGIN) - size.width;
  const left = Math.max(minLeft, Math.min(centre - size.width / 2, Math.max(minLeft, maxLeft)));
  const above = start.top - GAP - size.height;
  const roomAbove = above >= Math.max(area.top, MARGIN);
  const top = roomAbove ? above : Math.min(end.bottom + GAP, window.height - MARGIN - size.height);
  return { left, top, below: !roomAbove };
}
