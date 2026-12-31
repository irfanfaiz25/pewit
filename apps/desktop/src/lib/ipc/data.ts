import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { AppError } from './generated/AppError';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { PromotedNote } from './generated/PromotedNote';
import type { Doc } from './generated/Doc';
import type { DocContent } from './generated/DocContent';
import type { NewDoc } from './generated/NewDoc';
import type { NewNote } from './generated/NewNote';
import type { NewSpace } from './generated/NewSpace';
import type { NewTodo } from './generated/NewTodo';
import type { Note } from './generated/Note';
import type { NotePatch } from './generated/NotePatch';
import type { NoteColor } from './generated/NoteColor';
import type { ParsedTodo } from './generated/ParsedTodo';
import type { NewTaskLine } from './generated/NewTaskLine';
import type { PastePreview } from './generated/PastePreview';
import type { PastedLine } from './generated/PastedLine';
import type { StepCount } from './generated/StepCount';
import type { SeriesBadge } from './generated/SeriesBadge';
import type { SeriesEnd } from './generated/SeriesEnd';
import type { SeriesRule } from './generated/SeriesRule';
import type { SkippedTodo } from './generated/SkippedTodo';
import type { TodoSeries } from './generated/TodoSeries';
import type { TodoStep } from './generated/TodoStep';
import type { SearchHit } from './generated/SearchHit';
import type { Space } from './generated/Space';
import type { SpacePatch } from './generated/SpacePatch';
import type { NewReminder } from './generated/NewReminder';
import type { Reminder } from './generated/Reminder';
import type { Checkin } from './generated/Checkin';
import type { CheckinOverview } from './generated/CheckinOverview';
import type { Draft } from './generated/Draft';
import type { Format } from './generated/Format';
import type { NewTemplate } from './generated/NewTemplate';
import type { Postpone } from './generated/Postpone';
import type { Section } from './generated/Section';
import type { Template } from './generated/Template';
import type { TemplatePatch } from './generated/TemplatePatch';
import type { ReminderLine } from './generated/ReminderLine';
import type { ReminderPatch } from './generated/ReminderPatch';
import type { ReminderState } from './generated/ReminderState';
import type { ReminderTarget } from './generated/ReminderTarget';
import type { RepeatKind } from './generated/RepeatKind';
import type { SnoozePreset } from './generated/SnoozePreset';
import type { TargetKind } from './generated/TargetKind';
import type { Todo } from './generated/Todo';
import type { TodoBulk } from './generated/TodoBulk';
import type { TodoCounts } from './generated/TodoCounts';
import type { TodoPlace } from './generated/TodoPlace';
import type { TodoSnapshot } from './generated/TodoSnapshot';
import type { TodoSort } from './generated/TodoSort';
import type { TodoPatch } from './generated/TodoPatch';
import type { SpaceColor } from './generated/SpaceColor';
import type { TodoView } from './generated/TodoView';

export type {
  AppError,
  Checkin,
  CheckinOverview,
  Draft,
  Format,
  NewTemplate,
  Section,
  Template,
  TemplatePatch,
  ItemsChanged,
  Doc,
  DocContent,
  NewDoc,
  PromotedNote,
  NewNote,
  NewReminder,
  NewSpace,
  NewTodo,
  Note,
  NotePatch,
  NoteColor,
  ParsedTodo,
  NewTaskLine,
  PastePreview,
  PastedLine,
  StepCount,
  SeriesBadge,
  SeriesEnd,
  SeriesRule,
  SkippedTodo,
  TodoSeries,
  TodoSnapshot,
  TodoStep,
  Postpone,
  Reminder,
  ReminderLine,
  ReminderPatch,
  ReminderState,
  ReminderTarget,
  RepeatKind,
  SearchHit,
  SnoozePreset,
  TargetKind,
  Space,
  SpaceColor,
  SpacePatch,
  Todo,
  TodoBulk,
  TodoCounts,
  TodoPatch,
  TodoPlace,
  TodoSort,
  TodoView,
};

