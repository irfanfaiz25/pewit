use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewNote, Note, NoteColor, NotePatch, PromotedNote};

/// Nobody sees the screen any more: it was locked, or its displays went dark.
pub const SCREEN_AWAY: &str = "screen://away";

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

/// Stores the value of a piece of secret text (D-200) and returns its id, for the reference in the text.
#[tauri::command]
pub async fn note_secret_add(
    app: AppHandle,
    note_id: String,
    value: String,
) -> Result<String, AppError> {
    run(&app, move |s| s.note_secret_add(&note_id, &value)).await
}

/// The value, to be shown for a moment. macOS may ask who is there first (D-210).
#[tauri::command]
pub async fn note_secret_show(
    app: AppHandle,
    note_id: String,
    id: String,
) -> Result<String, AppError> {
    run(&app, move |s| s.note_secret_value(&note_id, &id)).await
}

/// Puts the value on the clipboard for a minute. The page never gets it.
#[tauri::command]
pub async fn note_secret_copy(
    app: AppHandle,
    note_id: String,
    id: String,
) -> Result<bool, AppError> {
    let value = run(&app, move |s| s.note_secret_value(&note_id, &id)).await?;
    Ok(crate::native::secret_clipboard::copy(&app, &value))
}

/// The text without the value is stored: removes what is left of it elsewhere. Returns the note's live link, which still
/// shows the text as it was.
#[tauri::command]
pub async fn note_secret_settle(
    app: AppHandle,
    note_id: String,
    id: String,
    value: String,
) -> Result<Option<String>, AppError> {
    let note = note_id.clone();
    let link = run(&app, move |s| s.note_secret_settle(&note_id, &id, &value)).await?;
    changed(&app, Entity::Note, vec![note]);
    Ok(link)
}

/// Whether to say now that this note looks like it holds a password (once per note).
#[tauri::command]
pub async fn note_secret_ask(app: AppHandle, note_id: String) -> Result<bool, AppError> {
    run(&app, move |s| s.note_secret_ask(&note_id)).await
}

#[tauri::command]
pub async fn secret_notice_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.secret_notice()).await
}

#[tauri::command]
pub async fn secret_notice_set(app: AppHandle, enabled: bool) -> Result<bool, AppError> {
    run(&app, move |s| s.secret_notice_set(enabled)).await
}

/// Whether macOS asks for Touch ID or the password before a secret is shown or copied (D-210).
#[tauri::command]
pub async fn secret_ask_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.secret_ask()).await
}

#[tauri::command]
pub async fn secret_ask_set(app: AppHandle, enabled: bool) -> Result<bool, AppError> {
    run(&app, move |s| s.secret_ask_set(enabled)).await
}
