import { Facet } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import type { Command } from '@codemirror/view';

/** "Make secret" (D-200), given by an editor whose text can hold secrets: that of a note. */
export const secretMaker = Facet.define<Command>();

export const canMakeSecret = (state: EditorState) => state.facet(secretMaker).length > 0;

export const makeSecret: Command = (view) =>
  view.state.facet(secretMaker).some((command) => command(view));