/** Options of a todo list; everything but the view is optional. */
export interface TodoListOptions {
  spaceId?: string;
  view: TodoView;
  includeDone?: boolean;
}

/**
 * The typed client for the data commands (`src-tauri/src/commands`). The types come from Rust
 * (`generated/`), so a change on one side that is not made on the other fails the type check.
 */
export interface DataApi {
  spacesList(includeArchived?: boolean): Promise<Space[]>;
  spacesCreate(space: NewSpace): Promise<Space>;
  spacesUpdate(id: string, patch: SpacePatch): Promise<Space>;
  spacesMove(id: string, after?: string): Promise<Space>;
  spacesSetArchived(id: string, archived: boolean): Promise<Space>;

  todosList(options: TodoListOptions): Promise<Todo[]>;
  todosCounts(spaceId?: string): Promise<TodoCounts>;
  todosParse(text: string): Promise<ParsedTodo>;
  todosCreate(todo: NewTodo): Promise<Todo>;
  /** `remind` is the bell on the preview; leave it out to follow the setting. */
  todosQuickAdd(spaceId: string, text: string, remind?: boolean): Promise<Todo>;
  todosUpdate(id: string, patch: Partial<TodoPatch>): Promise<Todo>;
  /** Pushes a todo to tomorrow or next Monday, counted from today; its time is kept. */
  todosPostpone(id: string, preset: Postpone): Promise<Todo>;
  /** Moves every overdue open todo (of one Space) to today; resolves to the ones that moved. */
  todosCarryOver(spaceId?: string): Promise<Todo[]>;
  /** Marks a todo up next or blocked (for the check-in), or stars it; a flag left out stays. */
  todosSetFlags(
    id: string,
    flags: { upNext?: boolean; blocked?: boolean; starred?: boolean },
  ): Promise<Todo>;
  todosSetDone(id: string, done: boolean): Promise<Todo>;
  todosDelete(id: string): Promise<Todo>;
  todosRestore(id: string): Promise<Todo>;
  todosMove(id: string, after?: string): Promise<Todo>;
  /** A copy right under the todo (title, notes, due, star, open steps); resolves to the copy. */
  todosDuplicate(id: string): Promise<Todo>;
  /** One change to many todos in one go; resolves to the changed todos as they were before. */
  todosBulk(action: TodoBulk): Promise<Todo[]>;
  /** The sort remembered per Space and view (keys from `sortKey`). */
  todosSortsGet(): Promise<Partial<Record<string, TodoSort>>>;
  todosSortSet(key: string, sort: TodoSort): Promise<void>;
  /** The list views that hide their completed todos. */
  todosDoneHiddenGet(): Promise<string[]>;
  todosDoneHiddenSet(view: string, hidden: boolean): Promise<void>;
  /** What a pasted text would become: its list lines, or none when it is one line. */
  todosParsePaste(text: string): Promise<PastePreview>;
  /** Makes several tasks (with their steps) in one transaction; resolves to them in order. */
  todosCreateMany(spaceId: string, tasks: NewTaskLine[], remind?: boolean): Promise<Todo[]>;

  /** The steps of a todo, in order. */
  stepsList(todoId: string): Promise<TodoStep[]>;
  /** Ticked and total steps of each todo that has any, in a Space or everywhere. */
  stepsCounts(spaceId?: string): Promise<StepCount[]>;

