import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  Facet,
  findClusterBreak,
  type EditorState,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type Command,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import type { MarkdownMarks } from '@/lib/editorPrefs';
import { TaskCheckbox } from './taskList';

/**
 * When marks show (D-099): `editing` shows the marks of the span the cursor is in or touches;
 * `never` keeps them hidden (a link's address still opens while the cursor is in the link).
 */
export const marksMode = Facet.define<MarkdownMarks, MarkdownMarks>({
  combine: (values) => values[0] ?? 'editing',
});

/** Inline spans whose marks show while the cursor is in them or touches them. */
const SPANS = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode', 'Link']);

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
  /** The hidden marks of inline spans (`**`, `_`, `~~`, `` ` ``, link brackets) only. */
  inline: DecorationSet;
}

/** The cursors (empty selections); a selection never reveals marks. */
function cursorsOf(state: EditorState): number[] {
  return state.selection.ranges.filter((range) => range.empty).map((range) => range.head);
}

/**
 * The decorations for what is on screen. The text itself is never changed: marks are only drawn
 * differently or left out of the drawing. In `editing` mode an inline span's marks show while a
 * cursor is inside it or touches it, and a heading's `#` or a quote's `>` while a cursor is in the
 * mark itself; the rest of the line stays clean. In `never` mode they stay hidden.
 */
export function buildDecorations(
  view: Pick<EditorView, 'state' | 'visibleRanges'>,
  options: LiveOptions,
): Built {
  const { state } = view;
  const doc = state.doc;
  const mode = state.facet(marksMode);
  const cursors = cursorsOf(state);
  const all: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const inline: Range<Decoration>[] = [];
  const styledLines = new Set<string>();

  /** A cursor inside `[from, to]`, the ends included. */
  const touched = (from: number, to: number) => cursors.some((at) => at >= from && at <= to);
  /** A cursor inside `[from, to)`: in a block mark, not just after it. */
  const within = (from: number, to: number) => cursors.some((at) => at >= from && at < to);
  const hide = (from: number, to: number, isInline = false) => {
    if (to <= from) return false;
    const range = HIDDEN.range(from, to);
    all.push(range);
    atomic.push(range);
    if (isInline) inline.push(range);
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

        const parentNode = ref.node.parent;
        const parent = parentNode?.name ?? '';
        const spanShown =
          mode === 'editing' && parentNode && SPANS.has(parent)
            ? touched(parentNode.from, parentNode.to)
            : false;
        let hidden = false;
        if (name === 'HeaderMark' && parent.startsWith('ATXHeading')) {
          const end = withSpace(ref.to);
          const shown = mode === 'editing' && within(doc.lineAt(ref.from).from, end);
          if (!shown) hidden = hide(ref.from, end);
        } else if (name === 'QuoteMark') {
          const end = withSpace(ref.to);
          const shown = mode === 'editing' && within(doc.lineAt(ref.from).from, end);
          if (!shown) hidden = hide(ref.from, end);
        } else if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
          if (!spanShown) hidden = hide(ref.from, ref.to, true);
        } else if (name === 'CodeMark' && parent === 'InlineCode') {
          if (!spanShown) hidden = hide(ref.from, ref.to, true);
        } else if (name === 'Link' && ref.node.getChild('URL')) {
          // [text](address): leave only "text". The address is content, not a mark, so it shows
          // while the cursor is in the link in either mode, to be read and changed.
          const marks = ref.node.getChildren('LinkMark');
          const open = marks[0];
          const close = marks[1];
          if (open && close && !touched(ref.from, ref.to)) {
            hide(open.from, open.to, true);
            hide(close.from, ref.to, true);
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
  return {
    all: Decoration.set(all, true),
    atomic: Decoration.set(atomic, true),
    inline: Decoration.set(inline, true),
  };
}

/** The hidden inline marks that end (backward) or start (forward) exactly at `pos`, followed. */
function pastHiddenMarks(inline: DecorationSet, pos: number, forward: boolean): number {
  let at = pos;
  for (let moved = true; moved;) {
    moved = false;
    inline.between(at - 1, at + 1, (from, to) => {
      if (forward ? from === at : to === at) {
        at = forward ? to : from;
        moved = true;
        return false;
      }
      return undefined;
    });
  }
  return at;
}

/** The inline span (bold, code…) whose content is exactly `[from, to)`, if any. */
function spanAround(state: EditorState, from: number, to: number) {
  type TreeNode = ReturnType<ReturnType<typeof syntaxTree>['resolveInner']>;
  for (
    let node: TreeNode | null = syntaxTree(state).resolveInner(from, 1);
    node;
    node = node.parent
  ) {
    if (!SPANS.has(node.name)) continue;
    const marks = node.getChildren(node.name === 'InlineCode' ? 'CodeMark' : 'EmphasisMark');
    const strike = node.getChildren('StrikethroughMark');
    const all = [...marks, ...strike].sort((a, b) => a.from - b.from);
    const open = all[0];
    const close = all[all.length - 1];
    if (open && close && open.to === from && close.from === to) return node;
    return null;
  }
  return null;
}

/**
 * Backspace and Delete next to hidden marks in `never` mode: they delete the character beyond the
 * marks instead of the marks themselves, so `**bold**|` loses its "d", not its closing `**`. When
 * that empties the span, the whole span goes. Other cases fall through to the default keys.
 */
function deleteOverMarks(forward: boolean, plugin: ViewPlugin<{ built: Built }>): Command {
  return (view) => {
    if (view.state.facet(marksMode) !== 'never' || view.state.readOnly) return false;
    const { main } = view.state.selection;
    if (!main.empty || view.state.selection.ranges.length > 1) return false;
    const inline = view.plugin(plugin)?.built.inline;
    if (!inline) return false;
    const head = main.head;
    const edge = pastHiddenMarks(inline, head, forward);
    if (edge === head) return false;
    const line = view.state.doc.lineAt(edge);
    if (forward ? edge >= line.to : edge <= line.from) return false;
    const offset = edge - line.from;
    const other = line.from + findClusterBreak(line.text, offset, forward);
    const [from, to] = forward ? [edge, other] : [other, edge];
    const span = spanAround(view.state, from, to);
    const change = span ? { from: span.from, to: span.to } : { from, to };
    const removed = change.to - change.from;
    const cursor = span ? span.from : forward ? head : head - removed;
    view.dispatch({
      changes: change,
      selection: EditorSelection.cursor(cursor),
      scrollIntoView: true,
      userEvent: forward ? 'delete.forward' : 'delete.backward',
    });
    return true;
  };
}

/**
 * Live markdown styling: headings, bold, italic, code, quotes, links, tables and task lists look
 * like what they mean. A span's markup shows while the cursor is in it (or never, per
 * `marksMode`). Only the visible part is styled.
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
          update.startState.facet(marksMode) !== update.state.facet(marksMode) ||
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
    keymap.of([
      { key: 'Backspace', run: deleteOverMarks(false, plugin) },
      { key: 'Delete', run: deleteOverMarks(true, plugin) },
    ]),
  ];
}
