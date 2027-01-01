//! The global shortcuts: the panel, reading the screen, a new note and a new finding, from anywhere.
//!
//! Default: Control+Option+Space (Option+Space is taken by several apps, for example the ChatGPT
//! desktop app). The user can change it; the choice is kept in the preferences. A new shortcut is
//! registered before the old one is let go of, so a refused combination never leaves the app
//! without one.

use std::str::FromStr;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::app_state::AppState;
use crate::domain::findings::taking::Taking;
use crate::domain::placement::{PrimaryPanel, primary_panel};
use crate::native::perf::Latency;
use crate::native::{finding_card, note_window, sticky};
use crate::store::prefs::{
    DEFAULT_CAPTURE_SHORTCUT, DEFAULT_FINDING_SHORTCUT, DEFAULT_NEW_NOTE_SHORTCUT,
    DEFAULT_SHORTCUT, Prefs,
};

/// Event the notch UI listens to: open it if it is closed, close it if it is open.
const TOGGLE_EVENT: &str = "panel://toggle";

/// What a global shortcut does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Action {
    /// Open or close the panel.
    Panel,
    /// Read text or a QR code from a region of the screen.
    Capture,
    /// Open a new note in a window of its own (D-153).
    NewNote,
    /// Take a picture for a new finding (D-155), or a recording with a key after it (D-215).
    Finding,
}

impl Action {
    /// In the order they are registered: an earlier one keeps a combination that two of them want.
    const ALL: [Self; 4] = [Self::Panel, Self::Capture, Self::NewNote, Self::Finding];

    fn default_shortcut(self) -> &'static str {
        match self {
            Self::Panel => DEFAULT_SHORTCUT,
            Self::Capture => DEFAULT_CAPTURE_SHORTCUT,
            Self::NewNote => DEFAULT_NEW_NOTE_SHORTCUT,
            Self::Finding => DEFAULT_FINDING_SHORTCUT,
        }
    }

    fn saved(self, prefs: &Prefs) -> &str {
        match self {
            Self::Panel => &prefs.shortcut,
            Self::Capture => &prefs.capture_shortcut,
            Self::NewNote => &prefs.new_note_shortcut,
            Self::Finding => &prefs.finding_shortcut,
        }
    }

    fn saved_mut(self, prefs: &mut Prefs) -> &mut String {
        match self {
            Self::Panel => &mut prefs.shortcut,
            Self::Capture => &mut prefs.capture_shortcut,
            Self::NewNote => &mut prefs.new_note_shortcut,
            Self::Finding => &mut prefs.finding_shortcut,
        }
    }

    /// Whether it may have no shortcut. The menu bar has a new note and a new finding too, so these may.
    fn can_be_off(self) -> bool {
        matches!(self, Self::NewNote | Self::Finding)
    }
}

/// The shortcuts that are registered right now, one place per action (`None` when it is off or could
/// not be registered).
#[derive(Debug, Default, Clone, Copy)]
struct Registered([Option<Shortcut>; Action::ALL.len()]);

impl Registered {
    fn get(&self, action: Action) -> Option<Shortcut> {
        self.0[action as usize]
    }

    fn set(&mut self, action: Action, shortcut: Option<Shortcut>) {
        self.0[action as usize] = shortcut;
    }

    /// The action a shortcut belongs to, if it is one of ours.
    fn owner(&self, shortcut: &Shortcut) -> Option<Action> {
        Action::ALL
            .into_iter()
            .find(|action| self.get(*action).as_ref() == Some(shortcut))
    }
}

#[derive(Default)]
pub struct Current(Mutex<Registered>);

impl Current {
    fn lock(&self) -> MutexGuard<'_, Registered> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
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
                .and_then(|current| current.lock().owner(pressed));
            match action {
                Some(Action::Panel) => on_shortcut(app),
                Some(Action::Capture) => on_capture_shortcut(app),
                Some(Action::NewNote) => note_window::new_out(app),
                Some(Action::Finding) => finding_card::start(app, Taking::Picture),
                None => {}
            }
        })
        .build()
}

/// What to register for a saved text: nothing when it was turned off, the default when it cannot be read.
fn wanted(action: Action, saved: &str) -> Option<Shortcut> {
    if saved.is_empty() && action.can_be_off() {
        return None;
    }
    parse(saved)
        .or_else(|_| parse(action.default_shortcut()))
        .ok()
}

/// Registers the saved shortcuts. A failure, such as a combination that is taken, is reported and the
/// app keeps working without that one.
pub fn register(app: &AppHandle) {
    let mut registered = Registered::default();
    for action in Action::ALL {
        let state = app.state::<AppState>();
        let Some(shortcut) = wanted(action, action.saved(&state.prefs())) else {
            continue;
        };
        if let Some(owner) = registered.owner(&shortcut) {
            eprintln!("the shortcut of {action:?} is already used by {owner:?}");
            continue;
        }
        match app.global_shortcut().register(shortcut) {
            Ok(()) => registered.set(action, Some(shortcut)),
            Err(error) => eprintln!("could not register the shortcut of {action:?}: {error}"),
        }
    }
    app.manage(Current(Mutex::new(registered)));
}

