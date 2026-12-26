//! Puts the panels on screen once the app has finished starting.
//!
//! The panels never activate the app, and with no ordinary window open (the Settings window is made
//! on demand, D-045) nothing else does. An app that is not active keeps its panels off screen until
//! the first click. So a moment after launch the app is activated and the panels are shown again.

use objc2::MainThreadMarker;
use objc2_app_kit::NSApplication;
use tauri::{AppHandle, Emitter, Manager};
use tauri_nspanel::ManagerExt;

use crate::app_state::AppState;
use crate::domain::placement::{PrimaryPanel, reopen_target};

use super::sticky;

/// Event that asks the notch panel to open (and to stay open when it already is).
pub const NOTCH_OPEN_EVENT: &str = "notch://open";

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

/// A click on the Dock icon: the sticky panel comes back when there is one (hidden, closed or
/// collapsed), otherwise the notch panel opens. Never closes anything.
pub fn reopen(app: &AppHandle) {
    let panels = app.state::<AppState>().panels;
    match reopen_target(panels) {
        Some(PrimaryPanel::Sticky) => sticky::reopen(app),
        Some(PrimaryPanel::Notch) => {
            sticky::note_notch_used();
            let _ = app.emit_to("notch", NOTCH_OPEN_EVENT, ());
        }
        None => {}
    }
}
