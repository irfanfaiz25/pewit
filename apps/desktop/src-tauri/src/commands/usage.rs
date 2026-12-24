use tauri::{AppHandle, State};

use super::run;
use crate::domain::error::AppError;
use crate::domain::usage::claude_link::ClaudeLinkView;
use crate::domain::usage::sources::{self, UsageSource};
use crate::domain::usage::summary::{UsageBudgets, UsageSessionView, UsageStatus, UsageSummary};
use crate::native::backup::DataDir;
use crate::native::{claude_link as link, usage_watch};
use crate::store::claude_link as link_store;

#[tauri::command]
pub async fn usage_enabled_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.usage_enabled_get()).await
}

/// Turns the reader on (reading starts in the background) or off: everything it stored is deleted, the exact limits and
/// their line in Claude Code's settings too, as their switch is not shown while the reader is off.
#[tauri::command]
pub async fn usage_enabled_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    if !enabled {
        usage_watch::disable(&app);
    }
    run(&app, move |s| s.usage_enabled_set(enabled)).await?;
    if enabled {
        usage_watch::enable(&app);
    } else if let Some(paths) = link::paths(&app) {
        tauri::async_runtime::spawn_blocking(move || link_store::forget(&paths))
            .await
            .map_err(AppError::storage)?
            .map_err(AppError::storage)?;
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
    let apx = std::env::var_os("HOME")
        .map(|home| crate::store::apx::config_file(std::path::Path::new(&home)));
    let codex = crate::store::usage_logs::LogRoots::from_env().map(|roots| roots.codex);
    run(&app, move |s| {
        s.usage_summary(from, to, Some(&file), apx.as_deref(), codex.as_deref())
    })
    .await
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

/// Turns it on (adds one `statusLine` entry to Claude Code's settings, after saving a copy) or off (removes it and
/// the limits it stored).
/// A status line the person has of their own is never touched: the answer says so.
#[tauri::command]
pub async fn usage_claude_link_set(
    app: AppHandle,
    enabled: bool,
) -> Result<ClaudeLinkView, AppError> {
    let paths = link::paths(&app).ok_or(AppError::Storage)?;
    tauri::async_runtime::spawn_blocking(move || {
        link_store::set(&paths, enabled)?;
        if !enabled {
            link_store::forget_limits(&paths.out)?;
        }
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

/// The extra log folders the person added (D-122).
#[tauri::command]
pub async fn usage_sources_get(app: AppHandle) -> Result<Vec<UsageSource>, AppError> {
    run(&app, |s| s.usage_sources_get()).await
}

/// Saves the list. A change forgets what was counted and, when the reader is on, reads everything again.
#[tauri::command]
pub async fn usage_sources_set(
    app: AppHandle,
    sources: Vec<UsageSource>,
) -> Result<Vec<UsageSource>, AppError> {
    usage_watch::disable(&app);
    let saved = run(&app, move |s| s.usage_sources_set(sources)).await;
    if run(&app, |s| s.usage_enabled_get()).await.unwrap_or(false) {
        usage_watch::enable(&app);
    }
    saved
}

/// Asks for a folder with the system dialog (hidden folders shown). `None` when the person cancels.
#[tauri::command]
pub async fn usage_source_pick(app: AppHandle) -> Result<Option<String>, AppError> {
    let indonesian = crate::native::locale::preferred_language().starts_with("id");
    let (message, button) = if indonesian {
        (
            "Pilih folder konfigurasi Claude (yang berisi folder projects)",
            "Tambah",
        )
    } else {
        (
            "Choose a Claude config folder (the one with a projects folder)",
            "Add",
        )
    };
    let picked = crate::native::archive::choose_folder_with(
        &app,
        message.to_string(),
        button.to_string(),
        false,
        true,
    )
    .await
    .map_err(|error| AppError::storage(format!("{error:?}")))?;
    Ok(picked.map(|path| path.to_string_lossy().into_owned()))
}

/// The APX Terminal AI profiles on this Mac that are not in the list yet. Each is named as APX names it (read from APX's
/// settings, D-124), else `APX`, `APX 2`, …; nothing is added until the person saves the list.
#[tauri::command]
pub async fn usage_sources_detect(app: AppHandle) -> Result<Vec<UsageSource>, AppError> {
    let current = run(&app, |s| s.usage_sources_get()).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(home) = std::env::var_os("HOME") else {
            return Vec::new();
        };
        let mut taken: Vec<String> = current.iter().map(|s| s.label.clone()).collect();
        let mut found = Vec::new();
        let home = std::path::Path::new(&home);
        let apx = crate::store::apx::read_claude(&crate::store::apx::config_file(home));
        for config in crate::store::usage_logs::apx_profiles(home) {
            let path = config.to_string_lossy().into_owned();
            if current.iter().any(|s| s.path == path) {
                continue;
            }
            let label = sources::label_for(
                crate::domain::usage::apx::profile_id(&path).and_then(|id| apx.names.get(id)),
                &taken,
            );
            taken.push(label.clone());
            found.push(UsageSource { label, path });
        }
        found
    })
    .await
    .map_err(AppError::storage)
}
