//! The windows of a doc: its editor, and its reading view (the page that is printed or saved as a
//! PDF). Normal windows, at most one of each kind per doc. Also the plain paste of the editor.

#![allow(unsafe_code)] // sending an Objective-C action.

use objc2::{MainThreadMarker, sel};
use objc2_app_kit::NSApplication;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::commands::run;
use crate::domain::error::AppError;

/// The two windows a doc can have.
#[derive(Clone, Copy)]
enum Kind {
    Editor,
    Reader,
}

impl Kind {
    /// The window label prefix. Doc ids are UUIDs, which are valid in a label.
    fn prefix(self) -> &'static str {
        match self {
            Self::Editor => "editor",
            Self::Reader => "reader",
        }
    }

    fn size(self) -> (f64, f64) {
        match self {
            Self::Editor => (760.0, 820.0),
            Self::Reader => (820.0, 900.0),
        }
    }
}

const MIN_WIDTH: f64 = 420.0;
const MIN_HEIGHT: f64 = 320.0;

fn label_for(kind: Kind, id: &str) -> String {
    format!("{}-{id}", kind.prefix())
}

/// Opens the window of a doc, or brings it to the front when it is already open.
async fn open(app: AppHandle, id: String, kind: Kind) -> Result<(), AppError> {
    // Also proves the id belongs to a live doc, so nothing else can become a window label.
    let doc = {
        let id = id.clone();
        run(&app, move |s| s.docs_get(&id)).await?
    };
    let label = label_for(kind, &doc.id);
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        window.set_focus().map_err(AppError::storage)?;
        return Ok(());
    }
    let (width, height) = kind.size();
    let window = WebviewWindowBuilder::new(
        &app,
        &label,
        WebviewUrl::App(format!("index.html?w={}&doc={}", kind.prefix(), doc.id).into()),
    )
    .title(&doc.title)
    .inner_size(width, height)
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    // Pewit takes no file drops; the handler would swallow the page's own drag events (dragging
    // selected text inside the editor).
    .disable_drag_drop_handler()
    .build()
    .map_err(AppError::storage)?;
    window.set_focus().map_err(AppError::storage)?;
    Ok(())
}

/// Opens the editor of a doc.
#[tauri::command]
pub async fn editor_open(app: AppHandle, id: String) -> Result<(), AppError> {
    open(app, id, Kind::Editor).await
}

/// Opens the reading view of a doc: the rendered page, from which it can be printed or saved as PDF.
#[tauri::command]
pub async fn reader_open(app: AppHandle, id: String) -> Result<(), AppError> {
    open(app, id, Kind::Reader).await
}

/// Pastes the clipboard as plain text into what has the focus, as "Paste and Match Style" does in other apps. The text
/// goes from macOS to the web view as an ordinary paste: it never passes through here.
#[tauri::command]
pub fn paste_plain(app: AppHandle) -> bool {
    app.run_on_main_thread(|| {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        // SAFETY: a standard action of the responder chain, on the main thread, without a target or a sender.
        unsafe {
            NSApplication::sharedApplication(mtm).sendAction_to_from(
                sel!(pasteAsPlainText:),
                None,
                None,
            );
        }
    })
    .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_labels_of_the_windows_are_valid_and_differ() {
        let id = "0193e7b0-5f3a-7c11-9d2e-1a2b3c4d5e6f";
        let (editor, reader) = (label_for(Kind::Editor, id), label_for(Kind::Reader, id));
        assert!(editor.starts_with("editor-") && reader.starts_with("reader-"));
        assert_ne!(editor, reader);
        for label in [editor, reader] {
            assert!(
                label
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/' | ':'))
            );
        }
    }
}
