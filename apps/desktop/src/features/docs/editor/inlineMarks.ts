import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { HEADING, ITEM, QUOTED } from './lines';

/**
 * Bold, italic and strikethrough over any selection (D-197). A pair of marks cannot reach over two items of a list, a
 * blank line or a cell of a table, so each line gets its own, behind its list mark. The letters that have the style are
 * worked out first and the marks are written from them, so half a word, a part of a styled text and styles that cross
 * come out as Markdown that is read back the same. Pure: a state in, a change out.
 */

export type InlineMark = '**' | '_' | '~~';

const NODE: Readonly<Record<InlineMark, string>> = {
  '**': 'StrongEmphasis',
  _: 'Emphasis',
  '~~': 'Strikethrough',
};
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'LinkMark']);
/** What has marks around words, and so may only be crossed by closing and opening again. */
const SPANS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'Link']);
/** What means something else, or nothing, with a mark in the middle of it. */
const WHOLE = new Set([
  'InlineCode',
  'Image',
  'URL',
  'Autolink',
  'HTMLTag',
  'Escape',
  'Entity',
  'Comment',
]);
/** Blocks whose text is not styled. */
const PLAIN = new Set([
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'CommentBlock',
  'LinkReference',
  'HorizontalRule',
]);
const UNDERLINE = /^\s*(?:=+|-{2,})\s*$/;
const WORD = /[\p{L}\p{N}_]/u;

interface Part {
  from: number;
  to: number;
}
interface Span extends Part {
  open: Part;
  close: Part;
}

const meets = (a: Part, b: Part) => a.from < b.to && b.from < a.to;
const touches = (a: Part, b: Part) => a.from <= b.to && b.from <= a.to;
const holds = (a: Part, b: Part) => a.from <= b.from && b.to <= a.to;

/** Where the words of a line start: behind its quote, list and heading marks. */
function wordsAt(text: string): number {
  let at = 0;
  const skip = (mark: RegExp) => {
    const found = mark.exec(text.slice(at));
    if (found) at += found[0].length;
    return found !== null;
  };
  while (skip(QUOTED));
  while (skip(ITEM));
  skip(HEADING);
  return at;
}

/**
 * One pair of marks around several lines, as Pewit wrote it before D-197: `~~- a` … `b~~`. The two marks, when the selection
 * is what is between them.
 */
function brokenPair(state: EditorState, mark: InlineMark, picked: Part): [Part, Part] | null {
  const first = state.doc.lineAt(picked.from);
  const last = state.doc.lineAt(picked.to);
  if (first.number === last.number) return null;
  const from = first.from + (first.text.length - first.text.trimStart().length);
  const to = last.from + last.text.trimEnd().length;
  const size = mark.length;
  if (state.sliceDoc(from, from + size) !== mark || state.sliceDoc(to - size, to) !== mark) {
    return null;
  }
  const open = { from, to: from + size };
  const close = { from: to - size, to };
  return picked.from <= open.to && picked.to >= close.from ? [open, close] : null;
}

/** What the text has around the selection, read once. */
interface Reading {
  /** Where the arrays below start in the document. */
  base: number;
  /** The words of each line or cell: marks never leave one. */
  areas: Part[];
  /** Per character: it has the style; it is selected; it is a mark of any kind; it is one of the marks that go. */
  styled: Uint8Array;
  picked: Uint8Array;
  isMark: Uint8Array;
  own: Uint8Array;
  spans: Span[];
  /** The spans of this style that the selection meets or touches. */
  mine: Span[];
  whole: Part[];
  broken: Part[];
  text: string;
}