  /** A todo with its repeat, steps and reminder, for the view it is open in (D-198). */
  todosSnapshot(id: string): Promise<TodoSnapshot>;
  /** Brings a todo back to a snapshot, all of it or nothing; resolves to how it is now. */
  todosRestoreEdit(snapshot: TodoSnapshot): Promise<TodoSnapshot>;
  /** "2 of 3" (or a repeat mark) for the todos of live series. */
  seriesBadges(spaceId?: string): Promise<SeriesBadge[]>;
  /** Makes an open todo repeat, changes its rule, or stops it repeating (`null`). */
  todosSetRepeat(id: string, rule: SeriesRule | null): Promise<Todo>;
  /** Skips this occurrence; the next one takes its place. */
  todosSkip(id: string): Promise<SkippedTodo>;
  /** Undoes a skip. */
  todosUnskip(skippedId: string, nextId: string | null): Promise<Todo>;
  /** Saves an edit for this occurrence and the next ones of its series. */
  todosUpdateSeries(id: string, patch: TodoPatch): Promise<Todo>;
  stepsAdd(todoId: string, title: string): Promise<TodoStep>;
  stepsRename(id: string, title: string): Promise<TodoStep>;
  stepsSetDone(id: string, done: boolean): Promise<TodoStep>;
  /** Puts the steps of a todo in this order (every step once). */
  stepsReorder(todoId: string, order: string[]): Promise<TodoStep[]>;
  /** Deletes a step for good; resolves to it, to put it back with `stepsRestore`. */
  stepsDelete(id: string): Promise<TodoStep>;
  stepsRestore(steps: TodoStep[]): Promise<TodoStep[]>;
  /** Turns steps into todos right after their todo; resolves to the new todos. */
  stepsToTasks(ids: string[]): Promise<Todo[]>;

  notesList(spaceId?: string): Promise<Note[]>;
  notesCreate(note: NewNote): Promise<Note>;
  notesUpdate(id: string, patch: NotePatch): Promise<Note>;
  notesSetPinned(id: string, pinned: boolean): Promise<Note>;
  /** Gives a note a paper colour (`none` for plain). */
  notesSetColor(id: string, color: NoteColor): Promise<Note>;
  /** Only for the person (D-199). With `endLink` its shared link is removed first; without, a live link refuses it. */
  notesSetPrivate(id: string, on: boolean, endLink: boolean): Promise<Note>;
  /** Stores the value of a piece of secret text (D-200); resolves to its id, for the reference in the text. */
  noteSecretAdd(noteId: string, value: string): Promise<string>;
  /** The value, to show it for a moment. */
  noteSecretShow(noteId: string, id: string): Promise<string>;
  /** Puts it on the clipboard for a minute, without giving it to the page. */
  noteSecretCopy(noteId: string, id: string): Promise<boolean>;
  /** Once the text without it is saved: removes what is left of it. Resolves to the live link that still shows it. */
  noteSecretSettle(noteId: string, id: string, value: string): Promise<string | null>;
  noteSecretUpdateLink(shareId: string): Promise<void>;
  /** Whether to say now that this note looks like it holds a password (once per note). */
  noteSecretAsk(noteId: string): Promise<boolean>;
  /** Makes a backup of now and deletes the older ones. */
  backupsReplace(): Promise<void>;
  /** The screen was locked or went dark. */
  onScreenAway(callback: () => void): Promise<() => void>;
  notesDelete(id: string): Promise<Note>;
  notesRestore(id: string): Promise<Note>;
  /** Makes a doc of the note in the same Space and deletes the note. */
  notesPromote(id: string): Promise<PromotedNote>;
  /** Undoes `notesPromote`: the doc goes to the trash and the note comes back. */
  notesUnpromote(noteId: string, docId: string): Promise<Note>;
  /** One note (a popped note's window reads its note with this). */
  notesGet(id: string): Promise<Note>;
  /** Pops a note out into a window of its own, or brings that window to the front (D-071). */
  notesPopOut(id: string): Promise<Note>;
  /** Puts a popped note back in the list and closes its window. */
  notesPopIn(id: string): Promise<Note>;
  /** Closes a popped note's window: the note goes back in the list, or away for good when it is empty. */
  notesPutAway(id: string): Promise<void>;
  /** A new note in a window beside note `id`'s, or in its place when `replace` puts that one away (D-152). */
  noteWindowNew(id: string, replace: boolean): Promise<void>;
  /** This note window was asked to say that there is no room for one more ("New note" in the menu bar). */
  onNotesFull(callback: () => void): Promise<() => void>;
  /** The Space the panel shows: a new note from the menu bar goes there. */
  spacesSetShown(id: string): Promise<void>;
  /** A popped note's own pin: keep its window above other windows. */
  noteWindowSetOnTop(id: string, onTop: boolean): Promise<void>;

