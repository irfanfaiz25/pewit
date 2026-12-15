import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { TaskCheckbox } from './taskList';

/** Classes for a whole line, by the markdown node that starts it. */
const LINE_CLASS: Record<string, string> = {
  ATXHeading1: 'cm-md-h1',
  ATXHeading2: 'cm-md-h2',
  ATXHeading3: 'cm-md-h3',
  ATXHeading4: 'cm-md-h4',
  ATXHeading5: 'cm-md-h5',
  ATXHeading6: 'cm-md-h6',
  SetextHeading1: 'cm-md-h1',
  SetextHeading2: 'cm-md-h2',
  Blockquote: 'cm-md-quote',
  FencedCode: 'cm-md-codeblock',
  CodeBlock: 'cm-md-codeblock',
  Table: 'cm-md-table',
  TableHeader: 'cm-md-table-head',
};

/** Classes for a run of text, by the markdown node it is. */
const MARK_CLASS: Record<string, string> = {
  StrongEmphasis: 'cm-md-strong',
  Emphasis: 'cm-md-em',
  Strikethrough: 'cm-md-strike',
  InlineCode: 'cm-md-code',
  Link: 'cm-md-link',
  URL: 'cm-md-url',
  // The characters that only make the style: #, *, `, [], >, - and 1.
  HeaderMark: 'cm-md-syntax',
  EmphasisMark: 'cm-md-syntax',
  StrikethroughMark: 'cm-md-syntax',
  CodeMark: 'cm-md-syntax',
  LinkMark: 'cm-md-syntax',
  QuoteMark: 'cm-md-syntax',
  ListMark: 'cm-md-syntax',
  TableDelimiter: 'cm-md-syntax',
};

/** Hides the characters it covers. Shared, so tests (and the cursor logic) can recognise it. */
export const HIDDEN = Decoration.replace({});

export interface LiveOptions {
  /** Accessible name of a task checkbox. */
  taskLabel: string;
  /** Tooltip of a link. */
  linkHint: string;
}

interface Built {
  /** Everything that styles or hides text. */
  all: DecorationSet;
  /** What the cursor must jump over as one piece: hidden marks and checkboxes. */
  atomic: DecorationSet;
}

/** The lines the selection touches: their markdown stays visible so it can be edited. */
function activeLines(state: EditorState): Set<number> {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    const last = state.doc.lineAt(range.to).number;
    for (let n = state.doc.lineAt(range.from).number; n <= last; n += 1) lines.add(n);
  }
  return lines;
}

/**
 * The decorations for what is on screen. The text itself is never changed: marks are only drawn
 * differently or left out of the drawing, and only on lines the cursor is not in.
 */
export function buildDecorations(
  view: Pick<EditorView, 'state' | 'visibleRanges'>,
  options: LiveOptions,
): Built {
  const { state } = view;
  const doc = state.doc;
  const active = activeLines(state);
  const all: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const styledLines = new Set<string>();

  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  const hide = (from: number, to: number) => {
    if (to <= from || isActive(from)) return false;
    const range = HIDDEN.range(from, to);
    all.push(range);
    atomic.push(range);
    return true;
  };
  const styleLine = (pos: number, cls: string) => {
    const line = doc.lineAt(pos);
    const key = `${line.number}:${cls}`;
    if (styledLines.has(key)) return;
    styledLines.add(key);
    all.push(Decoration.line({ class: cls }).range(line.from));
  };
  /** A mark plus the single space after it (`# `, `> `), so no gap is left behind. */
  const withSpace = (to: number) => (doc.sliceString(to, to + 1) === ' ' ? to + 1 : to);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        const { name } = ref;
        const lineClass = LINE_CLASS[name];
        if (lineClass) {
          const last = doc.lineAt(Math.max(ref.from, ref.to - 1)).number;
          for (let n = doc.lineAt(ref.from).number; n <= last; n += 1) {
            styleLine(doc.line(n).from, lineClass);
          }
        }

        const parent = ref.node.parent?.name ?? '';
        let hidden = false;
        if (name === 'HeaderMark' && parent.startsWith('ATXHeading')) {
          hidden = hide(ref.from, withSpace(ref.to));
        } else if (name === 'QuoteMark') {
          hidden = hide(ref.from, withSpace(ref.to));
        } else if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
          hidden = hide(ref.from, ref.to);
        } else if (name === 'CodeMark' && parent === 'InlineCode') {
          hidden = hide(ref.from, ref.to);
        } else if (name === 'Link' && ref.node.getChild('URL')) {
          // [text](address): leave only "text".
          const marks = ref.node.getChildren('LinkMark');
          const open = marks[0];
          const close = marks[1];
          if (open && close) {
            hide(open.from, open.to);
            hide(close.from, ref.to);
          }
        } else if (name === 'TaskMarker') {
          const checked = /x/i.test(doc.sliceString(ref.from, ref.to));
          const widget = Decoration.replace({
            widget: new TaskCheckbox(checked, options.taskLabel),
          }).range(ref.from, ref.to);
          all.push(widget);
          atomic.push(widget);
          if (checked) styleLine(ref.from, 'cm-md-task-done');
          return;
        }

        const markClass = MARK_CLASS[name];
        if (markClass && !hidden && ref.to > ref.from) {
          const attributes = name === 'Link' ? { title: options.linkHint } : undefined;
          all.push(Decoration.mark({ class: markClass, attributes }).range(ref.from, ref.to));
        }
      },
    });
  }
  // `true` sorts the ranges, which come in tree order and not in position order.
  return { all: Decoration.set(all, true), atomic: Decoration.set(atomic, true) };
}

/**
 * Live markdown styling: headings, bold, italic, code, quotes, links, tables and task lists look
 * like what they mean. The markup of a line shows again while the cursor is in it. Only the
 * visible part is styled.
 */
export function liveMarkdown(options: LiveOptions) {
  const plugin = ViewPlugin.fromClass(
    class {
      built: Built;

      constructor(view: EditorView) {
        this.built = buildDecorations(view, options);
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.built = buildDecorations(update.view, options);
        }
      }
    },
    { decorations: (value) => value.built.all },
  );
  return [
    plugin,
    EditorView.atomicRanges.of((view) => view.plugin(plugin)?.built.atomic ?? Decoration.none),
  ];
}