function read(state: EditorState, mark: InlineMark): Reading | null {
  const ranges = state.selection.ranges.filter((range) => !range.empty);
  const [firstRange] = ranges;
  const lastRange = ranges[ranges.length - 1];
  if (!firstRange || !lastRange) return null;
  const tree = ensureSyntaxTree(state, lastRange.to, 200) ?? syntaxTree(state);

  // The spans of this style that the selection meets: all of each is read, so it can be written again.
  let from = state.doc.lineAt(firstRange.from).from;
  let to = state.doc.lineAt(lastRange.to).to;
  const spans: Span[] = [];
  const mine: Span[] = [];
  const whole: Part[] = [];
  const marks: Part[] = [];
  const plain: Part[] = [];
  const tables: Part[] = [];
  const cells: Part[] = [];
  tree.iterate({
    from,
    to,
    enter: (node) => {
      const part = { from: node.from, to: node.to };
      if (PLAIN.has(node.name)) {
        plain.push(part);
        return false;
      }
      if (node.name === 'Table') tables.push(part);
      if (node.name === 'TableCell') cells.push(part);
      if (MARKS.has(node.name)) marks.push(part);
      if (WHOLE.has(node.name)) whole.push(part);
      if (SPANS.has(node.name)) {
        const inner = [
          ...node.node.getChildren('EmphasisMark'),
          ...node.node.getChildren('StrikethroughMark'),
          ...node.node.getChildren('LinkMark'),
        ];
        const open = inner[0];
        // A link ends with its address: `](` is what closes its words.
        const close = node.name === 'Link' ? inner[1] : inner[inner.length - 1];
        if (open && close && open.from !== close.from) {
          const span = {
            ...part,
            open: { from: open.from, to: open.to },
            close: { from: close.from, to: node.name === 'Link' ? node.to : close.to },
          };
          if (node.name !== NODE[mark]) spans.push(span);
          else if (ranges.some((range) => touches(range, span))) mine.push(span);
        }
      }
      return undefined;
    },
  });
  for (const span of mine) {
    from = Math.min(from, state.doc.lineAt(span.from).from);
    to = Math.max(to, state.doc.lineAt(span.to).to);
  }

  const broken =
    ranges.length === 1 && !mine.some((span) => holds(span, firstRange))
      ? (brokenPair(state, mark, firstRange) ?? [])
      : [];
  // What is a real mark of a style is not a broken one.
  if (broken.some((part) => marks.some((one) => meets(one, part)))) broken.length = 0;

  const areas: Part[] = cells.filter((cell) => cell.to > from && cell.from < to);
  const last = state.doc.lineAt(to).number;
  const skip = [...plain, ...tables];
  for (let n = state.doc.lineAt(from).number; n <= last; n += 1) {
    const line = state.doc.line(n);
    if (!line.text.trim() || UNDERLINE.test(line.text)) continue;
    if (skip.some((part) => part.from <= line.to && line.from < part.to)) continue;
    const lead = broken[0] && broken[0].from >= line.from && broken[0].to <= line.to;
    const skipped = lead ? (broken[0]?.to ?? 0) - line.from : 0;
    areas.push({
      from: line.from + skipped + wordsAt(line.text.slice(skipped)),
      to: broken[1] && holds(line, broken[1]) ? broken[1].from : line.to,
    });
  }
  areas.sort((a, b) => a.from - b.from);

  const size = to - from;
  const fill = (parts: readonly Part[]) => {
    const flags = new Uint8Array(size);
    for (const part of parts)
      flags.fill(1, Math.max(0, part.from - from), Math.max(0, part.to - from));
    return flags;
  };
  const wanted: Part[] = [];
  for (const area of areas) {
    for (const range of ranges) {
      if (meets(area, range))
        wanted.push({ from: Math.max(area.from, range.from), to: Math.min(area.to, range.to) });
    }
  }
  return {
    base: from,
    areas,
    styled: fill(mine),
    picked: fill(wanted),
    isMark: fill(marks),
    own: fill([...mine.flatMap((span) => [span.open, span.close]), ...broken]),
    spans,
    mine,
    whole,
    broken,
    text: state.sliceDoc(from, to),
  };
}

/** Whether every selected letter has the style already; null when no letter is selected. */
function covered({ picked, styled, isMark, text }: Reading): boolean | null {
  let letters = 0;
  for (let i = 0; i < picked.length; i += 1) {
    if (!picked[i] || isMark[i] || /\s/.test(text[i] ?? '')) continue;
    if (!styled[i]) return false;
    letters += 1;
  }
  return letters > 0 ? true : null;
}

/** Cuts a run where it would cross the marks of another style: `**a [b** c]` is two runs. */
function cut(run: Part, spans: readonly Span[]): Part[] {
  let runs = [run];
  for (const span of spans) {
    const words = { from: span.open.to, to: span.close.from };
    runs = runs.flatMap((one) => {
      if (!meets(one, span) || holds(one, span) || holds(words, one)) return [one];
      return [
        { from: one.from, to: Math.min(one.to, span.from) },
        { from: Math.max(one.from, words.from), to: Math.min(one.to, words.to) },
        { from: Math.max(one.from, span.to), to: one.to },
      ].filter((part) => part.from < part.to);
    });
  }
  return runs;
}

