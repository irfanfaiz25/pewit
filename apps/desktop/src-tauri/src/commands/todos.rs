use tauri::{AppHandle, Manager};

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewTodo, ParsedTodo, Todo, TodoCounts, TodoPatch, TodoQuery};
use crate::domain::postpone::Postpone;
use crate::scheduler::Scheduler;

/// A todo's time may have made, moved or removed its reminder: tell the lists and the scheduler.
fn reminders_may_have_changed(app: &AppHandle) {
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

#[tauri::command]
pub async fn todos_update(app: AppHandle, id: String, patch: TodoPatch) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_update(&id, patch)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    reminders_may_have_changed(&app);
    Ok(todo)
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

/// Marks a todo "up next" or "blocked" (or clears the mark) for the check-in.
#[tauri::command]
pub async fn todos_set_flags(
    app: AppHandle,
    id: String,
    up_next: Option<bool>,
    blocked: Option<bool>,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_set_flags(&id, up_next, blocked)).await?;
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
