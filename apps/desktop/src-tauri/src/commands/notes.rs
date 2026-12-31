use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewNote, Note, NoteColor, NotePatch, PromotedNote};

#[tauri::command]
pub async fn notes_list(app: AppHandle, space_id: Option<String>) -> Result<Vec<Note>, AppError> {
    run(&app, move |s| s.notes_list(space_id.as_deref())).await
}

/// One note: a popped note's window reads its note with this.
#[tauri::command]
pub async fn notes_get(app: AppHandle, id: String) -> Result<Note, AppError> {
    run(&app, move |s| s.notes_get(&id)).await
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
pub async fn notes_set_color(
    app: AppHandle,
    id: String,
    color: NoteColor,
) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_set_color(&id, color)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

/// Makes a note private or stops that (D-199); `end_link` also removes its shared link, first.
#[tauri::command]
pub async fn notes_set_private(
    app: AppHandle,
    id: String,
    private: bool,
    end_link: bool,
) -> Result<Note, AppError> {
    let result = run(&app, move |s| s.notes_set_private(&id, private, end_link)).await;
    if end_link {
        // Links may be gone even when the note could not be made private.
        changed(&app, Entity::Share, Vec::new());
    }
    let note = result?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

#[tauri::command]
pub async fn notes_delete(app: AppHandle, id: String) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_delete(&id)).await?;
    crate::native::note_window::close(&app, &note.id);
    changed(&app, Entity::Note, vec![note.id.clone()]);
    // Its shared links are taken back from the share service in the background.
    super::flush_in_background(&app);
    Ok(note)
}

#[tauri::command]
pub async fn notes_restore(app: AppHandle, id: String) -> Result<Note, AppError> {
    let note = run(&app, move |s| s.notes_restore(&id)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

/// Turns a note into a doc in the same Space and deletes the note (undoable).
#[tauri::command]
pub async fn notes_promote(app: AppHandle, id: String) -> Result<PromotedNote, AppError> {
    let promoted = run(&app, move |s| s.notes_promote(&id)).await?;
    crate::native::note_window::close(&app, &promoted.note.id);
    // The first doc makes the docs folder: from now on, watch it.
    crate::native::docs_watch::ensure(&app);
    changed(&app, Entity::Note, vec![promoted.note.id.clone()]);
    changed(&app, Entity::Doc, vec![promoted.doc.id.clone()]);
    Ok(promoted)
}

/// Undoes `notes_promote`: the doc goes to the trash and the note comes back.
#[tauri::command]
pub async fn notes_unpromote(
    app: AppHandle,
    note_id: String,
    doc_id: String,
) -> Result<Note, AppError> {
    let doc = doc_id.clone();
    let note = run(&app, move |s| s.notes_unpromote(&note_id, &doc_id)).await?;
    changed(&app, Entity::Note, vec![note.id.clone()]);
    changed(&app, Entity::Doc, vec![doc]);
    Ok(note)
}
