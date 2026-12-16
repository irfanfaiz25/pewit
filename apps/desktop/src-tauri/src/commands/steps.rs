//! Commands for the steps inside a todo (D-068). Each change tells the lists that the todo
//! changed, so its "2/3" is read again.

use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{StepCount, Todo, TodoStep};

fn todo_changed(app: &AppHandle, todo_ids: Vec<String>) {
    changed(app, Entity::Todo, todo_ids);
}

#[tauri::command]
pub async fn steps_list(app: AppHandle, todo_id: String) -> Result<Vec<TodoStep>, AppError> {
    run(&app, move |s| s.steps_list(&todo_id)).await
}

#[tauri::command]
pub async fn steps_counts(
    app: AppHandle,
    space_id: Option<String>,
) -> Result<Vec<StepCount>, AppError> {
    run(&app, move |s| s.steps_counts(space_id.as_deref())).await
}

#[tauri::command]
pub async fn steps_add(
    app: AppHandle,
    todo_id: String,
    title: String,
) -> Result<TodoStep, AppError> {
    let step = run(&app, move |s| s.steps_add(&todo_id, &title)).await?;
    todo_changed(&app, vec![step.todo_id.clone()]);
    Ok(step)
}

#[tauri::command]
pub async fn steps_rename(app: AppHandle, id: String, title: String) -> Result<TodoStep, AppError> {
    let step = run(&app, move |s| s.steps_rename(&id, &title)).await?;
    todo_changed(&app, vec![step.todo_id.clone()]);
    Ok(step)
}

#[tauri::command]
pub async fn steps_set_done(app: AppHandle, id: String, done: bool) -> Result<TodoStep, AppError> {
    let step = run(&app, move |s| s.steps_set_done(&id, done)).await?;
    todo_changed(&app, vec![step.todo_id.clone()]);
    Ok(step)
}

#[tauri::command]
pub async fn steps_reorder(
    app: AppHandle,
    todo_id: String,
    order: Vec<String>,
) -> Result<Vec<TodoStep>, AppError> {
    let id = todo_id.clone();
    let steps = run(&app, move |s| s.steps_reorder(&id, &order)).await?;
    todo_changed(&app, vec![todo_id]);
    Ok(steps)
}

#[tauri::command]
pub async fn steps_delete(app: AppHandle, id: String) -> Result<TodoStep, AppError> {
    let step = run(&app, move |s| s.steps_delete(&id)).await?;
    todo_changed(&app, vec![step.todo_id.clone()]);
    Ok(step)
}

#[tauri::command]
pub async fn steps_restore(
    app: AppHandle,
    steps: Vec<TodoStep>,
) -> Result<Vec<TodoStep>, AppError> {
    let restored = run(&app, move |s| s.steps_restore(steps)).await?;
    let mut todos: Vec<String> = restored.iter().map(|step| step.todo_id.clone()).collect();
    todos.dedup();
    todo_changed(&app, todos);
    Ok(restored)
}

/// Turns steps into todos of their own, right after their todo.
#[tauri::command]
pub async fn steps_to_tasks(app: AppHandle, ids: Vec<String>) -> Result<Vec<Todo>, AppError> {
    let made = run(&app, move |s| s.steps_to_tasks(&ids)).await?;
    // The new todos, and their parents whose counts changed (reloads read both).
    todo_changed(&app, made.iter().map(|todo| todo.id.clone()).collect());
    Ok(made)
}
