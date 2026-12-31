import type { NotePrivacy } from './useNotePrivacy';

/** Nothing asked and nothing to undo: for tests and the layout page. */
export const quietPrivacy = (patch: Partial<NotePrivacy> = {}): NotePrivacy => ({
  set: () => {},
  asking: null,
  removeLink: () => {},
  keepLink: () => {},
  made: null,
  undo: () => {},
  ...patch,
});
