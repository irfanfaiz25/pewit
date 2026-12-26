//! Screen text and QR capture: pick a region with the system crosshair (`screencapture -i`),
//! recognize it on-device with Vision, and copy the result to the clipboard.
//!
//! Privacy rules (see docs/SECURITY.md): the screenshot goes to a private temp folder, is deleted
//! on every path (also on errors), and is never kept. Screen Recording permission is requested
//! only when the user starts a capture, never at launch.

#![allow(unsafe_code)] // pasteboard and permission calls are Objective-C and C APIs.

use std::fs;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
use objc2_core_graphics::{CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess};
use objc2_foundation::NSString;
use serde::Serialize;
use tauri::State;

use super::ocr::{self, OcrError, RecognizedCode};
use crate::app_state::AppState;

const SCREENCAPTURE: &str = "/usr/sbin/screencapture";
const SETTINGS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";
/// Leftover captures older than this (for example after a crash) are removed.
const STALE_AFTER: Duration = Duration::from_secs(300);
const MAX_LINK_LEN: usize = 2048;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureError {
    /// Screen Recording is not allowed for Pewit; the system prompt was shown.
    PermissionDenied,
    /// The user pressed Esc or clicked away without selecting a region.
    Cancelled,
    /// `screencapture` failed or its output could not be stored.
    CaptureFailed,
    /// Vision could not read the image.
    RecognitionFailed,
    /// A link was not an http or https address.
    UnsafeLink,
    /// A helper program (such as `open`) could not be started.
    OpenFailed,
    /// A setting could not be saved.
    SaveFailed,
}

