//! Getting a doc out of Pewit: a copy as a `.md` file (through the system save dialog), rich text
//! on the clipboard, and printing the reading view (which is how a PDF is made).
//!
//! Nothing here changes the doc or its file, and nothing leaves the Mac except by the user's own
//! choice of where to save or paste.

#![allow(unsafe_code)] // the pasteboard and the save panel are Objective-C APIs.

use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{MainThreadMarker, msg_send};
use objc2_app_kit::{
    NSModalResponseOK, NSPaperOrientation, NSPasteboard, NSPasteboardTypeHTML,
    NSPasteboardTypeString, NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob,
    NSPrintingPaginationMode, NSSavePanel, NSWindow,
};
use objc2_foundation::{NSCopying, NSLocale, NSPoint, NSRect, NSSize, NSString, NSURL};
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

/// The name the save dialog starts with: the one given if it is a plain file name, with the
/// extension of what is saved (`md` or `pdf`) in place of any other.
pub fn suggested_name(name: &str, extension: &str) -> String {
    let name = name.trim();
    if !is_plain_component(name) || name.starts_with('.') {
        return format!("document.{extension}");
    }
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    let stem = if stem.is_empty() { "document" } else { stem };
    format!("{stem}.{extension}")
}

/// A chosen path without any extension gets one; a path the user typed with an extension is kept.
pub fn with_extension(path: PathBuf, extension: &str) -> PathBuf {
    if path.extension().is_some() {
        path
    } else {
        path.with_extension(extension)
    }
}

/// Shows the save dialog and returns the chosen path, or None when it was cancelled. Main thread.
fn ask_where(name: &str, extension: &str) -> Option<PathBuf> {
    let mtm = MainThreadMarker::new()?;
    let panel = NSSavePanel::savePanel(mtm);
    panel.setNameFieldStringValue(&NSString::from_str(name));
    panel.setCanCreateDirectories(true);
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    let url = panel.URL()?;
    let path = url.path()?;
    Some(with_extension(PathBuf::from(path.to_string()), extension))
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
    let Some(path) = choose_path(&app, suggested_name(&suggested, "md"), "md").await? else {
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

/// Asks where to save (on the main thread, as AppKit needs) without blocking the async runtime.
async fn choose_path(
    app: &AppHandle,
    name: String,
    extension: &'static str,
) -> Result<Option<PathBuf>, ExportError> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(ask_where(&name, extension));
    })
    .map_err(|_| ExportError::Failed)?;
    tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|_| ExportError::Failed)?
        .map_err(|_| ExportError::Failed)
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

/// Margin of the print setup. Zero on purpose: the page's own margins come from `@page` in the
/// style sheet, and the two must not disagree or every page is cut a little short and lines are
/// sliced through at the seams.
const PAGE_MARGIN: f64 = 0.0;

/// The paper of a page in points: A4 where the metric system is used, US Letter elsewhere.
///
/// It is set on purpose: the paper the system offers by default is that of the default printer,
/// and with no printer (or a label printer) that can be a few centimetres wide, which would turn a
/// short doc into hundreds of tiny pages.
pub fn page_size(metric: bool) -> (f64, f64) {
    if metric {
        (595.276, 841.89)
    } else {
        (612.0, 792.0)
    }
}

/// Where a print operation of the reading view goes.
pub enum PrintTo {
    /// The macOS print panel (which also has "Save as PDF").
    Panel,
    /// Straight into a PDF file, without any panel.
    File(PathBuf),
}

