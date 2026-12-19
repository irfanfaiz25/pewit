import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import type { MarkdownMarks } from '@/lib/editorPrefs';
import { buildDecorations, HIDDEN, marksMode } from './liveMarkdown';
import { markdownSupport } from './markdownSupport';

const OPTIONS = { taskLabel: 'Mark task', linkHint: 'Cmd+click' };

interface Found {
  from: number;
  to: number;
  cls: string;
  line: boolean;
  hidden: boolean;
  widget: boolean;
}

/** What `buildDecorations` needs of a view, without a browser. `cursor` is where the caret is. */
function decorate(text: string, cursor = text.length, mode: MarkdownMarks = 'editing') {
  const state = EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(cursor),
    extensions: [markdownSupport(), marksMode.of(mode)],
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  const view = {
    state,
    visibleRanges: [{ from: 0, to: state.doc.length }],
  } as unknown as Pick<EditorView, 'state' | 'visibleRanges'>;
  const built = buildDecorations(view, OPTIONS);
  const found: Found[] = [];
  built.all.between(0, state.doc.length, (from, to, value) => {
    const spec = value.spec as { class?: string; widget?: unknown };
    found.push({
      from,
      to,
      cls: spec.class ?? '',
      line: from === to && spec.class !== undefined,
      hidden: value === HIDDEN,
      widget: spec.widget !== undefined,
    });
  });
  let atomic = 0;
  built.atomic.between(0, state.doc.length, () => void (atomic += 1));
  return { found, atomic, state };
}

type Result = ReturnType<typeof decorate>['found'];
const cls = (found: Result, name: string) => found.filter((d) => d.cls === name);
const hidden = (found: Result) => found.filter((d) => d.hidden).map((d) => [d.from, d.to]);

describe('styling', () => {
  it('styles headings by level', () => {
    const { found } = decorate('# Big\n\n## Smaller\n');
    expect(cls(found, 'cm-md-h1')).toHaveLength(1);
    expect(cls(found, 'cm-md-h2')).toHaveLength(1);
  });

  it('styles bold, italic, strikethrough and inline code over exactly their text', () => {
    const text = 'a **bold** and *it* and ~~gone~~ and `code`';
    const { found } = decorate(text, 0);
    expect(cls(found, 'cm-md-strong').map((d) => [d.from, d.to])).toEqual([[2, 10]]);
    expect(cls(found, 'cm-md-em').map((d) => [d.from, d.to])).toEqual([[15, 19]]);
    expect(cls(found, 'cm-md-strike')).toHaveLength(1);
    expect(cls(found, 'cm-md-code')).toHaveLength(1);
  });

  it('styles every line of a quote and of a fenced code block', () => {
    const { found } = decorate('> one\n> two\n\n```\ncode\nmore\n```\n', 0);
    expect(cls(found, 'cm-md-quote').filter((d) => d.line)).toHaveLength(2);
    expect(cls(found, 'cm-md-codeblock').filter((d) => d.line).length).toBeGreaterThanOrEqual(4);
  });

  it('adds nothing to plain text and an empty document', () => {
    expect(decorate('just words\n', 0).found).toEqual([]);
    expect(decorate('').found).toEqual([]);
  });

  it('does not repeat a line class when two nodes start on the same line', () => {
    const { found } = decorate('> # quoted heading\n', 0);
    expect(cls(found, 'cm-md-quote')).toHaveLength(1);
  });
});

