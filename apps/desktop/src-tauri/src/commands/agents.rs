//! Commands for Settings → AI access (Phase 14B, D-094): the master switch that starts and stops the local MCP socket,
//! and the agents with their tokens and Spaces. Thin: the rules are in `services/agents.rs`, the socket in
//! `native/mcp.rs`.

use tauri::{AppHandle, Manager};

use super::{DataServices, run};
use crate::domain::error::AppError;
use crate::native::backup::DataDir;
use crate::native::mcp::McpControl;
use crate::services::{Agent, NewAgentToken};

/// Starts or stops the socket to match the switch. A socket that cannot be made is reported, not fatal.
pub(crate) fn apply_agents_switch(app: &AppHandle, on: bool) -> Result<(), AppError> {
    let services = std::sync::Arc::clone(&app.state::<DataServices>().0);
    let Some(dir) = app.try_state::<DataDir>() else {
        return Ok(());
    };
    let control = app.state::<McpControl>();
    control
        .set(on, &services, &dir.0)
        .map_err(AppError::storage)
}

/// Where the `pewit-mcp` helper is, for the agent's MCP settings: next to Pewit's own binary inside the app.
#[tauri::command]
pub fn agents_helper_path() -> Result<String, AppError> {
    let exe = std::env::current_exe().map_err(AppError::storage)?;
    let dir = exe.parent().ok_or(AppError::Storage)?;
    Ok(dir.join("pewit-mcp").to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn agents_enabled(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.agents_enabled()).await
}

/// Turns AI access on or off. Off removes the socket at once; tokens are kept.
#[tauri::command]
pub async fn agents_set_enabled(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.agents_set_enabled(enabled)).await?;
    apply_agents_switch(&app, enabled)
}

#[tauri::command]
pub async fn agents_list(app: AppHandle) -> Result<Vec<Agent>, AppError> {
    run(&app, |s| s.agents_list()).await
}

/// Makes an agent; the answer holds its token, shown once.
#[tauri::command]
pub async fn agent_create(
    app: AppHandle,
    name: String,
    space_ids: Vec<String>,
) -> Result<NewAgentToken, AppError> {
    run(&app, move |s| s.agent_create(&name, &space_ids)).await
}

#[tauri::command]
pub async fn agent_set_spaces(
    app: AppHandle,
    id: String,
    space_ids: Vec<String>,
) -> Result<Agent, AppError> {
    run(&app, move |s| s.agent_set_spaces(&id, &space_ids)).await
}

#[tauri::command]
pub async fn agent_revoke(app: AppHandle, id: String) -> Result<Agent, AppError> {
    run(&app, move |s| s.agent_revoke(&id)).await
}

#[tauri::command]
pub async fn agent_forget(app: AppHandle, id: String) -> Result<(), AppError> {
    run(&app, move |s| s.agent_forget(&id)).await
}
