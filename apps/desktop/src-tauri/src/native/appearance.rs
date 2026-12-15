//! The look and the language of every window, kept in the preferences and told to all windows.

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::app_state::AppState;
use crate::store::prefs::{LanguagePref, Theme};

/// Event every window listens to.
const CHANGED: &str = "appearance://changed";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Appearance {
    pub theme: Theme,
    pub language: LanguagePref,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AppearanceError {
    SaveFailed,
}

#[tauri::command]
pub fn appearance_get(state: State<'_, AppState>) -> Appearance {
    let prefs = state.prefs();
    Appearance {
        theme: prefs.theme,
        language: prefs.language,
    }
}

#[tauri::command]
pub fn appearance_set(
    app: AppHandle,
    state: State<'_, AppState>,
    appearance: Appearance,
) -> Result<Appearance, AppearanceError> {
    let previous = {
        let mut prefs = state.prefs();
        let before = Appearance {
            theme: prefs.theme,
            language: prefs.language,
        };
        prefs.theme = appearance.theme;
        prefs.language = appearance.language;
        before
    };
    if state.save().is_err() {
        let mut prefs = state.prefs();
        prefs.theme = previous.theme;
        prefs.language = previous.language;
        return Err(AppearanceError::SaveFailed);
    }
    let _ = app.emit(CHANGED, appearance);
    Ok(appearance)
}
