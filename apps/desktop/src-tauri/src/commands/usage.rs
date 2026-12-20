use tauri::AppHandle;

use super::run;
use crate::domain::error::AppError;
use crate::domain::usage::summary::{UsageBudgets, UsageSessionView, UsageStatus, UsageSummary};
use crate::native::usage_watch;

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
pub async fn usage_summary(app: AppHandle, from: i64, to: i64) -> Result<UsageSummary, AppError> {
    run(&app, move |s| s.usage_summary(from, to)).await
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
