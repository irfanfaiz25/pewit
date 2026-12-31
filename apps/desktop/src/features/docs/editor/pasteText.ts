import { isolateHistory } from '@codemirror/commands';
import { Prec, type EditorState, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { codeAt } from './codeBlocks';
import { insideNode } from './formatting';
import { htmlToMarkdown } from './htmlToMarkdown';
import { ITEM, asText } from './lines';
import { linkWords, normalizeLink } from './linkEdit';
import { blockAround } from './tableEditing';

/** How long after ⇧⌘V the paste it asked for may come. */
const PLAIN_MS = 1000;

const pasted = (text: string, from: number, to: number): TransactionSpec => ({
  changes: { from, to, insert: asText(text) },
  selection: { anchor: from + text.length },
  scrollIntoView: true,
  userEvent: 'input.paste',
  annotations: isolateHistory.of('full'),
});

/** Markdown in place of the selection: words go into the line, blocks get lines of their own. */
export function pasteMarkdown(state: EditorState, markdown: string): TransactionSpec {
  const { from, to } = state.selection.main;
  const block = /\n|^(#{1,6} |[-*+] |\d+[.)] |> |```|---$)/.test(markdown);
  if (!block) return pasted(markdown, from, to);
  const line = state.doc.lineAt(from);
  const item = ITEM.exec(line.text);
  // A list pasted into an empty item takes its place.
  if (item && item[0].length === line.length && ITEM.test(markdown) && to === line.to) {
    const pad = item[1] ?? '';
    return pasted(markdown.replace(/^(?=.)/gm, pad), line.from, to);
  }
  const { before, after } = blockAround(state, from, to);
  const spec = pasted(before + markdown + after, from, to);
  return { ...spec, selection: { anchor: from + before.length + markdown.length } };
}

/** The words of a paste, as the editor's own paste would take them. */
const pastedText = (state: EditorState, data: DataTransfer) =>
  state
    .facet(EditorView.clipboardInputFilter)
    .reduce((text, filter) => filter(text, state), data.getData('text/plain'));

/** What a paste becomes, or null when the editor's own paste is right. */
export function pasteSpec(
  state: EditorState,
  text: string,
  html: string,
  plain: boolean,
): TransactionSpec | null {
  const { from, to, empty } = state.selection.main;
  const lines = text.replace(/\r\n?/g, '\n');
  // Code stays as it is: no tables, no links, no lists.
  if (plain || codeAt(state, from)) return lines ? pasted(lines, from, to) : null;
  if (['Table', 'InlineCode', 'CodeBlock', 'FencedCode'].some((name) => insideNode(state, name))) {
    return null;
  }
  const words = state.sliceDoc(from, to);
  const address = /^(https?:\/\/|mailto:)\S+$/i.test(text.trim()) ? normalizeLink(text) : null;
  if (address && !empty && !words.includes('\n') && words.trim()) {
    if (insideNode(state, 'Link') || /^https?:\/\/\S+$/i.test(words)) return null;
    return pasted(`[${linkWords(words)}](${address})`, from, to);
  }
  const markdown = html && !address ? htmlToMarkdown(html) : null;
  return markdown && markdown !== lines.trim() ? pasteMarkdown(state, markdown) : null;
}

/**
 * Paste (21C): an address over chosen words makes a link, formatted text keeps its form as Markdown, and code stays as it is. ⇧⌘V
 * pastes plain: `askPlain` asks macOS for it, since a web view has no key for that.
 */
export function pasteText(askPlain: () => void): Extension {
  let plainUntil = 0;
  return [
    EditorView.domEventHandlers({
      paste: (event, view) => {
        const data = event.clipboardData;
        if (!data || view.state.readOnly) return false;
        const plain = Date.now() < plainUntil;
        plainUntil = 0;
        const spec = pasteSpec(
          view.state,
          pastedText(view.state, data),
          data.getData('text/html'),
          plain,
        );
        if (!spec) return false;
        event.preventDefault();
        view.dispatch(spec);
        return true;
      },
    }),
    Prec.high(
      keymap.of([
        {
          key: 'Mod-Shift-v',
          run: () => {
            plainUntil = Date.now() + PLAIN_MS;
            askPlain();
            return true;
          },
        },
      ]),
    ),
  ];
}
