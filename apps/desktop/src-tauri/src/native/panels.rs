//! Puts the panels on screen once the app has finished starting.
//!
//! The panels never activate the app, and with no ordinary window open (the Settings window is made
//! on demand, D-045) nothing else does. An app that is not active keeps its panels off screen until
//! the first click. So a moment after launch the app is activated and the panels are shown again.

use objc2::MainThreadMarker;
use objc2_app_kit::NSApplication;
use tauri::AppHandle;
use tauri_nspanel::ManagerExt;

/// The labels of the panels (see `notch.rs` and `sticky.rs`); a panel that was not made is skipped.
const LABELS: [&str; 2] = ["notch", "sticky"];

/// Activates the app and shows every panel that exists. Call it on the main thread.
pub fn reveal(app: &AppHandle) {
    if let Some(mtm) = MainThreadMarker::new() {
        #[allow(deprecated)]
        NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true);
    }
    for label in LABELS {
        if let Ok(panel) = app.get_webview_panel(label) {
            panel.show();
        }
    }
}
