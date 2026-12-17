use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{Doc, DocContent, NewDoc};

#[tauri::command]
pub async fn docs_list(app: AppHandle, space_id: Option<String>) -> Result<Vec<Doc>, AppError> {
    run(&app, move |s| s.docs_list(space_id.as_deref())).await
}

#[tauri::command]
pub async fn docs_create(app: AppHandle, new: NewDoc) -> Result<Doc, AppError> {
    let doc = run(&app, move |s| s.docs_create(new)).await?;
    // The first doc makes the docs folder: from now on, watch it.
    crate::native::docs_watch::ensure(&app);
    changed(&app, Entity::Doc, vec![doc.id.clone()]);
    Ok(doc)
}

#[tauri::command]
pub async fn docs_read(app: AppHandle, id: String) -> Result<DocContent, AppError> {
    run(&app, move |s| s.docs_read(&id)).await
}

/// `expected_hash` is the hash the editor got when it opened the doc (or saved it last).
#[tauri::command]
pub async fn docs_save(
    app: AppHandle,
    id: String,
    content: String,
    expected_hash: String,
) -> Result<Doc, AppError> {
    let doc = run(&app, move |s| s.docs_save(&id, &content, &expected_hash)).await?;
    changed(&app, Entity::Doc, vec![doc.id.clone()]);
    Ok(doc)
}

#[tauri::command]
pub async fn docs_rename(app: AppHandle, id: String, title: String) -> Result<Doc, AppError> {
    let doc = run(&app, move |s| s.docs_rename(&id, &title)).await?;
    changed(&app, Entity::Doc, vec![doc.id.clone()]);
    Ok(doc)
}

#[tauri::command]
pub async fn docs_delete(app: AppHandle, id: String) -> Result<Doc, AppError> {
    let doc = run(&app, move |s| s.docs_delete(&id)).await?;
    changed(&app, Entity::Doc, vec![doc.id.clone()]);
    // Its shared links are taken back from the share service in the background.
    super::flush_in_background(&app);
    Ok(doc)
}

#[tauri::command]
pub async fn docs_restore(app: AppHandle, id: String) -> Result<Doc, AppError> {
    let doc = run(&app, move |s| s.docs_restore(&id)).await?;
    changed(&app, Entity::Doc, vec![doc.id.clone()]);
    Ok(doc)
}