  docsList(spaceId?: string): Promise<Doc[]>;
  /** Opens the editor window of a doc (or brings it to the front). */
  docsOpen(id: string): Promise<void>;
  docsCreate(doc: NewDoc): Promise<Doc>;
  docsRead(id: string): Promise<DocContent>;
  /** `expectedHash` is the hash from the last read or save; a different file makes it fail. */
  docsSave(id: string, content: string, expectedHash: string): Promise<Doc>;
  docsRename(id: string, title: string): Promise<Doc>;
  docsDelete(id: string): Promise<Doc>;
  docsRestore(id: string): Promise<Doc>;

  /** Open reminders, soonest first; only those about one todo, note or doc when `target` is given. */
  checkinTemplatesList(): Promise<Template[]>;
  checkinTemplatesCreate(template: NewTemplate): Promise<Template>;
  checkinTemplatesUpdate(id: string, patch: TemplatePatch): Promise<Template>;
  checkinTemplatesDelete(id: string): Promise<void>;
  /** The drafts waiting for the user and the saved check-ins. */
  checkinsOverview(): Promise<CheckinOverview>;
  /** "Check in now": a draft of one template at this moment. */
  checkinsStart(templateId: string): Promise<Checkin>;
  checkinsUpdateDraft(id: string, draft: Draft): Promise<Checkin>;
  /** The check-in as text, in the template's format unless one is given. */
  checkinsRender(id: string, language: string, format?: Format): Promise<string>;
  checkinsSave(id: string, language: string): Promise<Checkin>;
  checkinsDiscard(id: string): Promise<void>;

  remindersList(target?: ReminderTarget): Promise<Reminder[]>;
  /** Reads a quick-add line as "remind me ..."; saves nothing. */
  remindersParse(text: string): Promise<ReminderLine>;
  remindersQuickAdd(text: string): Promise<Reminder>;
  remindersCreate(reminder: NewReminder): Promise<Reminder>;
  remindersUpdate(id: string, patch: ReminderPatch): Promise<Reminder>;
  remindersSnooze(id: string, preset: SnoozePreset): Promise<Reminder>;
  /** A repeating reminder moves to its next time and is returned; a single one finishes (`null`). */
  remindersDone(id: string): Promise<Reminder | null>;
  remindersDelete(id: string): Promise<Reminder>;
  remindersRestore(id: string): Promise<Reminder>;

  search(query: string, spaceId?: string): Promise<SearchHit[]>;

  /** Called after any change, in every window. Returns an unsubscribe function. */
  onChanged(callback: (event: ItemsChanged) => void): Promise<() => void>;
}