/** The runs of letters that shall have the style, without spaces at their ends. */
function runsOf(reading: Reading, on: Uint8Array): Part[] {
  const { base, areas, own, isMark, spans, text } = reading;
  const found: Part[] = [];
  // Both are in the order of the text, so each run only looks at the spans near it: a long note stays quick.
  let near = 0;
  const around = (run: Part) => {
    while ((spans[near]?.to ?? Infinity) <= run.from) near += 1;
    const some: Span[] = [];
    for (let k = near; (spans[k]?.from ?? Infinity) < run.to; k += 1) some.push(spans[k] as Span);
    return some;
  };
  for (const area of areas) {
    let start = -1;
    for (let at = area.from; at <= area.to; at += 1) {
      const i = at - base;
      // A mark that goes is not there for the run: it goes on over it.
      if (at < area.to && own[i]) continue;
      const yes = at < area.to && on[i] === 1;
      if (yes && start < 0) start = at;
      if (!yes && start >= 0) {
        const run = { from: start, to: at };
        found.push(...cut(run, around(run)));
        start = -1;
      }
    }
  }
  const empty = (at: number) => own[at - base] === 1 || /\s/.test(text[at - base] ?? '');
  return found.flatMap((run) => {
    let { from, to } = run;
    while (from < to && empty(from)) from += 1;
    while (from < to && empty(to - 1)) to -= 1;
    for (let at = from; at < to; at += 1) if (!isMark[at - base]) return [{ from, to }];
    return [];
  });
}

/** Gives the selected words the style, or takes it off when all of them have it. */
export function toggleMarks(state: EditorState, mark: InlineMark): TransactionSpec {
  const reading = read(state, mark);
  if (!reading) return {};
  const { base, areas, styled, picked, own, whole, spans, mine, broken, text } = reading;
  const all = covered(reading);
  if (all === null) return {};
  const value = all ? 0 : 1;
  const on = styled.slice();
  for (let i = 0; i < on.length; i += 1) if (picked[i]) on[i] = value;

  // Code, addresses and links that were selected in part go as a whole.
  const partly = (part: Part) => {
    const flags = picked.subarray(Math.max(0, part.from - base), Math.max(0, part.to - base));
    return flags.includes(1);
  };
  const links = spans.filter(
    (span) => text[span.open.from - base] === '[' && partly(span.close) && partly(span),
  );
  for (const part of [...whole, ...links]) {
    if (partly(part)) on.fill(value, Math.max(0, part.from - base), Math.max(0, part.to - base));
  }

  const changes: ChangeSpec[] = [];
  const runs = runsOf(reading, on);
  const runAt = new Map(runs.map((run) => [run.from, run]));
  const kept = new Set<Part>();
  for (const { open, close } of mine) {
    const same = runAt.get(open.to);
    if (same?.to === close.from) kept.add(same);
    else changes.push(open, close);
  }
  changes.push(...broken);
  const beside = (at: number, step: 1 | -1) => {
    let i = at - base;
    while (own[i]) i += step;
    return text[i] ?? '';
  };
  for (const run of runs) {
    if (kept.has(run)) continue;
    // `_` in the middle of a word is a letter; `*` is a mark there too.
    const within = WORD.test(beside(run.from - 1, -1)) || WORD.test(beside(run.to, 1));
    const insert = mark === '_' && within ? '*' : mark;
    changes.push({ from: run.from, insert }, { from: run.to, insert });
  }
  if (changes.length === 0) return {};

  // One piece stays selected without its marks, so what is typed keeps the style. Several are selected with them, so nothing
  // is left behind when they are typed over.
  const set = state.changes(changes);
  const pieces = areas.filter((area) => partly(area)).length;
  const inward = pieces > 1 ? -1 : 1;
  const ranges = state.selection.ranges.map((range) => {
    if (range.empty) return EditorSelection.cursor(set.mapPos(range.head, 1));
    const from = set.mapPos(range.from, inward);
    const to = Math.max(from, set.mapPos(range.to, inward === 1 ? -1 : 1));
    return range.anchor <= range.head
      ? EditorSelection.range(from, to)
      : EditorSelection.range(to, from);
  });
  return { changes: set, selection: EditorSelection.create(ranges, state.selection.mainIndex) };
}

/** True when every selected word has the style, on every line. */
export function allMarked(state: EditorState, mark: InlineMark): boolean {
  const reading = read(state, mark);
  return reading !== null && covered(reading) === true;
}
