import { syntaxTree } from '@codemirror/language';
import { type Range } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view';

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
};

/** Classes for a run of text, by the markdown node it is. */
const MARK_CLASS: Record<string, string> = {
  StrongEmphasis: 'cm-md-strong',
  Emphasis: 'cm-md-em',
  InlineCode: 'cm-md-code',
  Link: 'cm-md-link',
  URL: 'cm-md-url',
  // The characters that only make the style: #, *, `, [], >, - and 1.
  HeaderMark: 'cm-md-syntax',
  EmphasisMark: 'cm-md-syntax',
  CodeMark: 'cm-md-syntax',
  LinkMark: 'cm-md-syntax',
  QuoteMark: 'cm-md-syntax',
  ListMark: 'cm-md-syntax',
};

/** The decorations for what is on screen. The text itself is never changed. */
export function buildDecorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const doc = view.state.doc;
  const styledLines = new Set<string>();

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        const lineClass = LINE_CLASS[node.name];
        if (lineClass) {
          const first = doc.lineAt(node.from).number;
          const last = doc.lineAt(Math.max(node.from, node.to - 1)).number;
          for (let number = first; number <= last; number += 1) {
            const key = `${number}:${lineClass}`;
            if (styledLines.has(key)) continue;
            styledLines.add(key);
            ranges.push(Decoration.line({ class: lineClass }).range(doc.line(number).from));
          }
        }
        const markClass = MARK_CLASS[node.name];
        if (markClass && node.to > node.from) {
          ranges.push(Decoration.mark({ class: markClass }).range(node.from, node.to));
        }
      },
    });
  }
  // `true` sorts the ranges, which come in tree order and not in position order.
  return Decoration.set(ranges, true);
}

/**
 * Live markdown styling: headings, bold, italic, code, quotes and links look like what they mean
 * while the markdown stays visible and editable. Only the visible part is styled.
 */
export const liveMarkdown = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
