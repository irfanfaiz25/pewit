import { isolateHistory } from '@codemirror/commands';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  Transaction,
  type ChangeSpec,
  type Extension,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView, type Command } from '@codemirror/view';
import { asText, widthOf } from './lines';

/**
 * Code blocks (21C, D-180). Their fences are never shown and the cursor never rests on them (`blockLooks.ts` draws a head in
 * place of the first), so everything a fence did by being typed is a key here. Line numbers are those of the document.
 */
export interface CodeBlock {
  /** The line of the opening fence. */
  open: number;
  /** The line of the closing fence; null when the block runs to the end of the text. */
  close: number | null;
  /** The first and last line of the code itself. */
  first: number;
  last: number;
  /** The indent of the fences, for a block in a list. */
  indent: string;
  lang: string;
}

type Tree = ReturnType<typeof syntaxTree>;
type Node = Tree['topNode'];

/** Enough of the tree to know what is at `to`; the text before the cursor is nearly always parsed already. */
const treeTo = (state: EditorState, to: number): Tree =>
  ensureSyntaxTree(state, Math.min(to, state.doc.length), 100) ?? syntaxTree(state);

/**
 * The block of a `FencedCode` node, or null for one that keeps its fences on show: behind the mark of a quote or a list, or
 * without a line of its own for the cursor.
 */
function readBlock(state: EditorState, node: Node): CodeBlock | null {
  const { doc } = state;
  const open = doc.lineAt(node.from);
  const indent = state.sliceDoc(open.from, node.from);
  if (indent.trim()) return null;
  for (let up = node.parent; up; up = up.parent) if (up.name === 'Blockquote') return null;
  // `~~|~~` is a strikethrough about to be written.
  if (open.text === '~~~~' && state.selection.main.head === open.from + 2) return null;
  const fences = node.getChildren('CodeMark');
  const end = fences[1] ? doc.lineAt(fences[1].from) : null;
  const close = end && end.number > open.number ? end.number : null;
  let last = close === null ? doc.lineAt(node.to).number : close - 1;
  if (close === null && !state.sliceDoc(node.to).trim()) last = doc.lines;
  if (last <= open.number) return null;
  const info = node.getChild('CodeInfo');
  return {
    open: open.number,
    close,
    first: open.number + 1,
    last,
    indent,
    lang: info ? (state.sliceDoc(info.from, info.to).trim().split(/\s+/)[0] ?? '') : '',
  };
}

/** The code blocks that touch `[from, to]`. */
export function codeBlocksIn(state: EditorState, from: number, to: number): CodeBlock[] {
  const found: CodeBlock[] = [];
  treeTo(state, to).iterate({
    from,
    to,
    enter: (ref) => {
      if (ref.name !== 'FencedCode') return undefined;
      const block = readBlock(state, ref.node);
      if (block) found.push(block);
      return false;
    },
  });
  return found;
}

/** The code block `pos` is in, its fences included. */
export function codeBlockAt(state: EditorState, pos: number): CodeBlock | null {
  const line = state.doc.lineAt(pos);
  let above = line.number;
  // The node of a block without an end may stop before the blank lines at its end.
  while (above > 1 && !state.doc.line(above).text.trim()) above -= 1;
  const all = codeBlocksIn(state, state.doc.line(above).from, line.to);
  return (
    all.find((block) => line.number >= block.open && line.number <= (block.close ?? block.last)) ??
    null
  );
}

/** The code block whose code `pos` is in. */
export function codeAt(state: EditorState, pos: number): CodeBlock | null {
  const block = codeBlockAt(state, pos);
  const line = state.doc.lineAt(pos).number;
  return block && line >= block.first && line <= block.last ? block : null;
}

const bodyOf = (state: EditorState, block: CodeBlock) => ({
  from: state.doc.line(block.first).from,
  to: state.doc.line(block.last).to,
});

/** The code itself, without the indent the block has in a list. */
export function codeText(state: EditorState, block: CodeBlock): string {
  const { from, to } = bodyOf(state, block);
  const pad = block.indent.length;
  return state
    .sliceDoc(from, to)
    .split('\n')
    .map((line) => line.slice(Math.min(pad, widthOf(line))))
    .join('\n');
}

