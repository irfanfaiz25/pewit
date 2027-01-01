use tauri::{AppHandle, Manager};

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use std::collections::BTreeMap;

use crate::domain::model::{
    NewTaskLine, NewTodo, ParsedTodo, PastePreview, Todo, TodoBulk, TodoCounts, TodoFlags,
    TodoPatch, TodoQuery, TodoSnapshot, TodoSort, TrashItem, TrashKind,
};
use crate::domain::postpone::Postpone;
use crate::scheduler::Scheduler;

/// A todo's time may have made, moved or removed its reminder: tell the lists and the scheduler.
pub(super) fn reminders_may_have_changed(app: &AppHandle) {
    changed(app, Entity::Reminder, Vec::new());
    app.state::<Scheduler>().poke();
}

/// Whether a todo's time makes a reminder by default.
#[tauri::command]
pub async fn todo_time_reminder_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.todo_time_reminder_get()).await
}

#[tauri::command]
pub async fn todo_time_reminder_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.todo_time_reminder_set(enabled)).await
}

#[tauri::command]
pub async fn todos_list(app: AppHandle, query: TodoQuery) -> Result<Vec<Todo>, AppError> {
    run(&app, move |s| s.todos_list(&query)).await
}

#[tauri::command]
pub async fn todos_counts(
    app: AppHandle,
    space_id: Option<String>,
) -> Result<TodoCounts, AppError> {
    run(&app, move |s| s.todos_counts(space_id.as_deref())).await
}

#[tauri::command]
pub async fn todos_parse(app: AppHandle, text: String) -> Result<ParsedTodo, AppError> {
    run(&app, move |s| s.todos_parse(&text)).await
}

#[tauri::command]
pub async fn todos_create(app: AppHandle, new: NewTodo) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_create(new)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_quick_add(
    app: AppHandle,
    space_id: String,
    text: String,
    remind: Option<bool>,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_quick_add(&space_id, &text, remind)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    reminders_may_have_changed(&app);
    Ok(todo)
}

/// What a pasted text would become: its list lines, or none when it is one line (smart paste).
#[tauri::command]
pub async fn todos_parse_paste(app: AppHandle, text: String) -> Result<PastePreview, AppError> {
    run(&app, move |s| s.todos_parse_paste(&text)).await
}

/// Makes the tasks of a paste (with their steps) in one transaction.
#[tauri::command]
pub async fn todos_create_many(
    app: AppHandle,
    space_id: String,
    tasks: Vec<NewTaskLine>,
    remind: Option<bool>,
) -> Result<Vec<Todo>, AppError> {
    let made = run(&app, move |s| s.todos_create_many(&space_id, tasks, remind)).await?;
    changed(
        &app,
        Entity::Todo,
        made.iter().map(|todo| todo.id.clone()).collect(),
    );
    reminders_may_have_changed(&app);
    Ok(made)
}

#[tauri::command]
pub async fn todos_update(app: AppHandle, id: String, patch: TodoPatch) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_update(&id, patch)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    reminders_may_have_changed(&app);
    Ok(todo)
}

/// A todo with its repeat, steps and reminder, for the view it is open in.
#[tauri::command]
pub async fn todos_snapshot(app: AppHandle, id: String) -> Result<TodoSnapshot, AppError> {
    run(&app, move |s| s.todos_snapshot(&id)).await
}

/// Undoes what was changed since a snapshot, all of it or nothing.
#[tauri::command]
pub async fn todos_restore_edit(
    app: AppHandle,
    snapshot: TodoSnapshot,
) -> Result<TodoSnapshot, AppError> {
    let restored = run(&app, move |s| s.todos_restore_edit(snapshot)).await?;
    changed(&app, Entity::Todo, vec![restored.todo.id.clone()]);
    reminders_may_have_changed(&app);
    Ok(restored)
}

/// Pushes one todo to tomorrow or to next Monday.
#[tauri::command]
pub async fn todos_postpone(
    app: AppHandle,
    id: String,
    preset: Postpone,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_postpone(&id, preset)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    reminders_may_have_changed(&app);
    Ok(todo)
}