export const tauriDataApi: DataApi = {
  spacesList: (includeArchived = false) => invoke('spaces_list', { includeArchived }),
  spacesCreate: (space) => invoke('spaces_create', { new: space }),
  spacesUpdate: (id, patch) => invoke('spaces_update', { id, patch }),
  spacesMove: (id, after) => invoke('spaces_move', { id, after: after ?? null }),
  spacesSetArchived: (id, archived) => invoke('spaces_set_archived', { id, archived }),

  todosList: ({ spaceId, view, includeDone = false }) =>
    invoke('todos_list', { query: { spaceId: spaceId ?? null, view, includeDone } }),
  todosCounts: (spaceId) => invoke('todos_counts', { spaceId: spaceId ?? null }),
  todosParse: (text) => invoke('todos_parse', { text }),
  todosCreate: (todo) => invoke('todos_create', { new: todo }),
  todosQuickAdd: (spaceId, text, remind) =>
    invoke('todos_quick_add', { spaceId, text, remind: remind ?? null }),
  todosUpdate: (id, patch) => invoke('todos_update', { id, patch: { clearDue: false, ...patch } }),
  todosPostpone: (id, preset) => invoke('todos_postpone', { id, preset }),
  todosCarryOver: (spaceId) => invoke('todos_carry_over', { spaceId: spaceId ?? null }),
  todosSetFlags: (id, flags) =>
    invoke('todos_set_flags', {
      id,
      upNext: flags.upNext ?? null,
      blocked: flags.blocked ?? null,
      starred: flags.starred ?? null,
    }),
  todosSetDone: (id, done) => invoke('todos_set_done', { id, done }),
  todosDelete: (id) => invoke('todos_delete', { id }),
  todosRestore: (id) => invoke('todos_restore', { id }),
  todosMove: (id, after) => invoke('todos_move', { id, after: after ?? null }),
  todosDuplicate: (id) => invoke('todos_duplicate', { id }),
  todosBulk: (action) => invoke('todos_bulk', { action }),
  todosSortsGet: () => invoke('todos_sorts_get'),
  todosSortSet: (key, sort) => invoke('todos_sort_set', { key, sort }),
  todosDoneHiddenGet: () => invoke('todos_done_hidden_get'),
  todosDoneHiddenSet: (view, hidden) => invoke('todos_done_hidden_set', { view, hidden }),
  todosParsePaste: (text) => invoke('todos_parse_paste', { text }),
  todosCreateMany: (spaceId, tasks, remind) =>
    invoke('todos_create_many', { spaceId, tasks, remind: remind ?? null }),

  stepsList: (todoId) => invoke('steps_list', { todoId }),
  stepsCounts: (spaceId) => invoke('steps_counts', { spaceId: spaceId ?? null }),

  todosSnapshot: (id) => invoke('todos_snapshot', { id }),
  todosRestoreEdit: (snapshot) => invoke('todos_restore_edit', { snapshot }),
  seriesBadges: (spaceId) => invoke('series_badges', { spaceId: spaceId ?? null }),
  todosSetRepeat: (id, rule) => invoke('todos_set_repeat', { id, rule }),
  todosSkip: (id) => invoke('todos_skip', { id }),
  todosUnskip: (skippedId, nextId) => invoke('todos_unskip', { skippedId, nextId }),
  todosUpdateSeries: (id, patch) => invoke('todos_update_series', { id, patch }),
  stepsAdd: (todoId, title) => invoke('steps_add', { todoId, title }),
  stepsRename: (id, title) => invoke('steps_rename', { id, title }),
  stepsSetDone: (id, done) => invoke('steps_set_done', { id, done }),
  stepsReorder: (todoId, order) => invoke('steps_reorder', { todoId, order }),
  stepsDelete: (id) => invoke('steps_delete', { id }),
  stepsRestore: (steps) => invoke('steps_restore', { steps }),
  stepsToTasks: (ids) => invoke('steps_to_tasks', { ids }),

  notesList: (spaceId) => invoke('notes_list', { spaceId: spaceId ?? null }),
  notesCreate: (note) => invoke('notes_create', { new: note }),
  notesUpdate: (id, patch) => invoke('notes_update', { id, patch }),
  notesSetPinned: (id, pinned) => invoke('notes_set_pinned', { id, pinned }),
  notesSetColor: (id, color) => invoke('notes_set_color', { id, color }),
  notesSetPrivate: (id, on, endLink) => invoke('notes_set_private', { id, private: on, endLink }),
  noteSecretAdd: (noteId, value) => invoke('note_secret_add', { noteId, value }),
  noteSecretShow: (noteId, id) => invoke('note_secret_show', { noteId, id }),
  noteSecretCopy: (noteId, id) => invoke('note_secret_copy', { noteId, id }),
  noteSecretSettle: (noteId, id, value) => invoke('note_secret_settle', { noteId, id, value }),
  noteSecretUpdateLink: async (shareId) => {
    await invoke('share_update', { id: shareId });
  },
  noteSecretAsk: (noteId) => invoke('note_secret_ask', { noteId }),
  backupsReplace: async () => {
    await invoke('backups_replace');
  },
  onScreenAway: (callback) => listen('screen://away', () => callback()),
  notesDelete: (id) => invoke('notes_delete', { id }),
  notesRestore: (id) => invoke('notes_restore', { id }),
  notesPromote: (id) => invoke('notes_promote', { id }),
  notesUnpromote: (noteId, docId) => invoke('notes_unpromote', { noteId, docId }),
  notesGet: (id) => invoke('notes_get', { id }),
  notesPopOut: (id) => invoke('notes_pop_out', { id }),
  notesPopIn: (id) => invoke('notes_pop_in', { id }),
  notesPutAway: (id) => invoke('notes_put_away', { id }),
  noteWindowNew: (id, replace) => invoke('note_window_new', { id, replace }),
  // On this window only: `listen` would also hear what is sent to the other notes.
  onNotesFull: (callback) => getCurrentWebviewWindow().listen('note://full', () => callback()),
  spacesSetShown: (id) => invoke('spaces_set_shown', { id }),
  noteWindowSetOnTop: (id, onTop) => invoke('note_window_set_on_top', { id, onTop }),

  docsList: (spaceId) => invoke('docs_list', { spaceId: spaceId ?? null }),
  docsOpen: (id) => invoke('editor_open', { id }),
  docsCreate: (doc) => invoke('docs_create', { new: doc }),
  docsRead: (id) => invoke('docs_read', { id }),
  docsSave: (id, content, expectedHash) => invoke('docs_save', { id, content, expectedHash }),
  docsRename: (id, title) => invoke('docs_rename', { id, title }),
  docsDelete: (id) => invoke('docs_delete', { id }),
  docsRestore: (id) => invoke('docs_restore', { id }),

  checkinTemplatesList: () => invoke('checkin_templates_list'),
  checkinTemplatesCreate: (template) => invoke('checkin_templates_create', { new: template }),
  checkinTemplatesUpdate: (id, patch) => invoke('checkin_templates_update', { id, patch }),
  checkinTemplatesDelete: (id) => invoke('checkin_templates_delete', { id }),
  checkinsOverview: () => invoke('checkins_overview'),
  checkinsStart: (templateId) => invoke('checkins_start', { templateId }),
  checkinsUpdateDraft: (id, draft) => invoke('checkins_update_draft', { id, draft }),
  checkinsRender: (id, language, format) =>
    invoke('checkins_render', { id, language, format: format ?? null }),
  checkinsSave: (id, language) => invoke('checkins_save', { id, language }),
  checkinsDiscard: (id) => invoke('checkins_discard', { id }),
  remindersList: (target) => invoke('reminders_list', { target: target ?? null }),
  remindersParse: (text) => invoke('reminders_parse', { text }),
  remindersQuickAdd: (text) => invoke('reminders_quick_add', { text }),
  remindersCreate: (reminder) => invoke('reminders_create', { new: reminder }),
  remindersUpdate: (id, patch) => invoke('reminders_update', { id, patch }),
  remindersSnooze: (id, preset) => invoke('reminders_snooze', { id, preset }),
  remindersDone: (id) => invoke('reminders_done', { id }),
  remindersDelete: (id) => invoke('reminders_delete', { id }),
  remindersRestore: (id) => invoke('reminders_restore', { id }),

  search: (query, spaceId) => invoke('search', { query, spaceId: spaceId ?? null }),

  onChanged: (callback) =>
    listen<ItemsChanged>('items:changed', (event) => callback(event.payload)),
};

/** What the UI shows for a failure: a known Rust error, or something unexpected. */
export type UiError = AppError | { code: 'unknown' };

const KNOWN_CODES = ['not_found', 'invalid', 'conflict', 'storage', 'offline', 'service', 'secret'];

/** `invoke` rejects with the serialized `AppError`; anything else is treated as unknown. */
export function toUiError(error: unknown): UiError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    KNOWN_CODES.includes(error.code)
  ) {
    return error as AppError;
  }
  return { code: 'unknown' };
}

/** The i18n key of the message for an error. */
export function errorMessageKey(error: UiError): string {
  switch (error.code) {
    case 'not_found':
      return `errors.not_found.${error.entity}`;
    case 'invalid':
      return `errors.invalid.${error.field}.${error.reason}`;
    case 'conflict':
      return `errors.conflict.${error.entity}`;
    case 'storage':
      return 'errors.storage';
    case 'offline':
      return 'errors.offline';
    case 'service':
      return 'errors.service';
    case 'secret':
      return `errors.secret.${error.why}`;
    default:
      return 'errors.unknown';
  }
}
