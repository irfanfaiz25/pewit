//! The global shortcut that opens and closes the main panel from anywhere.
//!
//! Default: Control+Option+Space (Option+Space is taken by several apps, for example the ChatGPT
//! desktop app). The user can change it; the choice is kept in the preferences. A new shortcut is
//! registered before the old one is let go of, so a refused combination never leaves the app
//! without one.

use std::str::FromStr;
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::app_state::AppState;
use crate::domain::placement::{PrimaryPanel, primary_panel};
use crate::native::perf::Latency;
use crate::native::sticky;
use crate::store::prefs::DEFAULT_SHORTCUT;

/// Event the notch UI listens to: open it if it is closed, close it if it is open.
const TOGGLE_EVENT: &str = "panel://toggle";

/// The shortcut that is registered right now.
pub struct Current(Mutex<Option<Shortcut>>);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ShortcutError {
    /// Not a shortcut the system understands.
    Invalid,
    /// A shortcut needs at least one modifier key (Control, Option, Shift or Command).
    NeedsModifier,
    /// Another app already uses this combination.
    Taken,
    SaveFailed,
}

/// Reads a shortcut such as `Control+Alt+Space`. At least one modifier is required, otherwise
/// typing a single key would open the panel.
pub fn parse(text: &str) -> Result<Shortcut, ShortcutError> {
    let shortcut = Shortcut::from_str(text.trim()).map_err(|_| ShortcutError::Invalid)?;
    if shortcut.mods.is_empty() {
        return Err(ShortcutError::NeedsModifier);
    }
    Ok(shortcut)
}

/// The plugin. Register it on the Tauri builder.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, pressed, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let is_ours = app.try_state::<Current>().is_some_and(|current| {
                current
                    .0
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .as_ref()
                    == Some(pressed)
            });
            if is_ours {
                on_shortcut(app);
            }
        })
        .build()
}

/// Registers the saved shortcut (or the default when it cannot be used). A failure, such as a
/// combination that is taken, is reported and the app keeps working without it.
pub fn register(app: &AppHandle) {
    let wanted = app.state::<AppState>().prefs().shortcut.clone();
    let shortcut = parse(&wanted).or_else(|_| parse(DEFAULT_SHORTCUT)).ok();
    let registered = shortcut.filter(|shortcut| match app.global_shortcut().register(*shortcut) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("could not register the global shortcut: {error}");
            false
        }
    });
    app.manage(Current(Mutex::new(registered)));
}

/// The saved shortcut and whether it is working.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ShortcutStatus {
    pub shortcut: String,
    /// False when no shortcut is registered, most often because another app already uses the
    /// combination. The user is told in Settings instead of finding out by pressing it.
    pub active: bool,
}

/// The saved shortcut, and whether a shortcut is registered.
pub fn state_of(saved: &str, registered: Option<&Shortcut>) -> ShortcutStatus {
    ShortcutStatus {
        shortcut: saved.to_owned(),
        active: registered.is_some(),
    }
}

#[tauri::command]
pub fn shortcut_state(state: State<'_, AppState>, current: State<'_, Current>) -> ShortcutStatus {
    let registered = current.0.lock().unwrap_or_else(PoisonError::into_inner);
    state_of(&state.prefs().shortcut, registered.as_ref())
}

/// Changes the shortcut. Resolves to the text that was saved.
#[tauri::command]
pub fn shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    current: State<'_, Current>,
    shortcut: String,
) -> Result<String, ShortcutError> {
    let wanted = parse(&shortcut)?;
    let text = shortcut.trim().to_owned();
    let mut active = current.0.lock().unwrap_or_else(PoisonError::into_inner);
    if *active == Some(wanted) {
        return Ok(text);
    }

    let manager = app.global_shortcut();
    // The new one first: if it is refused, the old one is still in place.
    manager.register(wanted).map_err(|_| ShortcutError::Taken)?;
    let previous = state.prefs().shortcut.clone();
    state.prefs().shortcut.clone_from(&text);
    if state.save().is_err() {
        state.prefs().shortcut = previous;
        let _ = manager.unregister(wanted);
        return Err(ShortcutError::SaveFailed);
    }
    if let Some(old) = active.replace(wanted) {
        let _ = manager.unregister(old);
    }
    Ok(text)
}

/// Opens the primary panel, or closes it when it is open (the shortcut and the menu bar do this).
pub fn toggle_panel(app: &AppHandle) {
    on_shortcut(app);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_state_says_whether_the_shortcut_is_working() {
        let registered = parse("Control+Alt+Space").unwrap();
        assert_eq!(
            state_of("Control+Alt+Space", Some(&registered)),
            ShortcutStatus {
                shortcut: "Control+Alt+Space".into(),
                active: true
            }
        );
        assert_eq!(
            state_of("Control+Alt+Space", None),
            ShortcutStatus {
                shortcut: "Control+Alt+Space".into(),
                active: false
            }
        );
    }

    #[test]
    fn the_default_shortcut_is_valid() {
        assert!(parse(DEFAULT_SHORTCUT).is_ok());
    }

    #[test]
    fn spaces_around_the_text_are_ignored() {
        assert_eq!(parse("  Control+Alt+Space "), parse("Control+Alt+Space"));
    }

    #[test]
    fn a_shortcut_without_a_modifier_is_refused() {
        assert_eq!(parse("Space"), Err(ShortcutError::NeedsModifier));
        assert_eq!(parse("F5"), Err(ShortcutError::NeedsModifier));
    }

    #[test]
    fn nonsense_is_refused() {
        assert_eq!(parse(""), Err(ShortcutError::Invalid));
        assert_eq!(parse("Control+"), Err(ShortcutError::Invalid));
        assert_eq!(parse("Control+Banana"), Err(ShortcutError::Invalid));
    }

    #[test]
    fn option_and_alt_are_the_same_key() {
        assert_eq!(parse("Option+Shift+K"), parse("Alt+Shift+K"));
    }
}
