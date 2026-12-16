//! Repeat series (10H, D-072): the rule of a todo, the list's badges, skipping, and edits to
//! "this and the next ones".

use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{SeriesBadge, SeriesRule, SkippedTodo, Todo, TodoPatch, TodoSeries};

#[tauri::command]
pub async fn series_get(app: AppHandle, id: String) -> Result<TodoSeries, AppError> {
    run(&app, move |s| s.series_get(&id)).await
}

#[tauri::command]
pub async fn series_badges(
    app: AppHandle,
    space_id: Option<String>,
) -> Result<Vec<SeriesBadge>, AppError> {
    run(&app, move |s| s.series_badges(space_id.as_deref())).await
}

/// Makes a todo repeat, changes its rule, or stops it repeating (`rule` absent).
#[tauri::command]
pub async fn todos_set_repeat(
    app: AppHandle,
    id: String,
    rule: Option<SeriesRule>,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_set_repeat(&id, rule)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}

/// "Skip this one": the next occurrence takes its place.
#[tauri::command]
pub async fn todos_skip(app: AppHandle, id: String) -> Result<SkippedTodo, AppError> {
    let skipped = run(&app, move |s| s.todos_skip(&id)).await?;
    let mut ids = vec![skipped.skipped.id.clone()];
    ids.extend(skipped.next.as_ref().map(|next| next.id.clone()));
    changed(&app, Entity::Todo, ids);
    Ok(skipped)
}

#[tauri::command]
pub async fn todos_unskip(
    app: AppHandle,
    skipped_id: String,
    next_id: Option<String>,
) -> Result<Todo, AppError> {
    let mut ids = vec![skipped_id.clone()];
    ids.extend(next_id.clone());
    let todo = run(&app, move |s| {
        s.todos_unskip(&skipped_id, next_id.as_deref())
    })
    .await?;
    changed(&app, Entity::Todo, ids);
    Ok(todo)
}

/// The edit of an occurrence, for this one and the next ones of its series.
#[tauri::command]
pub async fn todos_update_series(
    app: AppHandle,
    id: String,
    patch: TodoPatch,
) -> Result<Todo, AppError> {
    let todo = run(&app, move |s| s.todos_update_series(&id, patch)).await?;
    changed(&app, Entity::Todo, vec![todo.id.clone()]);
    Ok(todo)
}