/** The names the head offers. Any other word in a file is kept and shown as it is. */
export const LANGUAGES = [
  'bash',
  'css',
  'dart',
  'go',
  'html',
  'java',
  'javascript',
  'json',
  'kotlin',
  'markdown',
  'php',
  'python',
  'ruby',
  'rust',
  'sql',
  'swift',
  'typescript',
  'yaml',
] as const;

const SHORT: Readonly<Record<string, string>> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  rs: 'rust',
  rb: 'ruby',
  yml: 'yaml',
  md: 'markdown',
  kt: 'kotlin',
};

/** The language a word names (`js`, `JavaScript`), or null. */
export function languageNamed(word: string): string | null {
  const wanted = word.trim().toLowerCase();
  const name = Object.hasOwn(SHORT, wanted) ? SHORT[wanted] : wanted;
  return LANGUAGES.find((language) => language === name) ?? null;
}

/** Writes another language on the head of a block. What else is there (`title="x"`) stays. */
export function setLanguage(
  state: EditorState,
  block: CodeBlock,
  language: string,
): TransactionSpec {
  const line = state.doc.line(block.open);
  const fence = /^\s*(?:`{3,}|~{3,})\s*/.exec(line.text)?.[0].length ?? line.text.length;
  const from = line.from + fence;
  return {
    changes: { from, to: from + block.lang.length, insert: language },
    userEvent: 'input',
    annotations: isolateHistory.of('full'),
  };
}

const done = (view: EditorView, spec: TransactionSpec): true => {
  view.dispatch({ scrollIntoView: true, userEvent: 'input', ...spec });
  return true;
};

/** The block of a plain cursor in code. */
function cursorCode(state: EditorState) {
  const { main, ranges } = state.selection;
  if (state.readOnly || !main.empty || ranges.length > 1) return null;
  const block = codeAt(state, main.head);
  return block && { block, line: state.doc.lineAt(main.head), head: main.head };
}

const isEmpty = (state: EditorState, block: CodeBlock) =>
  block.first === block.last && !state.doc.line(block.first).text.trim();

/** Goes on under a block, on a line of its own, from its last line, which goes when it is `dropped`. */
function leaveBelow(state: EditorState, block: CodeBlock, dropped: boolean): TransactionSpec {
  const { doc } = state;
  const last = doc.line(block.last);
  const from = dropped ? last.from - 1 : last.to;
  if (block.close === null) {
    const fence = /^\s*(`{3,}|~{3,})/.exec(doc.line(block.open).text)?.[1] ?? '```';
    const insert = `\n${block.indent}${fence}\n`;
    return {
      changes: { from, to: last.to, insert: asText(insert) },
      selection: { anchor: from + insert.length },
    };
  }
  const close = doc.line(block.close);
  const below = close.number < doc.lines ? doc.line(close.number + 1) : null;
  const free = below !== null && !below.text.trim();
  return {
    changes: [{ from, to: last.to }, ...(free ? [] : [{ from: close.to, insert: asText('\n') }])],
    selection: { anchor: close.to + 1 - (last.to - from) },
  };
}

