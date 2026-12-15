//! Getting a doc out of Pewit: a copy as a `.md` file (through the system save dialog), rich text
//! on the clipboard, and printing the reading view (which is how a PDF is made).
//!
//! Nothing here changes the doc or its file, and nothing leaves the Mac except by the user's own
//! choice of where to save or paste.

#![allow(unsafe_code)] // the pasteboard and the save panel are Objective-C APIs.

use std::path::{Path, PathBuf};
use std::sync::mpsc;

use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSModalResponseOK, NSPasteboard, NSPasteboardTypeHTML, NSPasteboardTypeString, NSSavePanel,
};
use objc2_foundation::NSString;
use serde::Serialize;
use tauri::{AppHandle, WebviewWindow};

use crate::domain::docpath::is_plain_component;
use crate::domain::validation;
use crate::store::docfiles::replace_file;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportError {
    /// The text is bigger than a doc may be.
    TooLarge,
    /// The file could not be written where the user chose.
    WriteFailed,
    /// The dialog or the print panel could not be shown.
    Failed,
}

const FALLBACK_NAME: &str = "document.md";

/// The name the save dialog starts with: the one given if it is a plain file name, ending in `.md`.
pub fn suggested_name(name: &str) -> String {
    let name = name.trim();
    if !is_plain_component(name) || name.starts_with('.') {
        return FALLBACK_NAME.to_owned();
    }
    if name.to_lowercase().ends_with(".md") {
        name.to_owned()
    } else {
        format!("{name}.md")
    }
}

/// A chosen path without any extension gets `.md`; one the user typed with an extension is kept.
pub fn with_extension(path: PathBuf) -> PathBuf {
    if path.extension().is_some() {
        path
    } else {
        path.with_extension("md")
    }
}

/// Shows the save dialog and returns the chosen path, or None when it was cancelled. Main thread.
fn ask_where(name: &str) -> Option<PathBuf> {
    let mtm = MainThreadMarker::new()?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setNameFieldStringValue(&NSString::from_str(name));
    panel.setCanCreateDirectories(true);
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    let url = panel.URL()?;
    let path = url.path()?;
    Some(with_extension(PathBuf::from(path.to_string())))
}

/// Saves a copy of the text as a `.md` file where the user chooses. Resolves to the path, or to
/// None when the dialog was cancelled.
#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    suggested: String,
    content: String,
) -> Result<Option<String>, ExportError> {
    validation::doc_content(&content).map_err(|_| ExportError::TooLarge)?;
    let name = suggested_name(&suggested);
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(ask_where(&name));
    })
    .map_err(|_| ExportError::Failed)?;
    let chosen = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|_| ExportError::Failed)?
        .map_err(|_| ExportError::Failed)?;
    let Some(path) = chosen else {
        return Ok(None);
    };
    let target = path.clone();
    tauri::async_runtime::spawn_blocking(move || replace_file(&target, content.as_bytes()))
        .await
        .map_err(|_| ExportError::WriteFailed)?
        .map_err(|error| {
            eprintln!("could not write the export: {error}");
            ExportError::WriteFailed
        })?;
    Ok(Some(path_text(&path)))
}

fn path_text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// Puts formatted text on the clipboard: the HTML for apps that paste formatting (Mail, Pages,
/// Docs) and the plain text for the rest. The HTML was made by the sanitizer in the page.
#[tauri::command]
pub fn copy_rich_text(html: String, text: String) -> bool {
    if html.len() > validation::MAX_DOC_BYTES * 4 || text.len() > validation::MAX_DOC_BYTES {
        return false;
    }
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    // SAFETY: both are constant strings exported by AppKit.
    let (html_type, text_type) = unsafe { (NSPasteboardTypeHTML, NSPasteboardTypeString) };
    let html_ok = pasteboard.setString_forType(&NSString::from_str(&html), html_type);
    let text_ok = pasteboard.setString_forType(&NSString::from_str(&text), text_type);
    html_ok && text_ok
}

/// Opens the print panel of a reading-view window (it has "Save as PDF"). Only the windows of the
/// reading view may ask for it.
#[tauri::command]
pub fn reader_print(window: WebviewWindow) -> Result<(), ExportError> {
    if !window.label().starts_with("reader-") {
        return Err(ExportError::Failed);
    }
    window.print().map_err(|_| ExportError::Failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_dialog_starts_with_a_safe_markdown_name() {
        assert_eq!(suggested_name("plan.md"), "plan.md");
        assert_eq!(suggested_name("  Plan.MD "), "Plan.MD");
        assert_eq!(suggested_name("plan"), "plan.md");
        assert_eq!(suggested_name("a b.md"), "a b.md");
    }

    #[test]
    fn a_name_that_is_a_path_or_hidden_gets_the_fallback() {
        for name in ["", "  ", "../x.md", "a/b.md", "..", ".hidden.md", "\\x.md"] {
            assert_eq!(suggested_name(name), "document.md", "{name:?}");
        }
    }

    #[test]
    fn a_chosen_path_without_extension_gets_md() {
        assert_eq!(
            with_extension(PathBuf::from("/tmp/notes")),
            PathBuf::from("/tmp/notes.md")
        );
        assert_eq!(
            with_extension(PathBuf::from("/tmp/notes.md")),
            PathBuf::from("/tmp/notes.md")
        );
        assert_eq!(
            with_extension(PathBuf::from("/tmp/notes.txt")),
            PathBuf::from("/tmp/notes.txt")
        );
    }

    /// Overwrites the clipboard, so it only runs when asked for: `cargo test -- --ignored`.
    #[test]
    #[ignore = "replaces the contents of the clipboard"]
    fn rich_text_puts_html_and_plain_text_on_the_clipboard() {
        assert!(copy_rich_text(
            "<h1>Plan</h1><p><strong>bold</strong></p>".into(),
            "# Plan\n\n**bold**".into()
        ));
        let pasteboard = NSPasteboard::generalPasteboard();
        // SAFETY: constant strings exported by AppKit.
        let (html_type, text_type) = unsafe { (NSPasteboardTypeHTML, NSPasteboardTypeString) };
        let html = pasteboard.stringForType(html_type).map(|s| s.to_string());
        let text = pasteboard.stringForType(text_type).map(|s| s.to_string());
        assert_eq!(
            html.as_deref(),
            Some("<h1>Plan</h1><p><strong>bold</strong></p>")
        );
        assert_eq!(text.as_deref(), Some("# Plan\n\n**bold**"));
    }

    #[test]
    fn a_text_that_is_too_large_is_refused_without_touching_the_clipboard() {
        let huge = "x".repeat(validation::MAX_DOC_BYTES + 1);
        assert!(!copy_rich_text("<p>x</p>".into(), huge));
    }
}
