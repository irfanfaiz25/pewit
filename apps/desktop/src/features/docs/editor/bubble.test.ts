import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { bubbleWanted, placeBubble } from './bubble';
import { markdownSupport } from './markdownSupport';

const ready = { focused: true, composing: false, pointerDown: false };

function at(doc: string, from: number, to: number) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.range(from, to),
    extensions: [markdownSupport()],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

describe('when the floating toolbar shows', () => {
  it('shows for a resting selection of text in a focused editor', () => {
    expect(bubbleWanted(at('some words', 0, 4), ready)).toBe(true);
  });

  it('does not show without a selection, while composing, dragging or unfocused', () => {
    expect(bubbleWanted(at('some words', 2, 2), ready)).toBe(false);
    expect(bubbleWanted(at('some words', 0, 4), { ...ready, composing: true })).toBe(false);
    expect(bubbleWanted(at('some words', 0, 4), { ...ready, pointerDown: true })).toBe(false);
    expect(bubbleWanted(at('some words', 0, 4), { ...ready, focused: false })).toBe(false);
  });

  it('does not show for blank space, in code or in a table', () => {
    expect(bubbleWanted(at('a    b', 1, 5), ready)).toBe(false);
    expect(bubbleWanted(at('```\nlet a = 1\n```', 4, 9), ready)).toBe(false);
    expect(bubbleWanted(at('| a | b |\n|---|---|\n| c | d |', 2, 3), ready)).toBe(false);
  });
});

describe('where the floating toolbar goes', () => {
  const area = { left: 0, top: 0, right: 400, bottom: 600 };
  const screen = { width: 400, height: 600 };
  const size = { width: 200, height: 36 };
  const box = (left: number, top: number, right = left + 10) => ({
    left,
    top,
    right,
    bottom: top + 18,
  });

  it('centres above a selection on one line', () => {
    expect(placeBubble(box(150, 200), box(240, 200, 250), size, area, screen)).toEqual({
      left: 100,
      top: 156,
      below: false,
    });
  });

  it('goes below the selection when there is no room above', () => {
    const placed = placeBubble(box(150, 20), box(240, 20, 250), size, area, screen);
    expect(placed.below).toBe(true);
    expect(placed.top).toBe(46);
  });

  it('stays inside the editor and the window at the edges', () => {
    expect(placeBubble(box(0, 200), box(20, 200, 30), size, area, screen).left).toBe(4);
    expect(placeBubble(box(380, 200), box(390, 200, 398), size, area, screen).left).toBe(196);
  });

  it('centres on the editor for a selection over several lines', () => {
    expect(placeBubble(box(300, 200), box(20, 240), size, area, screen).left).toBe(100);
  });
});