/// Starts printing the page of a web view. Must run on the main thread, with the live pointers of
/// the window's web view and window.
///
/// The page is laid out at the width of the paper (less the margins), not at the width of the
/// window: without that the window's width is used and whatever is wider than the paper is cut off
/// and printed on extra pages.
///
/// # Safety
/// `webview` must point to a live `WKWebView` and `window` to a live `NSWindow`.
unsafe fn start_print(webview: *mut c_void, window: *mut c_void, to: &PrintTo) -> bool {
    if webview.is_null() || window.is_null() {
        return false;
    }
    // SAFETY: the caller guarantees both pointers are live objects of these classes.
    let (webview, window) = unsafe {
        (
            &*(webview as *const AnyObject),
            &*(window as *const NSWindow),
        )
    };

    let (paper_width, paper_height) = page_size(NSLocale::currentLocale().usesMetricSystem());
    let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
    info.setPaperSize(NSSize::new(paper_width, paper_height));
    info.setOrientation(NSPaperOrientation::Portrait);
    info.setTopMargin(PAGE_MARGIN);
    info.setBottomMargin(PAGE_MARGIN);
    info.setLeftMargin(PAGE_MARGIN);
    info.setRightMargin(PAGE_MARGIN);
    info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
    info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
    if let PrintTo::File(path) = to {
        info.setJobDisposition(unsafe { NSPrintSaveJob });
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path_text(path)));
        // SAFETY: the key is a constant exported by AppKit; the value is an NSURL, which is what
        // this attribute holds.
        unsafe {
            let key = ProtocolObject::from_ref(NSPrintJobSavingURL);
            info.dictionary().setObject_forKey(&*url, key);
        }
    }

    // SAFETY: `printOperationWithPrintInfo:` exists on WKWebView (macOS 11+) and returns an
    // NSPrintOperation.
    let operation: Option<Retained<NSPrintOperation>> =
        unsafe { msg_send![webview, printOperationWithPrintInfo: &*info] };
    let Some(operation) = operation else {
        return false;
    };
    if let Some(view) = operation.view() {
        view.setFrame(NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(
                paper_width - 2.0 * PAGE_MARGIN,
                paper_height - 2.0 * PAGE_MARGIN,
            ),
        ));
    }
    let panel = matches!(to, PrintTo::Panel);
    operation.setShowsPrintPanel(panel);
    operation.setShowsProgressPanel(panel);
    operation.setCanSpawnSeparateThread(true);
    // SAFETY: no delegate, no selector, no context: nothing is called back.
    unsafe {
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            window,
            None,
            None,
            std::ptr::null_mut(),
        );
    }
    true
}

/// Runs `start_print` on the main thread for a window.
fn print_window(window: &WebviewWindow, to: PrintTo) -> Result<(), ExportError> {
    let (tx, rx) = mpsc::channel();
    window
        .with_webview(move |platform| {
            // SAFETY: the pointers belong to the window and live while this closure runs.
            let started = unsafe { start_print(platform.inner(), platform.ns_window(), &to) };
            let _ = tx.send(started);
        })
        .map_err(|_| ExportError::Failed)?;
    match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(true) => Ok(()),
        _ => Err(ExportError::Failed),
    }
}

/// Only the reading-view windows may print or export themselves.
fn require_reader(window: &WebviewWindow) -> Result<(), ExportError> {
    if window.label().starts_with("reader-") {
        Ok(())
    } else {
        Err(ExportError::Failed)
    }
}

/// Opens the macOS print panel for the reading view (it also has "Save as PDF").
#[tauri::command]
pub fn reader_print(window: WebviewWindow) -> Result<(), ExportError> {
    require_reader(&window)?;
    print_window(&window, PrintTo::Panel)
}

/// How long the PDF may take, and how long its size must stay the same to be called finished.
const PDF_TIMEOUT: Duration = Duration::from_secs(120);
const PDF_SETTLE: Duration = Duration::from_millis(600);

fn is_pdf(path: &Path) -> bool {
    std::fs::read(path).is_ok_and(|bytes| bytes.starts_with(b"%PDF") && bytes.len() > 200)
}

/// Makes a PDF of the reading view at `target`: written next to it first, so an old file is
/// replaced only by a finished one.
fn write_pdf(window: &WebviewWindow, target: &Path) -> Result<(), ExportError> {
    let temp = target.with_file_name(format!(
        ".{}.{}.tmp.pdf",
        target
            .file_name()
            .map(|n| n.to_string_lossy())
            .unwrap_or_default(),
        std::process::id()
    ));
    let _ = std::fs::remove_file(&temp);
    print_window(window, PrintTo::File(temp.clone()))?;

    // The system writes the file in the background; it is done when its size stops changing.
    let started = Instant::now();
    let mut last_size = None;
    let mut stable_since = Instant::now();
    loop {
        if started.elapsed() > PDF_TIMEOUT {
            let _ = std::fs::remove_file(&temp);
            return Err(ExportError::Failed);
        }
        std::thread::sleep(Duration::from_millis(150));
        let size = std::fs::metadata(&temp).ok().map(|meta| meta.len());
        if size != last_size {
            last_size = size;
            stable_since = Instant::now();
        } else if size.is_some_and(|size| size > 0) && stable_since.elapsed() >= PDF_SETTLE {
            break;
        }
    }
    if !is_pdf(&temp) {
        let _ = std::fs::remove_file(&temp);
        return Err(ExportError::Failed);
    }
    std::fs::rename(&temp, target).map_err(|error| {
        eprintln!("could not move the PDF into place: {error}");
        let _ = std::fs::remove_file(&temp);
        ExportError::WriteFailed
    })
}

