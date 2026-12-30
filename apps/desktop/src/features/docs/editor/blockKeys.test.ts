import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { blockKeys } from './blockKeys';
import { turnInto, type BlockKind } from './blockKinds';
import { blockAt, copyBlock, moveBlock, removeBlock } from './blockMove';
import { markdownSupport } from './markdownSupport';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

let view: EditorView;
afterEach(() => view.destroy());

function open(marked: string) {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  view = new EditorView({
    state: EditorState.create({
      doc: marked.replaceAll('|', ''),
      selection: EditorSelection.range(from, last > from ? last - 1 : from),
      extensions: [history(), blockKeys, markdownSupport()],
    }),
  });
}
function read() {
  const { from, to } = view.state.selection.main;
  const text = view.state.doc.toString();
  const middle = from === to ? '|' : `|${text.slice(from, to)}|`;
  return text.slice(0, from) + middle + text.slice(to);
}
const CODES: Record<string, number> = {
  ArrowUp: 38,
  ArrowDown: 40,
  Tab: 9,
  Enter: 13,
  Backspace: 8,
};
function press(...keys: string[]) {
  for (const written of keys) {
    const parts = written.split('+');
    const key = parts.pop() ?? '';
    const event = new KeyboardEvent('keydown', {
      key,
      keyCode: CODES[key] ?? 0,
      shiftKey: parts.includes('Shift'),
      altKey: parts.includes('Alt'),
    });
    if (!runScopeHandlers(view, event, 'editor')) {
      if (key.length > 1) throw new Error(`${key} did nothing`);
      view.dispatch(view.state.replaceSelection(key));
    }
  }
}

describe('lists', () => {
  it.each([
    ['Tab goes in', '- a\n- b|', ['Tab'], '- a\n  - b|'],
    ['Shift+Tab takes the child along', '- a\n  - b|\n    - c', ['Shift+Tab'], '- a\n- b|\n  - c'],
    ['Tab counts again', '1. a\n2. b|\n3. c', ['Tab'], '1. a\n   1. b|\n2. c'],
    ['the first item cannot go in', '- a|', ['Tab'], '- a|'],
    ['an item goes in once', '- a\n  - b|', ['Tab'], '- a\n  - b|'],
    ['Tab takes several', '- a\n- |b\n- c|', ['Tab'], '- a\n  - |b\n  - c|'],
    ['Tab over a blank line', '- a\n\n- b|', ['Tab'], '- a\n\n  - b|'],
    ['Tab in plain text does nothing', 'a|', ['Tab'], 'a|'],
    ['Enter in an empty one goes out', '- a\n  - |', ['Enter'], '- a\n- |'],
    // The blank line keeps what is written next out of the last item.
    ['Enter in an empty one ends it', '- a\n- |', ['Enter'], '- a\n\n|'],
    ['twice from two deep', '- a\n  - |', ['Enter', 'Enter'], '- a\n\n|'],
    ['the only item, empty', '- |', ['Enter'], '|'],
    ['Enter counts on', '1. a|\n2. b', ['Enter', 'x'], '1. a\n2. x|\n3. b'],
    ['Enter cuts an item', '- ab|cd', ['Enter'], '- ab\n- |cd'],
    ['Enter leaves the space behind', '- ab| cd', ['Enter'], '- ab\n- |cd'],
    ['a task gets an open box', '- [x] a|', ['Enter', 'b'], '- [x] a\n- [ ] b|'],
    ['Backspace makes it plain', 'x\n\n- |b', ['Backspace'], 'x\n\n|b'],
    ['Backspace in a list keeps it apart', '- a\n- |b', ['Backspace'], '- a\n\n|b'],
    ['a list cut in two starts at 1', '1. a\n2. |b\n3. c', ['Backspace'], '1. a\n\n|b\n1. c'],
  ])('%s', (_name, before, keys, after) => {
    open(before);
    press(...keys);
    expect(read()).toBe(after);
  });
  it('makes a task of [] and a space, and one undo takes it back', () => {
    for (const [before, after] of [
      ['[]|', '- [ ] |'],
      ['- []|', '- [ ] |'],
      ['  [ ]|', '  - [ ] |'],
    ] as const) {
      open(before);
      const { head } = view.state.selection.main;
      const handlers = view.state.facet(EditorView.inputHandler);
      expect(handlers.some((run) => run(view, head, head, ' ', () => view.state.update({})))).toBe(
        true,
      );
      expect(read()).toBe(after);
      undo(view);
      expect(view.state.doc.toString()).toBe(before.replace('|', ''));
    }
  });
  it('never leaves the cursor before a mark', () => {
    const go = (from: string, to: number) => {
      open(from);
      view.dispatch({ selection: { anchor: to }, userEvent: 'select' });
      return read();
    };
    expect(go('a\n- b|', 2)).toBe('a\n- |b');
    expect(go('a\n- |b', 3)).toBe('a|\n- b');
    expect(go('a\n- |b', 2)).toBe('a\n- |b');
    expect(go('- [ ] b|', 3)).toBe('- [ ] |b');
  });
});