/// Moves every overdue open todo (of one Space, or all) to today; returns the ones that moved.
#[tauri::command]
pub async fn todos_carry_over(
    app: AppHandle,
    space_id: Option<String>,
) -> Result<Vec<Todo>, AppError> {
    let moved = run(&app, move |s| s.todos_carry_over(space_id.as_deref())).await?;
    if !moved.is_empty() {
        changed(
            &app,
            Entity::Todo,
            moved.iter().map(|todo| todo.id.clone()).collect(),
        );
        reminders_may_have_changed(&app);
    }
    Ok(moved)
}

/// Marks a todo "up next" or "blocked" for the check-in, or stars it (or clears the mark).
#[tauri::command]
pub async fn todos_set_flags(
    app: AppHandle,
    id: String,
    up_next: Option<bool>,
    blocked: Option<bool>,
    starred: Option<bool>,
) -> Result<Todo, AppError> {
    let flags = TodoFlags {
        up_next,
        blocked,
        starred,
    };
    let todo = run(&app, move |s| s.todos_set_flags(&id, flags)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_set_done(app: AppHandle, id: String, done: bool) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_set_done(&id, done)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_delete(app: AppHandle, id: String) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_delete(&id)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_restore(app: AppHandle, id: String) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_restore(&id)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_move(
    app: AppHandle,
    id: String,
    after: Option<String>,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_move(&id, after.as_deref())).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

/// A copy of a todo right under it; returns the copy.
#[tauri::command]
pub async fn todos_duplicate(app: AppHandle, id: String) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_duplicate(&id)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

/// One change to many todos (the selection bar, or its undo); returns them as they were before.
#[tauri::command]
pub async fn todos_bulk(app: AppHandle, action: TodoBulk) -> Result<Vec<Todo>, AppError> {
    let before = run(&app, move |s| s.todos_bulk(action)).await?;
    if !before.is_empty() {
        changed(
            &app,
            Entity::Todo,
            before.iter().map(|todo| todo.id.clone()).collect(),
        );
        // Deleting or restoring a todo hides or shows its reminder.
        reminders_may_have_changed(&app);
    }
    Ok(before)
}

/// The sort remembered for each Space and view.
#[tauri::command]
pub async fn todos_sorts_get(app: AppHandle) -> Result<BTreeMap<String, TodoSort>, AppError> {
    run(&app, |s| s.todos_sorts_get()).await
}

#[tauri::command]
pub async fn todos_sort_set(app: AppHandle, key: String, sort: TodoSort) -> Result<(), AppError> {
    run(&app, move |s| s.todos_sort_set(&key, sort)).await
}

/// The list views whose completed todos are hidden.
#[tauri::command]
pub async fn todos_done_hidden_get(app: AppHandle) -> Result<Vec<String>, AppError> {
    run(&app, |s| s.todos_done_hidden_get()).await
}

#[tauri::command]
pub async fn todos_done_hidden_set(
    app: AppHandle,
    view: String,
    hidden: bool,
) -> Result<(), AppError> {
    run(&app, move |s| s.todos_done_hidden_set(&view, hidden)).await
}

/// Recently deleted todos, notes and docs (Settings → Data).
#[tauri::command]
pub async fn trash_list(app: AppHandle) -> Result<Vec<TrashItem>, AppError> {
    run(&app, |s| s.trash_list()).await
}

fn trash_changed(app: &AppHandle, kind: TrashKind, id: String) {
    let entity = match kind {
        TrashKind::Todo => Entity::Todo,
        TrashKind::Note => Entity::Note,
        TrashKind::Doc => Entity::Doc,
        TrashKind::Finding => Entity::Finding,
    };
    changed(app, entity, vec![id]);
    reminders_may_have_changed(app);
}

#[tauri::command]
pub async fn trash_restore(app: AppHandle, kind: TrashKind, id: String) -> Result<(), AppError> {
    let restored = id.clone();
    run(&app, move |s| s.trash_restore(kind, &restored)).await?;
    trash_changed(&app, kind, id);
    Ok(())
}

/// Removes one deleted item for good, before its 30 days are up.
#[tauri::command]
pub async fn trash_delete_now(app: AppHandle, kind: TrashKind, id: String) -> Result<(), AppError> {
    let removed = id.clone();
    run(&app, move |s| s.trash_delete_now(kind, &removed)).await?;
    trash_changed(&app, kind, id);
    Ok(())
}
