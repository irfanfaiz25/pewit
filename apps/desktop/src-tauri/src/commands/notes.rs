use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewNote, Note, NotePatch};

#[tauri::command]
pub async fn notes_list(app: AppHandle, space_id: Option<String>) -> Result<Vec<Note>, AppError> {
    run(&app, move |s| s.notes_list(space_id.as_deref())).await
}

#[tauri::command]
pub async fn notes_create(app: AppHandle, new: NewNote) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_create(new)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

#[tauri::command]
pub async fn notes_update(app: AppHandle, id: String, patch: NotePatch) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_update(&id, patch)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

#[tauri::command]
pub async fn notes_set_pinned(app: AppHandle, id: String, pinned: bool) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_set_pinned(&id, pinned)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

#[tauri::command]
pub async fn notes_delete(app: AppHandle, id: String) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_delete(&id)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

#[tauri::command]
pub async fn notes_restore(app: AppHandle, id: String) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_restore(&id)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}