describe('quotes and headings', () => {
  it.each([
    ['Enter ends a quote', '> a\n> |', ['Enter'], '> a\n\n|'],
    ['Enter after a heading is plain', '## a|', ['Enter', 'b'], '## a\nb|'],
    ['Backspace on a heading', '## |b', ['Backspace'], '|b'],
    ['Backspace on a quote', '> |b', ['Backspace'], '|b'],
  ])('%s', (_name, before, keys, after) => {
    open(before);
    press(...keys);
    expect(read()).toBe(after);
  });
});

describe('every kind to every other one', () => {
  const KINDS: Record<BlockKind, [string, string]> = {
    text: ['', ''],
    h1: ['# ', ''],
    h2: ['## ', ''],
    h3: ['### ', ''],
    bullet: ['- ', ''],
    ordered: ['1. ', ''],
    task: ['- [ ] ', ''],
    quote: ['> ', ''],
    codeBlock: ['```\n', '\n```'],
  };
  const names = Object.keys(KINDS) as BlockKind[];
  it.each(names.flatMap((from) => names.map((to) => [from, to] as const)))(
    '%s to %s',
    (from, to) => {
      const [a, z] = KINDS[from];
      open(`x\n\n${a}wo|rd${z}\n\ny`);
      view.dispatch(turnInto(view.state, to, { toggle: false }));
      const [b, y] = KINDS[to];
      expect(read()).toBe(`x\n\n${b}wo|rd${y}\n\ny`);
    },
  );
  it.each<[string, BlockKind, string, string]>([
    ['keeps a number in the name of a heading', 'h2', '# 1. In|tro', '## 1. In|tro'],
    ['ends the list before plain text', 'text', '- a\n- b|', '- a\n\nb|'],
    ['brings children out with a heading', 'h1', '- a|\n  - b\n    - c', '# a|\n- b\n  - c'],
    ['keeps children under a wider mark', 'ordered', '- a|\n  - b', '1. a|\n   - b'],
    ['goes on counting', 'ordered', '1. a\n2. b\n- c|', '1. a\n2. b\n3. c|'],
    ['keeps a ticked box', 'task', '|- [x] a\n- b|', '|- [x] a\n- [ ] b|'],
    [
      'makes a longer fence around fences',
      'codeBlock',
      '|x\n```\na\n```|',
      '````\n|x\n```\na\n```|\n````',
    ],
    ['takes only the quote off a quoted list', 'quote', '> - a|', '- a|'],
  ])('%s', (_name, kind, before, after) => {
    open(before);
    view.dispatch(turnInto(view.state, kind));
    expect(read()).toBe(after);
  });
});

describe('moving a block', () => {
  const up = 'Alt+Shift+ArrowUp';
  const down = 'Alt+Shift+ArrowDown';
  it.each([
    ['an item down', '1. a|\n2. b\n3. c', down, '1. b\n2. a|\n3. c'],
    ['an item up', '- a\n- b\n- c|', up, '- a\n- c|\n- b'],
    ['an item over one with children', '- a\n  - x\n- b|', up, '- b|\n- a\n  - x'],
    ['an item with its children', '- a|\n  - x\n- b', down, '- b\n- a|\n  - x'],
    ['not out of its parent', '- a\n  - x|', up, '- a\n  - x|'],
    ['a paragraph', 'one|\n\ntwo\n\nthree', down, 'two\n\none|\n\nthree'],
    ['a paragraph to the end', 'one|\n\ntwo', down, 'two\n\none|'],
    ['code up', 'one\n\n```\na|\n```', up, '```\na|\n```\n\none'],
    ['nothing above', 'one|\n\ntwo', up, 'one|\n\ntwo'],
    ['on a blank line', 'one\n|\ntwo', up, 'one\n|\ntwo'],
  ])('%s', (_name, before, key, after) => {
    open(before);
    press(key);
    expect(read()).toBe(after);
  });
  it('is one step back, and loses no line wherever a block goes', () => {
    const doc =
      '# t\n\none\ntwo\n\n1. a\n2. b\n   - c\n\n```js\n- x\n\ny\n```\n\n> q\n\n| a |\n| - |\n\nend';
    const words = (text: string) =>
      text
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => line.replace(/^\d+/, 'n'))
        .sort();
    const total = doc.split('\n').length;
    for (let line = 1; line <= total; line += 1) {
      for (let target = 0; target <= total; target += 1) {
        open('|');
        view.dispatch({ changes: { from: 0, insert: doc }, selection: { anchor: 0 } });
        const block = blockAt(view.state, view.state.doc.line(line).from);
        const spec = block && moveBlock(view.state, block, target);
        // Between two blocks, as the handle does it.
        const inside =
          target > 0 && target < total && blockAt(view.state, view.state.doc.line(target + 1).from);
        if (!spec || (inside && inside.from < target)) {
          view.destroy();
          continue;
        }
        view.dispatch(spec);
        expect(words(view.state.doc.toString())).toEqual(words(doc));
        undo(view);
        expect(view.state.doc.toString()).toBe(doc);
        view.destroy();
      }
    }
  });
  it('copies and removes one', () => {
    open('1. a|\n2. b\n\nx');
    const at = (line: number) => blockAt(view.state, view.state.doc.line(line).from);
    const item = at(1);
    if (item) view.dispatch(removeBlock(view.state, item));
    expect(read()).toBe('|1. b\n\nx');
    const text = at(3);
    if (text) view.dispatch(copyBlock(view.state, text));
    expect(read()).toBe('1. b\n\nx\n\n|x');
  });
});