impl From<OcrError> for CaptureError {
    fn from(_: OcrError) -> Self {
        Self::RecognitionFailed
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Copied {
    Text,
    Code,
    /// Something was read, but automatic copying is turned off.
    Skipped,
    Nothing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureOutcome {
    pub text: String,
    pub codes: Vec<RecognizedCode>,
    pub copied: Copied,
    pub recognize_ms: u64,
}

/// The crosshair is on the screen for one thing at a time: reading text, or a finding.
static BUSY: AtomicBool = AtomicBool::new(false);

/// The right to use the crosshair, given back when dropped.
pub struct Turn(());

impl Drop for Turn {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
    }
}

/// `None` while somebody else has it.
pub fn turn() -> Option<Turn> {
    BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .ok()
        .map(|_| Turn(()))
}

/// A temporary file that is deleted when dropped, whatever happens in between.
struct TempFile(PathBuf);

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// A private (mode 0700) folder inside the user's per-session temp directory.
fn private_dir() -> Result<PathBuf, CaptureError> {
    let dir = std::env::temp_dir().join("pewit-capture");
    if !dir.is_dir() {
        fs::DirBuilder::new()
            .mode(0o700)
            .recursive(true)
            .create(&dir)
            .map_err(|_| CaptureError::CaptureFailed)?;
    }
    Ok(dir)
}

/// Removes captures left behind by a crash.
fn sweep_stale(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|time| SystemTime::now().duration_since(time).ok())
            .is_some_and(|age| age > STALE_AFTER);
        if old {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn unique_name() -> String {
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_nanos());
    format!("capture-{}-{nanos}.png", std::process::id())
}

/// Lets the user draw a region with the system crosshair and stores it as a PNG at `path`.
fn capture_region(path: &Path) -> Result<(), CaptureError> {
    let status = Command::new(SCREENCAPTURE)
        .args(["-i", "-x", "-t", "png"])
        .arg(path)
        .status()
        .map_err(|_| CaptureError::CaptureFailed)?;
    // Esc leaves no file behind: that is a cancel, not a failure.
    let has_image = fs::metadata(path).is_ok_and(|meta| meta.len() > 0);
    if has_image {
        Ok(())
    } else if status.success() || status.code() == Some(1) {
        Err(CaptureError::Cancelled)
    } else {
        Err(CaptureError::CaptureFailed)
    }
}

pub(crate) fn copy_to_clipboard(value: &str) -> bool {
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    // SAFETY: `NSPasteboardTypeString` is a constant string exported by AppKit.
    let kind = unsafe { NSPasteboardTypeString };
    pasteboard.setString_forType(&NSString::from_str(value), kind)
}

/// Removes captures left behind by an earlier crash. Run once at startup, so a screenshot never
/// outlives the session that made it, even if no capture is started again.
pub fn sweep_on_start() {
    if let Ok(dir) = private_dir() {
        sweep_stale(&dir);
    }
}

/// Lets the person choose a part of the screen. The picture is in a private file that goes when it is dropped. Blocks
/// until it is chosen or cancelled, so run it off the main thread.
fn select(_turn: &Turn) -> Result<TempFile, CaptureError> {
    if !CGPreflightScreenCaptureAccess() {
        // Shows the system prompt the first time; the user must allow and may need to relaunch.
        CGRequestScreenCaptureAccess();
        return Err(CaptureError::PermissionDenied);
    }
    let dir = private_dir()?;
    sweep_stale(&dir);
    let file = TempFile(dir.join(unique_name()));
    capture_region(&file.0)?;
    Ok(file)
}

/// The picture of a part of the screen, for a finding. One of a few pixels is a slip of the hand, so it is a cancel.
pub fn picture(turn: &Turn) -> Result<Vec<u8>, CaptureError> {
    let file = select(turn)?;
    let bytes = fs::read(&file.0).map_err(|_| CaptureError::CaptureFailed)?;
    if super::picture::is_tiny(&bytes) {
        return Err(CaptureError::Cancelled);
    }
    Ok(bytes)
}

/// The whole flow. Blocks until the user has selected (or cancelled) and recognition is done,
/// so run it off the main thread. With `auto_copy` off nothing is written to the clipboard.
pub fn run_capture(auto_copy: bool) -> Result<CaptureOutcome, CaptureError> {
    // While a finding is being taken, a scan does nothing.
    let turn = turn().ok_or(CaptureError::Cancelled)?;
    let file = select(&turn)?;
    drop(turn);

    let recognition = ocr::recognize(&file.0)?;
    drop(file); // the screenshot is no longer needed

    let text = recognition.text.trim().to_owned();
    let (copied, to_copy) = if !text.is_empty() {
        (Copied::Text, Some(text.clone()))
    } else if let Some(code) = recognition.codes.first() {
        (Copied::Code, Some(code.payload.clone()))
    } else {
        (Copied::Nothing, None)
    };
    let copied = match to_copy {
        Some(_) if !auto_copy => Copied::Skipped,
        Some(value) if copy_to_clipboard(&value) => copied,
        _ => Copied::Nothing,
    };

    Ok(CaptureOutcome {
        text,
        codes: recognition.codes,
        copied,
        recognize_ms: recognition.elapsed_ms,
    })
}

/// Only plain web links may be opened from a captured QR code.
pub fn is_safe_link(link: &str) -> bool {
    let lower = link.to_ascii_lowercase();
    (lower.starts_with("https://") || lower.starts_with("http://"))
        && link.len() <= MAX_LINK_LEN
        && !link.chars().any(|c| c.is_control() || c.is_whitespace())
}

#[tauri::command]
pub async fn capture_text(state: State<'_, AppState>) -> Result<CaptureOutcome, CaptureError> {
    // Read when the capture starts, so a change in Settings applies to the next one.
    let auto_copy = state.prefs().capture_auto_copy;
    tauri::async_runtime::spawn_blocking(move || run_capture(auto_copy))
        .await
        .map_err(|_| CaptureError::CaptureFailed)?
}

/// Whether a capture copies what it read to the clipboard by itself.
#[tauri::command]
pub fn capture_auto_copy_get(state: State<'_, AppState>) -> bool {
    state.prefs().capture_auto_copy
}

#[tauri::command]
pub fn capture_auto_copy_set(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, CaptureError> {
    let previous = std::mem::replace(&mut state.prefs().capture_auto_copy, enabled);
    if state.save().is_err() {
        state.prefs().capture_auto_copy = previous;
        return Err(CaptureError::SaveFailed);
    }
    Ok(enabled)
}

#[tauri::command]
pub fn copy_text(value: String) -> bool {
    copy_to_clipboard(&value)
}

#[tauri::command]
pub fn open_link(link: String) -> Result<(), CaptureError> {
    if !is_safe_link(&link) {
        return Err(CaptureError::UnsafeLink);
    }
    Command::new("/usr/bin/open")
        .arg(&link)
        .spawn()
        .map(|_| ())
        .map_err(|_| CaptureError::OpenFailed)
}

#[tauri::command]
pub fn open_screen_recording_settings() -> Result<(), CaptureError> {
    Command::new("/usr/bin/open")
        .arg(SETTINGS_URL)
        .spawn()
        .map(|_| ())
        .map_err(|_| CaptureError::OpenFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_http_and_https_links_are_safe() {
        assert!(is_safe_link("https://pewit.dev/pay/INV-2041"));
        assert!(is_safe_link("HTTP://example.com"));
        assert!(!is_safe_link("file:///etc/passwd"));
        assert!(!is_safe_link("javascript:alert(1)"));
        assert!(!is_safe_link("x-apple.systempreferences:foo"));
        assert!(!is_safe_link("/Applications/Calculator.app"));
        assert!(!is_safe_link("https://a.com/with space"));
        assert!(!is_safe_link("https://a.com/\nnewline"));
        assert!(!is_safe_link(&format!(
            "https://a.com/{}",
            "x".repeat(3000)
        )));
    }

    #[test]
    fn the_crosshair_is_for_one_at_a_time() {
        let first = turn();
        assert!(first.is_some());
        assert!(turn().is_none());
        drop(first);
        assert!(turn().is_some());
    }

    #[test]
    fn temp_file_is_removed_on_drop() {
        let dir = private_dir().unwrap();
        let path = dir.join(unique_name());
        fs::write(&path, b"x").unwrap();
        {
            let _guard = TempFile(path.clone());
            assert!(path.exists());
        }
        assert!(!path.exists());
    }

    #[test]
    fn stale_captures_are_swept_but_fresh_ones_stay() {
        let dir = std::env::temp_dir().join(format!("pewit-sweep-{}", unique_name()));
        fs::create_dir_all(&dir).unwrap();
        let fresh = dir.join("fresh.png");
        fs::write(&fresh, b"x").unwrap();
        sweep_stale(&dir);
        assert!(fresh.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn private_dir_is_only_accessible_by_the_owner() {
        use std::os::unix::fs::PermissionsExt;
        let dir = private_dir().unwrap();
        let mode = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700);
    }
}
