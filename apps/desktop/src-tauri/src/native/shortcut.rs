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
use crate::store::prefs::{DEFAULT_CAPTURE_SHORTCUT, DEFAULT_SHORTCUT};

/// Event the notch UI listens to: open it if it is closed, close it if it is open.
const TOGGLE_EVENT: &str = "panel://toggle";

/// What a global shortcut does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action {
    /// Open or close the panel.
    Panel,
    /// Read text or a QR code from a region of the screen.
    Capture,
}

/// The shortcuts that are registered right now (each is `None` when it could not be registered).
pub struct Current {
    panel: Mutex<Option<Shortcut>>,
    capture: Mutex<Option<Shortcut>>,
}

impl Current {
    fn slot(&self, action: Action) -> &Mutex<Option<Shortcut>> {
        match action {
            Action::Panel => &self.panel,
            Action::Capture => &self.capture,
        }
    }

    /// What the pressed shortcut is for, if it is one of ours.
    fn action_of(&self, pressed: &Shortcut) -> Option<Action> {
        [Action::Panel, Action::Capture].into_iter().find(|action| {
            self.slot(*action)
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .as_ref()
                == Some(pressed)
        })
    }
}

/// Event a panel listens to: start reading the screen (sent after the panel is brought up).
const CAPTURE_EVENT: &str = "capture://start";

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
            let action = app
                .try_state::<Current>()
                .and_then(|current| current.action_of(pressed));
            match action {
                Some(Action::Panel) => on_shortcut(app),
                Some(Action::Capture) => on_capture_shortcut(app),
                None => {}
            }
        })
        .build()
}

/// Registers one saved shortcut (or the default when the saved text cannot be used). A failure, such
/// as a combination that is taken, is reported and the app keeps working without it.
fn register_one(
    app: &AppHandle,
    wanted: &str,
    default: &str,
    other: Option<Shortcut>,
) -> Option<Shortcut> {
    let shortcut = parse(wanted).or_else(|_| parse(default)).ok()?;
    if other == Some(shortcut) {
        eprintln!("the shortcut {wanted} is already used by another Pewit action");
        return None;
    }
    match app.global_shortcut().register(shortcut) {
        Ok(()) => Some(shortcut),
        Err(error) => {
            eprintln!("could not register the global shortcut: {error}");
            None
        }
    }
}

/// Registers the saved shortcuts.
pub fn register(app: &AppHandle) {
    let (wanted, wanted_capture) = {
        let state = app.state::<AppState>();
        let prefs = state.prefs();
        (prefs.shortcut.clone(), prefs.capture_shortcut.clone())
    };
    let panel = register_one(app, &wanted, DEFAULT_SHORTCUT, None);
    let capture = register_one(app, &wanted_capture, DEFAULT_CAPTURE_SHORTCUT, panel);
    app.manage(Current {
        panel: Mutex::new(panel),
        capture: Mutex::new(capture),
    });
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

fn status(action: Action, state: &AppState, current: &Current) -> ShortcutStatus {
    let registered = current
        .slot(action)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    let prefs = state.prefs();
    let saved = match action {
        Action::Panel => &prefs.shortcut,
        Action::Capture => &prefs.capture_shortcut,
    };
    state_of(saved, registered.as_ref())
}

/// Changes one shortcut. Resolves to the text that was saved.
fn change(
    app: &AppHandle,
    state: &AppState,
    current: &Current,
    action: Action,
    shortcut: &str,
) -> Result<String, ShortcutError> {
    let wanted = parse(shortcut)?;
    let text = shortcut.trim().to_owned();
    let other = match action {
        Action::Panel => Action::Capture,
        Action::Capture => Action::Panel,
    };
    let other_now = *current
        .slot(other)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    if other_now == Some(wanted) {
        return Err(ShortcutError::Taken);
    }
    let mut active = current
        .slot(action)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    if *active == Some(wanted) {
        return Ok(text);
    }

    let manager = app.global_shortcut();
    // The new one first: if it is refused, the old one is still in place.
    manager.register(wanted).map_err(|_| ShortcutError::Taken)?;
    let mut prefs = state.prefs();
    let slot = match action {
        Action::Panel => &mut prefs.shortcut,
        Action::Capture => &mut prefs.capture_shortcut,
    };
    let previous = std::mem::replace(slot, text.clone());
    drop(prefs);
    if state.save().is_err() {
        let mut prefs = state.prefs();
        match action {
            Action::Panel => prefs.shortcut = previous,
            Action::Capture => prefs.capture_shortcut = previous,
        }
        let _ = manager.unregister(wanted);
        return Err(ShortcutError::SaveFailed);
    }
    if let Some(old) = active.replace(wanted) {
        let _ = manager.unregister(old);
    }
    Ok(text)
}

#[tauri::command]
pub fn shortcut_state(state: State<'_, AppState>, current: State<'_, Current>) -> ShortcutStatus {
    status(Action::Panel, &state, &current)
}

/// Changes the shortcut of the panel. Resolves to the text that was saved.
#[tauri::command]
pub fn shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    current: State<'_, Current>,
    shortcut: String,
) -> Result<String, ShortcutError> {
    change(&app, &state, &current, Action::Panel, &shortcut)
}

#[tauri::command]
pub fn capture_shortcut_state(
    state: State<'_, AppState>,
    current: State<'_, Current>,
) -> ShortcutStatus {
    status(Action::Capture, &state, &current)
}

/// Changes the shortcut of the screen reader. Resolves to the text that was saved.
#[tauri::command]
pub fn capture_shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    current: State<'_, Current>,
    shortcut: String,
) -> Result<String, ShortcutError> {
    change(&app, &state, &current, Action::Capture, &shortcut)
}

/// Opens the primary panel, or closes it when it is open (the shortcut and the menu bar do this).
pub fn toggle_panel(app: &AppHandle) {
    on_shortcut(app);
}

fn on_shortcut(app: &AppHandle) {
    app.state::<Latency>().mark();
    let panels = app.state::<AppState>().panels;
    match primary_panel(panels, sticky::last_used()) {
        Some(PrimaryPanel::Notch) => {
            sticky::note_notch_used();
            let _ = app.emit_to("notch", TOGGLE_EVENT, ());
        }
        Some(PrimaryPanel::Sticky) => sticky::toggle(app),
        None => {}
    }
}

/// Tells the primary panel to start reading the screen. The notch folds itself away during the
/// selection; the sticky panel stays as it is.
fn on_capture_shortcut(app: &AppHandle) {
    let panels = app.state::<AppState>().panels;
    match primary_panel(panels, sticky::last_used()) {
        Some(PrimaryPanel::Notch) => {
            let _ = app.emit_to("notch", CAPTURE_EVENT, ());
        }
        Some(PrimaryPanel::Sticky) => {
            // The panel is not shown first: a scan that only copied text ends in the island
            // (`island.rs`, D-073), and the page shows the panel itself when there is something
            // to read.
            let _ = app.emit_to("sticky", CAPTURE_EVENT, ());
        }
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
    fn the_default_shortcuts_are_valid_and_different() {
        assert!(parse(DEFAULT_SHORTCUT).is_ok());
        assert!(parse(DEFAULT_CAPTURE_SHORTCUT).is_ok());
        assert_ne!(parse(DEFAULT_SHORTCUT), parse(DEFAULT_CAPTURE_SHORTCUT));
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
