//! Which panels the user wants: notch, sticky, both, or automatic. The panels are created at
//! startup, so a new choice is saved at once and applies the next time Pewit starts.

use serde::Serialize;
use tauri::State;

use crate::app_state::AppState;
use crate::domain::placement::{PanelMode, restart_needed};
use crate::native::notch::NotchLayoutState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelModeState {
    pub mode: PanelMode,
    /// The saved choice would show other panels than the ones that are open now.
    pub restart_needed: bool,
    pub has_notch: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PanelModeError {
    SaveFailed,
}

fn current(state: &AppState, layout: &NotchLayoutState) -> PanelModeState {
    let has_notch = layout.has_notch();
    let mode = state.prefs().mode;
    PanelModeState {
        mode,
        restart_needed: restart_needed(mode, has_notch, state.panels),
        has_notch,
    }
}

#[tauri::command]
pub fn panel_mode_get(
    state: State<'_, AppState>,
    layout: State<'_, NotchLayoutState>,
) -> PanelModeState {
    current(&state, &layout)
}

#[tauri::command]
pub fn panel_mode_set(
    state: State<'_, AppState>,
    layout: State<'_, NotchLayoutState>,
    mode: PanelMode,
) -> Result<PanelModeState, PanelModeError> {
    let previous = std::mem::replace(&mut state.prefs().mode, mode);
    if state.save().is_err() {
        state.prefs().mode = previous;
        return Err(PanelModeError::SaveFailed);
    }
    Ok(current(&state, &layout))
}
