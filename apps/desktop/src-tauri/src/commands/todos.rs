use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewTodo, ParsedTodo, Todo, TodoCounts, TodoPatch, TodoQuery};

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
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_quick_add(&space_id, &text)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

#[tauri::command]
pub async fn todos_update(app: AppHandle, id: String, patch: TodoPatch) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_update(&id, patch)).await?;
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
