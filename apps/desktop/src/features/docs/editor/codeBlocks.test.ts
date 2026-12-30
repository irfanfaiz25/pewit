import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, type Command } from '@codemirror/view';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  backspaceInCode,
  codeAt,
  codeBlockAt,
  codeBlocks,
  codeText,
  enterInCode,
  indentCode,
  languageNamed,
  leaveCode,
  selectCode,
  setLanguage,
} from './codeBlocks';
import { markdownSupport } from './markdownSupport';

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

let view: EditorView;
afterEach(() => view.destroy());

/** An editor with `|` as the cursor, or two of them around the selection. */
function open(marked: string) {
  const from = marked.indexOf('|');
  const last = marked.lastIndexOf('|');
  view = new EditorView({
    state: EditorState.create({
      doc: marked.replaceAll('|', ''),
      selection: EditorSelection.range(from, last > from ? last - 1 : from),
      extensions: [history(), markdownSupport(), codeBlocks],
    }),
  });
}
function read() {
  const { from, to } = view.state.selection.main;
  const text = view.state.doc.toString();
  return from === to
    ? `${text.slice(0, from)}|${text.slice(from)}`
    : `${text.slice(0, from)}|${text.slice(from, to)}|${text.slice(to)}`;
}
const run = (command: Command, marked: string) => {
  open(marked);
  const done = command(view);
  return done ? read() : false;
};
/** As the keys do it: over the selection, or one character. */
const remove = (marked: string, forward = false) => {
  open(marked);
  const { from, to, empty } = view.state.selection.main;
  const range = empty ? (forward ? { from, to: to + 1 } : { from: from - 1, to }) : { from, to };
  view.dispatch({
    changes: range,
    selection: { anchor: range.from },
    userEvent: forward ? 'delete.forward' : 'delete.backward',
  });
  return read();
};
const type = (marked: string, text: string) => {
  open(marked);
  const { from, to } = view.state.selection.main;
  const handled = view.state
    .facet(EditorView.inputHandler)
    .some((handler) => handler(view, from, to, text, () => view.state.update({})));
  if (!handled) view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.type' });
  return read();
};

describe('finding a code block', () => {
  it('knows its lines, its language and its code', () => {
    open('a\n```js title="x"\none\ntwo|\n```\nb');
    expect(codeBlockAt(view.state, view.state.selection.main.head)).toEqual({
      open: 2,
      close: 5,
      first: 3,
      last: 4,
      indent: '',
      lang: 'js',
    });
    expect(codeAt(view.state, 0)).toBeNull();
  });
  it('takes one without an end to the end of the text, blank lines too', () => {
    open('```\none\n\n|');
    expect(codeAt(view.state, view.state.selection.main.head)).toMatchObject({
      close: null,
      last: 4,
    });
  });
  it('reads one in a list without its indent', () => {
    open('- a\n  ```\n  one|\n    two\n  ```');
    const block = codeAt(view.state, view.state.selection.main.head);
    expect(block).toMatchObject({ indent: '  ', close: 5 });
    expect(block && codeText(view.state, block)).toBe('one\n  two');
  });
  it.each(['> ```\n> a|\n> ```', '```|\n```', '- ```\n  a|\n  ```', '~~|~~'])(
    'leaves the fences on show in %j',
    (text) => {
      open(text);
      expect(codeBlockAt(view.state, view.state.selection.main.head)).toBeNull();
    },
  );
});

describe('making a block', () => {
  it('is closed at the third backtick, and one undo takes it back', () => {
    expect(type('``|\n\nplain', '`')).toBe('```\n|\n```\n\nplain');
    undo(view);
    expect(view.state.doc.toString()).toBe('``\n\nplain');
  });
  it('keeps the indent of a list', () => {
    expect(type('- a\n  ``|', '`')).toBe('- a\n  ```\n  |\n  ```');
  });
  it('does not in words or in a block that has no end yet', () => {
    expect(type('a ``|', '`')).toBe('a ```|');
    expect(type('```\na\n``|', '`')).toBe('```\na\n```|');
  });
  it('takes a language from the first line', () => {
    expect(run(enterInCode, '```\njs|\n```')).toBe('```javascript\n|\n```');
    expect(run(enterInCode, '```\nhello|\n```')).toBe('```\nhello\n|\n```');
    expect(languageNamed('constructor')).toBeNull();
  });
  it('changes the language and nothing else of the head', () => {
    open('```js title="x"\na|\n```');
    const block = codeAt(view.state, view.state.selection.main.head);
    if (block) view.dispatch(setLanguage(view.state, block, 'css'));
    expect(read()).toBe('```css title="x"\na|\n```');
  });
});