/// The saved shortcut and whether it is working.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ShortcutStatus {
    /// Empty when it was turned off.
    pub shortcut: String,
    /// False when the shortcut is not registered, most often because another app already uses the
    /// combination. The user is told in Settings instead of finding out by pressing it. One that is
    /// off does what it should.
    pub active: bool,
}

/// The saved shortcut, and whether a shortcut is registered.
pub fn state_of(saved: &str, registered: Option<&Shortcut>) -> ShortcutStatus {
    ShortcutStatus {
        shortcut: saved.to_owned(),
        active: saved.is_empty() || registered.is_some(),
    }
}

fn status(action: Action, state: &AppState, current: &Current) -> ShortcutStatus {
    let registered = current.lock().get(action);
    state_of(action.saved(&state.prefs()), registered.as_ref())
}

/// Saves the text of one shortcut; when that fails the old text is back.
fn save_text(state: &AppState, action: Action, text: &str) -> Result<(), ShortcutError> {
    let previous = std::mem::replace(action.saved_mut(&mut state.prefs()), text.to_owned());
    if state.save().is_err() {
        *action.saved_mut(&mut state.prefs()) = previous;
        return Err(ShortcutError::SaveFailed);
    }
    Ok(())
}

/// Changes one shortcut, or turns it off with an empty text. Resolves to the text that was saved.
fn change(
    app: &AppHandle,
    state: &AppState,
    current: &Current,
    action: Action,
    shortcut: &str,
) -> Result<String, ShortcutError> {
    let text = shortcut.trim().to_owned();
    let manager = app.global_shortcut();
    let mut registered = current.lock();
    let old = registered.get(action);

    if text.is_empty() && action.can_be_off() {
        save_text(state, action, &text)?;
        registered.set(action, None);
        if let Some(old) = old {
            let _ = manager.unregister(old);
        }
        return Ok(text);
    }

    let wanted = parse(&text)?;
    match registered.owner(&wanted) {
        Some(owner) if owner == action => {
            // The same keys, but the saved text may be one that could not be read.
            save_text(state, action, &text)?;
            return Ok(text);
        }
        Some(_) => return Err(ShortcutError::Taken),
        None => {}
    }
    // The new one first: if it is refused, the old one is still in place.
    manager.register(wanted).map_err(|_| ShortcutError::Taken)?;
    if let Err(error) = save_text(state, action, &text) {
        let _ = manager.unregister(wanted);
        return Err(error);
    }
    registered.set(action, Some(wanted));
    if let Some(old) = old {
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

#[tauri::command]
pub fn new_note_shortcut_state(
    state: State<'_, AppState>,
    current: State<'_, Current>,
) -> ShortcutStatus {
    status(Action::NewNote, &state, &current)
}

/// Changes the shortcut of a new note; an empty text turns it off. Resolves to the text that was saved.
#[tauri::command]
pub fn new_note_shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    current: State<'_, Current>,
    shortcut: String,
) -> Result<String, ShortcutError> {
    change(&app, &state, &current, Action::NewNote, &shortcut)
}

#[tauri::command]
pub fn finding_shortcut_state(
    state: State<'_, AppState>,
    current: State<'_, Current>,
) -> ShortcutStatus {
    status(Action::Finding, &state, &current)
}

/// Changes the shortcut of a new finding; an empty text turns it off. Resolves to the text that was saved.
#[tauri::command]
pub fn finding_shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    current: State<'_, Current>,
    shortcut: String,
) -> Result<String, ShortcutError> {
    change(&app, &state, &current, Action::Finding, &shortcut)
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
    fn a_shortcut_that_is_off_is_not_reported_as_broken() {
        assert!(state_of("", None).active);
    }

    #[test]
    fn the_default_shortcuts_are_valid_and_different() {
        let mut registered = Registered::default();
        for action in Action::ALL {
            let shortcut = parse(action.default_shortcut()).unwrap();
            assert_eq!(registered.owner(&shortcut), None, "{action:?}");
            registered.set(action, Some(shortcut));
            assert_eq!(registered.owner(&shortcut), Some(action));
        }
    }

    #[test]
    fn only_what_the_menu_bar_has_too_can_be_off() {
        assert_eq!(wanted(Action::Finding, ""), None);
        assert_eq!(wanted(Action::NewNote, ""), None);
        assert_eq!(
            wanted(Action::Panel, ""),
            parse(DEFAULT_SHORTCUT).ok(),
            "the panel always has one"
        );
        assert_eq!(
            wanted(Action::NewNote, "nonsense"),
            parse(DEFAULT_NEW_NOTE_SHORTCUT).ok()
        );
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
