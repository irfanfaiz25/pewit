import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { AppError } from './generated/AppError';
import type { ItemsChanged } from './generated/ItemsChanged';
import type { NewNote } from './generated/NewNote';
import type { NewSpace } from './generated/NewSpace';
import type { NewTodo } from './generated/NewTodo';
import type { Note } from './generated/Note';
import type { NotePatch } from './generated/NotePatch';
import type { ParsedTodo } from './generated/ParsedTodo';
import type { SearchHit } from './generated/SearchHit';
import type { Space } from './generated/Space';
import type { SpacePatch } from './generated/SpacePatch';
import type { Todo } from './generated/Todo';
import type { TodoCounts } from './generated/TodoCounts';
import type { TodoPatch } from './generated/TodoPatch';
import type { SpaceColor } from './generated/SpaceColor';
import type { TodoView } from './generated/TodoView';

export type {
  AppError,
  ItemsChanged,
  NewNote,
  NewSpace,
  NewTodo,
  Note,
  NotePatch,
  ParsedTodo,
  SearchHit,
  Space,
  SpaceColor,
  SpacePatch,
  Todo,
  TodoCounts,
  TodoPatch,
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
  todosQuickAdd(spaceId: string, text: string): Promise<Todo>;
  todosUpdate(id: string, patch: Partial<TodoPatch>): Promise<Todo>;
  todosSetDone(id: string, done: boolean): Promise<Todo>;
  todosDelete(id: string): Promise<Todo>;
  todosRestore(id: string): Promise<Todo>;
  todosMove(id: string, after?: string): Promise<Todo>;

  notesList(spaceId?: string): Promise<Note[]>;
  notesCreate(note: NewNote): Promise<Note>;
  notesUpdate(id: string, patch: NotePatch): Promise<Note>;
  notesSetPinned(id: string, pinned: boolean): Promise<Note>;
  notesDelete(id: string): Promise<Note>;
  notesRestore(id: string): Promise<Note>;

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
  todosQuickAdd: (spaceId, text) => invoke('todos_quick_add', { spaceId, text }),
  todosUpdate: (id, patch) => invoke('todos_update', { id, patch: { clearDue: false, ...patch } }),
  todosSetDone: (id, done) => invoke('todos_set_done', { id, done }),
  todosDelete: (id) => invoke('todos_delete', { id }),
  todosRestore: (id) => invoke('todos_restore', { id }),
  todosMove: (id, after) => invoke('todos_move', { id, after: after ?? null }),

  notesList: (spaceId) => invoke('notes_list', { spaceId: spaceId ?? null }),
  notesCreate: (note) => invoke('notes_create', { new: note }),
  notesUpdate: (id, patch) => invoke('notes_update', { id, patch }),
  notesSetPinned: (id, pinned) => invoke('notes_set_pinned', { id, pinned }),
  notesDelete: (id) => invoke('notes_delete', { id }),
  notesRestore: (id) => invoke('notes_restore', { id }),

  search: (query, spaceId) => invoke('search', { query, spaceId: spaceId ?? null }),

  onChanged: (callback) =>
    listen<ItemsChanged>('items:changed', (event) => callback(event.payload)),
};

/** What the UI shows for a failure: a known Rust error, or something unexpected. */
export type UiError = AppError | { code: 'unknown' };

const KNOWN_CODES = ['not_found', 'invalid', 'storage'];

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
    case 'storage':
      return 'errors.storage';
    default:
      return 'errors.unknown';
  }
}
