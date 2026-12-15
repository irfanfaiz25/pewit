//! The first-run setup: whether it is done, and finishing it.
//!
//! The steps themselves use what Settings uses (the panel mode, the shortcut, the Space names), so
//! there is no second way to change them. A fresh install has not done it; stored preferences from
//! before there was a setup count as done (see `store::prefs`).

use serde::Serialize;
use tauri::State;

use crate::app_state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OnboardingError {
    SaveFailed,
}

#[tauri::command]
pub fn onboarding_done(state: State<'_, AppState>) -> bool {
    state.prefs().onboarded
}

/// Marks the setup as done (finished or skipped), so it is not shown again.
#[tauri::command]
pub fn onboarding_finish(state: State<'_, AppState>) -> Result<(), OnboardingError> {
    let previous = std::mem::replace(&mut state.prefs().onboarded, true);
    if state.save().is_err() {
        state.prefs().onboarded = previous;
        return Err(OnboardingError::SaveFailed);
    }
    Ok(())
}