describe('markup is hidden except on the span the cursor is in', () => {
  it('hides the # of a heading and the space after it, until the cursor comes', () => {
    const text = 'first\n\n## Goals\n';
    expect(hidden(decorate(text, 0).found)).toEqual([[7, 10]]);
    expect(hidden(decorate(text, 9).found)).toEqual([]);
    expect(cls(decorate(text, 9).found, 'cm-md-syntax')).toHaveLength(1);
  });

  it('hides the stars, backticks and tildes around styled text', () => {
    const text = 'x\n\n**b** *i* `c` ~~s~~';
    const { found } = decorate(text, 0);
    expect(hidden(found)).toEqual([
      [3, 5],
      [6, 8], // **b**
      [9, 10],
      [11, 12], // *i*
      [13, 14],
      [15, 16], // `c`
      [17, 19],
      [20, 22], // ~~s~~
    ]);
    // At the end of the line the cursor touches only ~~s~~: the rest of the line stays clean.
    expect(hidden(decorate(text, text.length).found)).toEqual([
      [3, 5],
      [6, 8],
      [9, 10],
      [11, 12],
      [13, 14],
      [15, 16],
    ]);
  });

  it('shows only the marks of the span the cursor is inside, on the same line', () => {
    const text = '**a** and *b* and `c`';
    // Inside "b": only its stars show.
    expect(hidden(decorate(text, 11).found)).toEqual([
      [0, 2],
      [3, 5],
      [18, 19],
      [20, 21],
    ]);
    // Between spans, nothing shows.
    expect(hidden(decorate(text, 7).found)).toHaveLength(6);
  });

  it('shows a span when the cursor touches either end of it', () => {
    const text = 'x **b** y';
    expect(hidden(decorate(text, 2).found)).toEqual([]);
    expect(hidden(decorate(text, 7).found)).toEqual([]);
    expect(hidden(decorate(text, 1).found)).toEqual([
      [2, 4],
      [5, 7],
    ]);
  });

  it('shows both marks of nested spans the cursor is in', () => {
    const text = 'x **bold _it_** y';
    expect(hidden(decorate(text, 11).found)).toEqual([]);
  });

  it('keeps a heading clean while the cursor is in its text, and shows # when it is in the mark', () => {
    const text = '## Goals';
    expect(hidden(decorate(text, 3).found)).toEqual([[0, 3]]);
    expect(hidden(decorate(text, 8).found)).toEqual([[0, 3]]);
    expect(hidden(decorate(text, 0).found)).toEqual([]);
    expect(hidden(decorate(text, 2).found)).toEqual([]);
  });

  it('leaves only the text of a link, and shows the address again under the cursor', () => {
    const text = 'x\n\nsee [site](https://example.com) now';
    const { found } = decorate(text, 0);
    // "[" and "](https://example.com)" go; "site" stays.
    expect(hidden(found)).toEqual([
      [7, 8],
      [12, 34],
    ]);
    expect(cls(found, 'cm-md-link')).toHaveLength(1);
    expect(hidden(decorate(text, 12).found)).toEqual([]);
  });

  it('hides the > of a quote with its space, but never the fences of a code block', () => {
    const { found } = decorate('x\n\n> quoted\n\n```\ncode\n```\n', 0);
    expect(hidden(found)).toEqual([[3, 5]]);
  });

  it('does not hide the number of a list, a plain - or the dash of a table', () => {
    const { found } = decorate('x\n\n- one\n1. two\n\n| a | b |\n|---|---|\n', 0);
    expect(hidden(found)).toEqual([]);
  });

  it('never shows marks for a selection, only for a cursor', () => {
    const text = '# One\n\n# Two\n\n# Three\n';
    const state = EditorState.create({
      doc: text,
      selection: EditorSelection.range(0, 13),
      extensions: [markdownSupport()],
    });
    ensureSyntaxTree(state, state.doc.length, 5000);
    const view = {
      state,
      visibleRanges: [{ from: 0, to: state.doc.length }],
    } as unknown as Pick<EditorView, 'state' | 'visibleRanges'>;
    const { all } = buildDecorations(view, OPTIONS);
    const hiddenRanges: number[][] = [];
    all.between(0, text.length, (from, to, value) => {
      if (value === HIDDEN) hiddenRanges.push([from, to]);
    });
    expect(hiddenRanges).toEqual([
      [0, 2],
      [7, 9],
      [14, 16],
    ]);
  });

  it('makes hidden marks atomic, so the cursor jumps over them', () => {
    const { atomic } = decorate('x\n\n**b** and `c`', 0);
    expect(atomic).toBe(4);
  });
});

describe('never mode', () => {
  it('keeps marks hidden with the cursor inside a span or a heading mark', () => {
    expect(hidden(decorate('x **b** y', 4, 'never').found)).toEqual([
      [2, 4],
      [5, 7],
    ]);
    expect(hidden(decorate('## Goals', 0, 'never').found)).toEqual([[0, 3]]);
  });

  it('still shows a link address while the cursor is in the link', () => {
    const text = 'see [site](https://example.com)';
    expect(hidden(decorate(text, 6, 'never').found)).toEqual([]);
    expect(hidden(decorate(text, 0, 'never').found)).toHaveLength(2);
  });
});

describe('task lists', () => {
  it('shows a checkbox in place of [ ] and [x], and dims a done task', () => {
    const { found } = decorate('- [ ] open\n- [x] done\n- [X] also\n', 0);
    const boxes = found.filter((d) => d.widget);
    expect(boxes.map((d) => [d.from, d.to])).toEqual([
      [2, 5],
      [13, 16],
      [24, 27],
    ]);
    expect(cls(found, 'cm-md-task-done').filter((d) => d.line)).toHaveLength(2);
  });

  it('leaves a bracket that is not a task alone', () => {
    const { found } = decorate('- [maybe] later\n[ ] alone\n', 0);
    expect(found.filter((d) => d.widget)).toEqual([]);
  });
});

describe('tables', () => {
  const table = '| Field | Meaning |\n|---|---|\n| a | b |\n';

  it('gives each row the table style and the header its own', () => {
    const { found } = decorate(table, 0);
    expect(cls(found, 'cm-md-table').filter((d) => d.line)).toHaveLength(3);
    expect(cls(found, 'cm-md-table-head').filter((d) => d.line)).toHaveLength(1);
  });

  it('dims the pipes and the divider row, and changes no text', () => {
    const { found } = decorate(table, 0);
    expect(cls(found, 'cm-md-syntax').length).toBeGreaterThanOrEqual(6);
    expect(hidden(found)).toEqual([]);
  });
});