/** Enter in code: a language written first goes to the head, an empty last line leads out, and the indent is kept. */
export const enterInCode: Command = (view) => {
  const { state } = view;
  const here = cursorCode(state);
  if (!here) return false;
  const { block, line, head } = here;
  const alone = block.first === block.last;
  const language = alone && !block.lang ? languageNamed(line.text) : null;
  if (language && head === line.to) {
    const open = state.doc.line(block.open);
    return done(view, {
      changes: [
        { from: open.to, insert: language },
        { from: line.from + block.indent.length, to: line.to },
      ],
      selection: { anchor: line.from + block.indent.length + language.length },
      annotations: isolateHistory.of('full'),
    });
  }
  if (!alone && !line.text.trim() && line.number === block.last) {
    return done(view, leaveBelow(state, block, true));
  }
  const pad = line.text.slice(0, Math.min(widthOf(line.text), head - line.from));
  const deeper = /[{([:]\s*$/.test(line.text.slice(0, head - line.from)) ? '  ' : '';
  return done(view, state.replaceSelection(asText(`\n${pad}${deeper}`)));
};

/** Backspace in code: an empty block goes, and the first line does not run into the fence. */
export const backspaceInCode: Command = (view) => {
  const { state } = view;
  const here = cursorCode(state);
  if (here) {
    const { block, line, head } = here;
    if (isEmpty(state, block)) {
      const from = state.doc.line(block.open).from;
      const to = state.doc.line(block.close ?? block.last).to;
      return done(view, {
        changes: { from, to, insert: block.indent },
        selection: { anchor: from + block.indent.length },
      });
    }
    return line.number === block.first && head - line.from <= block.indent.length;
  }
  // From the line under a block into its last line.
  const { main } = state.selection;
  const line = state.doc.lineAt(main.head);
  if (!main.empty || main.head !== line.from || line.number === 1) return false;
  const above = codeBlockAt(state, line.from - 1);
  if (!above || above.close !== line.number - 1) return false;
  const end = bodyOf(state, above).to;
  return done(view, {
    ...(line.text ? {} : { changes: { from: line.from - 1, to: line.to } }),
    selection: { anchor: end },
  });
};

/** Tab and Shift+Tab in code: two spaces. */
export const indentCode =
  (inward: boolean): Command =>
  (view) => {
    const { state } = view;
    const { main } = state.selection;
    if (state.readOnly || !codeAt(state, main.head) || !codeAt(state, main.anchor)) return false;
    if (inward && main.empty) return done(view, state.replaceSelection('  '));
    const changes = [];
    const last = state.doc.lineAt(main.to).number;
    for (let number = state.doc.lineAt(main.from).number; number <= last; number += 1) {
      const line = state.doc.line(number);
      if (inward) changes.push({ from: line.from, insert: '  ' });
      else changes.push({ from: line.from, to: line.from + Math.min(2, widthOf(line.text)) });
    }
    return done(view, { changes });
  };

/** Down on the last line of a block that ends the text, and Up on the first of one that starts it, make a line there. */
export const leaveCode =
  (down: boolean): Command =>
  (view) => {
    const { state } = view;
    const here = cursorCode(state);
    if (!here) return false;
    const { block, line, head } = here;
    const edge = down
      ? line.number === block.last && (block.close ?? block.last) === state.doc.lines
      : line.number === block.first && block.open === 1;
    if (!edge) return false;
    // A long line is wrapped: first through the rest of it.
    const next = view.moveVertically(state.selection.main, down).head;
    const end = down ? line.to : line.from;
    if (next !== head && next !== end && next >= line.from && next <= line.to) return false;
    if (down) return done(view, leaveBelow(state, block, false));
    return done(view, {
      changes: { from: 0, insert: asText('\n') },
      selection: { anchor: 0 },
    });
  };

/** ⌘A in code takes the code, and everything when it is pressed again. */
export const selectCode: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  const block = codeAt(state, main.head);
  if (!block) return false;
  const { from, to } = bodyOf(state, block);
  if (main.from <= from && main.to >= to) return false;
  view.dispatch({ selection: { anchor: from, head: to }, userEvent: 'select' });
  return true;
};

/** The third backtick makes a closed block at once, so the text below is never code for a moment. */
const closeFence = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  const line = state.doc.lineAt(from);
  if (text !== '`' || from !== to || from !== line.to || state.readOnly) return false;
  const pad = /^(\s*)``$/.exec(line.text)?.[1];
  if (pad === undefined || codeBlockAt(state, from)) return false;
  return done(view, {
    changes: { from: line.from, to, insert: asText(`${pad}\`\`\`\n${pad}\n${pad}\`\`\``) },
    selection: { anchor: line.from + pad.length * 2 + 4 },
    annotations: isolateHistory.of('full'),
  });
});