describe('the keys of a block', () => {
  it.each([
    ['keeps the indent', '```\n  a|\n```', '```\n  a\n  |\n```'],
    ['goes in after a bracket', '```\nif (a) {|\n```', '```\nif (a) {\n  |\n```'],
    ['leaves from an empty last line', '```\na\n|\n```', '```\na\n```\n|'],
    ['uses the empty line below', '```\na\n|\n```\n\nb', '```\na\n```\n|\nb'],
    ['makes a line before the text below', '```\na\n|\n```\nb', '```\na\n```\n|\nb'],
    ['stays in an empty block', '```\n|\n```', '```\n\n|\n```'],
    ['closes a block without an end', '```\na\n|', '```\na\n```\n|'],
  ])('Enter %s', (_name, before, after) => {
    expect(run(enterInCode, before)).toBe(after);
  });
  it.each([
    ['takes an empty block away', 'x\n```\n|\n```\ny', 'x\n|\ny'],
    ['does nothing at the start of code', '```\n|a\n```', '```\n|a\n```'],
    ['goes into the block above', '```\na\n```\n|', '```\na|\n```'],
    ['keeps the words of the line it leaves', '```\na\n```\n|b', '```\na|\n```\nb'],
  ])('Backspace %s', (_name, before, after) => {
    expect(run(backspaceInCode, before)).toBe(after);
  });
  it('leaves Backspace alone elsewhere', () => {
    expect(run(backspaceInCode, '```\na|\n```')).toBe(false);
    expect(run(backspaceInCode, 'a\n|b')).toBe(false);
  });
  it('indents with Tab', () => {
    expect(run(indentCode(true), '```\n|a\n```')).toBe('```\n  |a\n```');
    expect(run(indentCode(true), '```\n|a\nb|\n```')).toBe('```\n  |a\n  b|\n```');
    expect(run(indentCode(false), '```\n  a|\n```')).toBe('```\na|\n```');
    expect(run(indentCode(true), 'a|')).toBe(false);
  });
  it('makes a line under the last block and over the first', () => {
    expect(run(leaveCode(true), '```\na|\n```')).toBe('```\na\n```\n|');
    expect(run(leaveCode(false), '```\n|a\n```')).toBe('|\n```\na\n```');
    expect(run(leaveCode(true), '```\na|\n```\nb')).toBe(false);
  });
  it('selects the code first, then leaves ⌘A alone', () => {
    expect(run(selectCode, 'x\n```\na|b\n```')).toBe('x\n```\n|ab|\n```');
    expect(selectCode(view)).toBe(false);
  });
});

describe('the fences', () => {
  it('are never where the cursor is', () => {
    const go = (from: string, to: number) => {
      open(from);
      view.dispatch({ selection: { anchor: to } });
      return read();
    };
    expect(go('|x\n```\nab\n```\ny', 3)).toBe('x\n```\n|ab\n```\ny');
    expect(go('x\n```\n|ab\n```\ny', 9)).toBe('x\n```\nab\n```\n|y');
    expect(go('x\n```\nab\n```\n|y', 10)).toBe('x\n```\nab|\n```\ny');
    expect(go('x\n```\n|ab\n```\ny', 4)).toBe('x|\n```\nab\n```\ny');
  });
  it.each([
    ['out of the end', 'x\n```\na|b\n```\ncd|ef', 'x\n```\na|\n```\nef'],
    ['into the start', 'x|yz\n```\nab|cd\n```\ne', 'x|\n```\ncd\n```\ne'],
    ['from the head', 'x\n|```\nab|cd\n```\ne', 'x\n```\n|cd\n```\ne'],
    ['from one into another', '```\na|b\n```\nx\n```\nc|d\n```', '```\na|\n```\n\n```\nd\n```'],
    ['of a whole block', 'x|\n```\na\n```|\ny', 'x|\ny'],
    ['of code only', '```\n|a\nb|\n```', '```\n|\n```'],
  ])('stay when a selection is deleted %s', (_name, before, after) => {
    expect(remove(before)).toBe(after);
  });
  it('stay when something is typed over one', () => {
    expect(type('x\n```\na|b\n```\ncd|ef', 'Z')).toBe('x\n```\naZ|\n```\nef');
    expect(type('x|y\n```\na|b\n```', 'Z')).toBe('xZ|\n```\nb\n```');
  });
  it('do not run into the text beside them', () => {
    expect(remove('```\na|\n```', true)).toBe('```\na|\n```');
    expect(remove('x|\n```\na\n```', true)).toBe('x|\n```\na\n```');
    expect(remove('x\n|\n```\na\n```', true)).toBe('x\n```\n|a\n```');
  });
});
