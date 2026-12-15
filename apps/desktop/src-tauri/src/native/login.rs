//! Launch at login. The system keeps the truth (a login item), so nothing is stored by Pewit.
//!
//! A development build never registers itself: it would start a debug binary at every login.

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginState {
    pub enabled: bool,
    /// False in development builds.
    pub available: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LoginError {
    Unavailable,
    Failed,
}

/// The plugin. Register it on the Tauri builder.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None)
}

const fn available() -> bool {
    !cfg!(debug_assertions)
}

fn read(app: &AppHandle) -> LoginState {
    LoginState {
        enabled: available() && app.autolaunch().is_enabled().unwrap_or(false),
        available: available(),
    }
}

#[tauri::command]
pub fn login_state(app: AppHandle) -> LoginState {
    read(&app)
}

#[tauri::command]
pub fn login_set(app: AppHandle, enabled: bool) -> Result<LoginState, LoginError> {
    if !available() {
        return Err(LoginError::Unavailable);
    }
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|_| LoginError::Failed)?;
    Ok(read(&app))
}
