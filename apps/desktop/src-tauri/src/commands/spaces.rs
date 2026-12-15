use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewSpace, Space, SpacePatch};

#[tauri::command]
pub async fn spaces_list(app: AppHandle, include_archived: bool) -> Result<Vec<Space>, AppError> {
    run(&app, move |s| s.spaces_list(include_archived)).await
}

#[tauri::command]
pub async fn spaces_create(app: AppHandle, new: NewSpace) -> Result<Space, AppError> {
    let space = run(&app, move |s| s.spaces_create(new)).await?;
    changed(&app, Entity::Space, vec![space.id.clone()]);
    Ok(space)
}

#[tauri::command]
pub async fn spaces_update(
    app: AppHandle,
    id: String,
    patch: SpacePatch,
) -> Result<Space, AppError> {
    let space = run(&app, move |s| s.spaces_update(&id, patch)).await?;
    changed(&app, Entity::Space, vec![space.id.clone()]);
    Ok(space)
}

#[tauri::command]
pub async fn spaces_move(
    app: AppHandle,
    id: String,
    after: Option<String>,
) -> Result<Space, AppError> {
    let space = run(&app, move |s| s.spaces_move(&id, after.as_deref())).await?;
    changed(&app, Entity::Space, vec![space.id.clone()]);
    Ok(space)
}

#[tauri::command]
pub async fn spaces_set_archived(
    app: AppHandle,
    id: String,
    archived: bool,
) -> Result<Space, AppError> {
    let space = run(&app, move |s| s.spaces_set_archived(&id, archived)).await?;
    changed(&app, Entity::Space, vec![space.id.clone()]);
    Ok(space)
}