/// Saves the reading view as a PDF where the user chooses, without the print panel. Resolves to the
/// path, or to None when the dialog was cancelled.
#[tauri::command]
pub async fn export_pdf(
    app: AppHandle,
    window: WebviewWindow,
    suggested: String,
) -> Result<Option<String>, ExportError> {
    require_reader(&window)?;
    let Some(path) = choose_path(&app, suggested_name(&suggested, "pdf"), "pdf").await? else {
        return Ok(None);
    };
    let target = path.clone();
    tauri::async_runtime::spawn_blocking(move || write_pdf(&window, &target))
        .await
        .map_err(|_| ExportError::Failed)??;
    Ok(Some(path_text(&path)))
}

/// Development only: `PEWIT_SELFTEST_PDF="<doc id>|<file>"` opens the reading view of that doc and
/// saves its PDF to the file a few seconds after launch, so the real output can be inspected
/// without clicking. Not compiled into release builds.
#[cfg(debug_assertions)]
pub fn selftest(app: &AppHandle) {
    use tauri::Manager;
    let Some(spec) = std::env::var_os("PEWIT_SELFTEST_PDF") else {
        return;
    };
    let spec = spec.to_string_lossy().into_owned();
    let Some((id, file)) = spec.split_once('|') else {
        return;
    };
    let (id, file) = (id.to_owned(), PathBuf::from(file));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = super::editor::reader_open(app.clone(), id.clone()).await {
            eprintln!("selftest: could not open the reading view: {error}");
            return;
        }
        tokio_sleep(Duration::from_secs(5)).await;
        let Some(window) = app.get_webview_window(&format!("reader-{id}")) else {
            eprintln!("selftest: no reading view window");
            return;
        };
        let result = tauri::async_runtime::spawn_blocking(move || write_pdf(&window, &file)).await;
        eprintln!("selftest: pdf export finished: {result:?}");
    });
}

#[cfg(debug_assertions)]
async fn tokio_sleep(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(duration)).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_dialog_starts_with_a_safe_name_with_the_right_extension() {
        assert_eq!(suggested_name("plan.md", "md"), "plan.md");
        assert_eq!(suggested_name("  Plan.MD ", "md"), "Plan.md");
        assert_eq!(suggested_name("plan", "md"), "plan.md");
        assert_eq!(suggested_name("plan.md", "pdf"), "plan.pdf");
        assert_eq!(suggested_name("a b.v2.md", "pdf"), "a b.v2.pdf");
    }

    #[test]
    fn a_name_that_is_a_path_or_hidden_gets_the_fallback() {
        for name in ["", "  ", "../x.md", "a/b.md", "..", ".hidden.md", "\\x.md"] {
            assert_eq!(suggested_name(name, "md"), "document.md", "{name:?}");
            assert_eq!(suggested_name(name, "pdf"), "document.pdf", "{name:?}");
        }
    }

    #[test]
    fn a_chosen_path_without_extension_gets_one() {
        let md = |path: &str, ext: &str| with_extension(PathBuf::from(path), ext);
        assert_eq!(md("/tmp/notes", "pdf"), PathBuf::from("/tmp/notes.pdf"));
        assert_eq!(md("/tmp/notes.pdf", "pdf"), PathBuf::from("/tmp/notes.pdf"));
        assert_eq!(md("/tmp/notes.txt", "md"), PathBuf::from("/tmp/notes.txt"));
    }

    #[test]
    fn the_paper_is_a4_or_letter_never_the_size_of_a_label() {
        assert_eq!(page_size(true), (595.276, 841.89));
        assert_eq!(page_size(false), (612.0, 792.0));
        for metric in [true, false] {
            let (width, height) = page_size(metric);
            assert!(width > 300.0 && height > width);
        }
    }

    #[test]
    fn a_pdf_is_recognised_by_its_header_and_not_when_empty() {
        let dir = std::env::temp_dir().join(format!("pewit-pdf-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("a.pdf");
        std::fs::write(&good, [b"%PDF-1.4\n".as_slice(), &[0u8; 300]].concat()).unwrap();
        let empty = dir.join("b.pdf");
        std::fs::write(&empty, b"").unwrap();
        let wrong = dir.join("c.pdf");
        std::fs::write(&wrong, vec![b'x'; 400]).unwrap();
        assert!(is_pdf(&good));
        assert!(!is_pdf(&empty));
        assert!(!is_pdf(&wrong));
        assert!(!is_pdf(&dir.join("missing.pdf")));
        let _ = std::fs::remove_dir_all(&dir);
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
