import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  search,
  setSearchQuery,
} from '@codemirror/search';
import { EditorState, type Extension, type Text } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { COUNT_LIMIT } from '@/components/ui/FindBar';

/** Room (px) kept above and below a match that is scrolled to. */
const MARGIN = 80;

/**
 * Find in the text of a doc (D-151): the matches, the keys and where the bar goes come from CodeMirror; the bar itself is
 * ours (`EditorFind`), drawn into the element `onHost` hands over while find is open. What is typed is taken as it is
 * (no patterns), and capitals do not matter.
 */
export function findSupport(
  onHost: (host: HTMLElement | null) => void,
  phrases: Record<string, string>,
): Extension {
  return [
    search({
      literal: true,
      caseSensitive: false,
      createPanel: () => {
        const dom = document.createElement('div');
        return {
          dom,
          top: true,
          mount: () => onHost(dom),
          destroy: () => onHost(null),
        };
      },
      scrollToMatch: (range) => EditorView.scrollIntoView(range, { y: 'nearest', yMargin: MARGIN }),
    }),
    // What CodeMirror itself says to a screen reader as it goes to a match.
    EditorState.phrases.of(phrases),
    keymap.of([
      { key: 'Mod-f', run: openSearchPanel },
      { key: 'Mod-g', run: findNext, shift: findPrevious, preventDefault: true },
      { key: 'Escape', run: closeSearchPanel },
    ]),
  ];
}

export { closeSearchPanel, findNext, findPrevious, openSearchPanel };

/** What is looked for now. */
export function queryOf(state: EditorState): string {
  return getSearchQuery(state).search;
}

/** Looks for `text` from the start of the selection on, so typing more letters stays at the same match. */
export function lookFor(view: EditorView, text: string) {
  const query = new SearchQuery({ search: text, literal: true });
  view.dispatch({ effects: setSearchQuery.of(query) });
  if (text === '') return;
  const matches = matchesOf(view.state.doc, text);
  const { from } = view.state.selection.main;
  const match = matches.find((item) => item.from >= from) ?? matches[0];
  if (!match) return;
  view.dispatch({
    selection: { anchor: match.from, head: match.to },
    effects: EditorView.scrollIntoView(match.from, { y: 'nearest', yMargin: MARGIN }),
    userEvent: 'select.search',
  });
}

/** Where `text` stands in the doc, up to one more than can be counted. */
export function matchesOf(doc: Text, text: string): { from: number; to: number }[] {
  if (text === '') return [];
  const found: { from: number; to: number }[] = [];
  const cursor = new SearchQuery({ search: text, literal: true }).getCursor(doc);
  for (let next = cursor.next(); !next.done && found.length <= COUNT_LIMIT; next = cursor.next()) {
    found.push({ from: next.value.from, to: next.value.to });
  }
  return found;
}
