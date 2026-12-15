//! The editor window of a doc: a normal window, at most one per doc.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::commands::run;
use crate::domain::error::AppError;

/// The window label of a doc. Doc ids are UUIDs, which are valid in a label.
fn label_for(id: &str) -> String {
    format!("editor-{id}")
}

const WIDTH: f64 = 760.0;
const HEIGHT: f64 = 820.0;
const MIN_WIDTH: f64 = 420.0;
const MIN_HEIGHT: f64 = 320.0;

/// Opens the editor of a doc, or brings its window to the front when it is already open.
#[tauri::command]
pub async fn editor_open(app: AppHandle, id: String) -> Result<(), AppError> {
    // Also proves the id belongs to a live doc, so nothing else can become a window label.
    let doc = {
        let id = id.clone();
        run(&app, move |s| s.docs_get(&id)).await?
    };
    let label = label_for(&doc.id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        window.set_focus().map_err(AppError::storage)?;
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(
        &app,
        &label,
        WebviewUrl::App(format!("index.html?w=editor&doc={}", doc.id).into()),
    )
    .title(&doc.title)
    .inner_size(WIDTH, HEIGHT)
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    // Pewit takes no file drops; the handler would swallow the page's own drag events (dragging
    // selected text inside the editor).
    .disable_drag_drop_handler()
    .build()
    .map_err(AppError::storage)?;
    window.set_focus().map_err(AppError::storage)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_label_of_an_editor_window_is_valid() {
        let label = label_for("0193e7b0-5f3a-7c11-9d2e-1a2b3c4d5e6f");
        assert!(label.starts_with("editor-"));
        assert!(
            label
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/' | ':'))
        );
    }
}
