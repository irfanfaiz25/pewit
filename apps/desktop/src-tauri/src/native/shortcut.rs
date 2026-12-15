//! The global shortcut that opens and closes the main panel from anywhere.
//!
//! Default: Control+Option+Space. Option+Space is taken by several apps (for example the ChatGPT
//! desktop app), so it is avoided. It will become configurable with the settings window.

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::app_state::AppState;
use crate::domain::placement::{PrimaryPanel, primary_panel};
use crate::native::perf::Latency;
use crate::native::sticky;

/// Event the notch UI listens to: open it if it is closed, close it if it is open.
const TOGGLE_EVENT: &str = "panel://toggle";

fn default_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space)
}

/// The plugin, with the handler for the default shortcut. Register it on the Tauri builder.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, pressed, event| {
            if event.state() == ShortcutState::Pressed && pressed == &default_shortcut() {
                on_shortcut(app);
            }
        })
        .build()
}

/// Registers the default shortcut. A failure (the combination is taken) is reported and the app
/// keeps working without it.
pub fn register(app: &AppHandle) {
    if let Err(error) = app.global_shortcut().register(default_shortcut()) {
        eprintln!("could not register the global shortcut: {error}");
    }
}

fn on_shortcut(app: &AppHandle) {
    app.state::<Latency>().mark();
    let panels = app.state::<AppState>().panels;
    match primary_panel(panels) {
        Some(PrimaryPanel::Notch) => {
            let _ = app.emit_to("notch", TOGGLE_EVENT, ());
        }
        Some(PrimaryPanel::Sticky) => sticky::toggle(app),
        None => {}
    }
}
