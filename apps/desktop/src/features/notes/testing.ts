import type { NotePrivacy } from './useNotePrivacy';
import type { NoteSecrets } from './useNoteSecrets';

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

export const quietSecrets = (patch: Partial<NoteSecrets> = {}): NoteSecrets => ({
  asking: false,
  message: null,
  say: () => {},
  dismiss: () => {},
  add: () => Promise.resolve('new1'),
  settle: () => Promise.resolve(),
  read: () => Promise.resolve('hunter2'),
  copy: () => {},
  onAway: () => () => {},
  closed: () => {},
  hideFound: () => {},
  updateLink: () => {},
  replaceBackups: () => {},
  ...patch,
});
