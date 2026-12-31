import { Facet, type EditorState } from '@codemirror/state';

/**
 * What a text of the editor says outside of it, and where it is drawn by other means (a grid): the secrets of a note become
 * dots (D-200). An editor without secrets changes nothing.
 */
export const standIn = Facet.define<(text: string, state: EditorState) => string>();

export function leaving(state: EditorState, text: string): string {
  return state.facet(standIn).reduce((words, change) => change(words, state), text);
}
