use tauri::{AppHandle, State};

use super::run;
use crate::domain::error::AppError;
use crate::domain::usage::claude_link::ClaudeLinkView;
use crate::domain::usage::summary::{UsageBudgets, UsageSessionView, UsageStatus, UsageSummary};
use crate::native::backup::DataDir;
use crate::native::{claude_link as link, usage_watch};
use crate::store::claude_link as link_store;

#[tauri::command]
pub async fn usage_enabled_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.usage_enabled_get()).await
}

/// Turns the reader on (reading starts in the background) or off (everything it stored is deleted).
#[tauri::command]
pub async fn usage_enabled_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    if !enabled {
        usage_watch::disable(&app);
    }
    run(&app, move |s| s.usage_enabled_set(enabled)).await?;
    if enabled {
        usage_watch::enable(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn usage_budgets_get(app: AppHandle) -> Result<UsageBudgets, AppError> {
    run(&app, |s| s.usage_budgets_get()).await
}

#[tauri::command]
pub async fn usage_budgets_set(
    app: AppHandle,
    budgets: UsageBudgets,
) -> Result<UsageBudgets, AppError> {
    run(&app, move |s| s.usage_budgets_set(budgets)).await
}

/// The sums for `[from, to)` in milliseconds, and the rolling windows now. Reads only.
#[tauri::command]
pub async fn usage_summary(
    app: AppHandle,
    dir: State<'_, DataDir>,
    from: i64,
    to: i64,
) -> Result<UsageSummary, AppError> {
    let file = link::limits_file(&dir.0);
    run(&app, move |s| s.usage_summary(from, to, Some(&file))).await
}

/// Where "Exact limits from Claude Code" stands, and the line that turning it on adds to Claude Code's settings.
#[tauri::command]
pub async fn usage_claude_link_get(app: AppHandle) -> Result<ClaudeLinkView, AppError> {
    let paths = link::paths(&app).ok_or(AppError::Storage)?;
    tauri::async_runtime::spawn_blocking(move || link::view(&paths))
        .await
        .map_err(AppError::storage)?
        .map_err(AppError::storage)
}

/// Turns it on (adds one `statusLine` entry to Claude Code's settings, after saving a copy) or off (removes it).
/// A status line the person has of their own is never touched: the answer says so.
#[tauri::command]
pub async fn usage_claude_link_set(
    app: AppHandle,
    enabled: bool,
) -> Result<ClaudeLinkView, AppError> {
    let paths = link::paths(&app).ok_or(AppError::Storage)?;
    tauri::async_runtime::spawn_blocking(move || {
        link_store::set(&paths, enabled)?;
        link::view(&paths)
    })
    .await
    .map_err(AppError::storage)?
    .map_err(AppError::storage)
}

#[tauri::command]
pub async fn usage_sessions(
    app: AppHandle,
    limit: Option<u32>,
) -> Result<Vec<UsageSessionView>, AppError> {
    run(&app, move |s| s.usage_sessions(limit.unwrap_or(20))).await
}

#[tauri::command]
pub async fn usage_status(app: AppHandle) -> Result<UsageStatus, AppError> {
    run(&app, |s| s.usage_status()).await
}

/// Forgets every count and reads the logs again from the start.
#[tauri::command]
pub async fn usage_rescan(app: AppHandle) -> Result<(), AppError> {
    usage_watch::disable(&app);
    run(&app, |s| s.usage_forget()).await?;
    if run(&app, |s| s.usage_enabled_get()).await? {
        usage_watch::enable(&app);
    }
    Ok(())
}