/** The cursor goes over a fence, to the code or to the text beside it. */
const skipFences = EditorState.transactionFilter.of((tr) => {
  if (!tr.newSelection.main.empty) return tr;
  if (tr.docChanged) {
    // Only a deletion can pull a fence up to where the cursor is.
    if (!tr.isUserEvent('delete')) return tr;
    const block = codeBlockAt(tr.state, tr.newSelection.main.head);
    if (!block || tr.state.doc.lineAt(tr.newSelection.main.head).number !== block.open) return tr;
    const { from } = bodyOf(tr.state, block);
    return [tr, { selection: EditorSelection.cursor(from), sequential: true }];
  }
  if (!tr.selection) return tr;
  const { startState: state } = tr;
  const { doc } = state;
  const to = tr.newSelection.main.head;
  const block = codeBlockAt(state, to);
  const line = doc.lineAt(to).number;
  if (!block || (line !== block.open && line !== block.close)) return tr;
  const down = to >= state.selection.main.head;
  const body = bodyOf(state, block);
  let anchor;
  if (line === block.open) anchor = down || line === 1 ? body.from : doc.line(line - 1).to;
  else anchor = down && line < doc.lines ? doc.line(line + 1).from : body.to;
  // Up and Down stay in the column they came from.
  const { goalColumn } = tr.newSelection.main;
  if (goalColumn !== undefined) {
    const { head } = state.selection.main;
    const next = doc.lineAt(anchor);
    anchor = Math.min(next.from + head - doc.lineAt(head).from, next.to);
  }
  const cursor = EditorSelection.cursor(anchor, undefined, undefined, goalColumn);
  return [tr, { selection: cursor, sequential: true }];
});

/** A piece of the text an edit has to leave: a fence, and the line break beside it when text would run into it. */
interface Kept {
  from: number;
  to: number;
  /** Where the cursor goes when the edit starts on the fence itself. */
  code: number;
}

/** The fences that would lose their other half when `[from, to]` is replaced by `typed`. */
function fencesToKeep(state: EditorState, from: number, to: number, typed: boolean): Kept[] {
  const { doc } = state;
  const first = doc.lineAt(from);
  const textBefore = typed || state.sliceDoc(first.from, from).trim() !== '';
  const textAfter = state.sliceDoc(to, doc.lineAt(to).to).trim() !== '';
  return codeBlocksIn(state, from, to).flatMap((block) => {
    const open = doc.line(block.open);
    const close = block.close === null ? null : doc.line(block.close);
    const body = bodyOf(state, block);
    const inCode = from >= body.from && to <= body.to;
    const whole = from <= open.from && to >= (close?.to ?? body.to);
    if (inCode || whole) return [];
    const above = first.number < open.number && textBefore ? 1 : 0;
    const kept: Kept[] = [{ from: open.from - above, to: body.from, code: body.from }];
    if (close) {
      const below = textAfter && close.number < doc.lines ? 1 : 0;
      kept.push({ from: body.to, to: close.to + below, code: body.to });
    }
    return kept.filter((part) => from < part.to && to > part.from);
  });
}

/**
 * Deleting or typing over a selection that takes one fence of a block and leaves the other would turn the rest of the text into
 * code. The fences of such a block stay; what is between and beside them goes.
 */
const keepFences = EditorState.transactionFilter.of((tr) => {
  const event = tr.annotation(Transaction.userEvent) ?? '';
  if (!tr.docChanged || !/^(input\.(type|paste|drop)|delete\.)/.test(event)) return tr;
  const edits: { from: number; to: number; insert: Text }[] = [];
  tr.changes.iterChanges((from, to, _from, _to, insert) => edits.push({ from, to, insert }));
  const edit = edits[0];
  if (!edit || edits.length > 1 || edit.from === edit.to) return tr;
  const { from, to, insert } = edit;
  const { startState: state } = tr;
  const kept = fencesToKeep(state, from, to, insert.length > 0);
  if (!kept.length) return tr;
  const changes: ChangeSpec[] = [];
  let at = from;
  for (const part of kept) {
    if (part.from > at) changes.push({ from: at, to: part.from });
    at = Math.max(at, part.to);
  }
  if (at < to) changes.push({ from: at, to });
  // From where it started; from the fence itself, in the code.
  const line = state.doc.lineAt(from);
  const onFence = kept.find((part) => from >= part.from && from < part.to && part.code !== from);
  const place =
    onFence && (from > line.from ? from > onFence.from : line.text) ? onFence.code : from;
  if (insert.length) changes.push({ from: place, to: place, insert });
  const set = state.changes(changes);
  return {
    changes: set,
    selection: { anchor: set.mapPos(place, -1) + insert.length },
    userEvent: event,
    scrollIntoView: true,
  };
});

/** What code blocks do by themselves; their keys are in `blockKeys.ts`. */
export const codeBlocks: Extension = [closeFence, skipFences, keepFences];
