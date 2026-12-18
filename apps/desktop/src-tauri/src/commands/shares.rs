//! Commands for links to shared docs and notes (D-078). Thin: the rules and the talking to the share service
//! are in `services/share.rs`. Each change tells every window, so the "Shared" marks and the list in Settings
//! read again.

use tauri::AppHandle;

use super::{DataServices, changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::share::{Share, ShareKind, ShareQr};
use std::sync::Arc;
use tauri::Manager;

fn share_changed(app: &AppHandle, ids: Vec<String>) {
    changed(app, Entity::Share, ids);
}

/// Retries the take-backs the share service has not confirmed (a deleted item's links, or ones removed while
/// offline), without making the caller wait: deleting a doc or note must not depend on the network. Does
/// nothing, and makes no request, when there is nothing waiting.
pub(crate) fn flush_in_background(app: &AppHandle) {
    let services = Arc::clone(&app.state::<DataServices>().0);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || match services.shares_flush() {
        Ok(_) => share_changed(&app, Vec::new()),
        Err(error) => eprintln!("could not take back shared links: {error}"),
    });
}

#[tauri::command]
pub async fn shares_list(app: AppHandle) -> Result<Vec<Share>, AppError> {
    run(&app, |s| s.shares_list()).await
}

#[tauri::command]
pub async fn share_create(
    app: AppHandle,
    kind: ShareKind,
    item_id: String,
    expires_in_days: u32,
) -> Result<Share, AppError> {
    let share = run(&app, move |s| {
        s.share_create(kind, &item_id, expires_in_days)
    })
    .await?;
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

#[tauri::command]
pub async fn share_update(app: AppHandle, id: String) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_update(&id)).await?;
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

/// Keeps a link for 1, 7 or 30 more days from now. What the link shows is not changed.
#[tauri::command]
pub async fn share_extend(
    app: AppHandle,
    id: String,
    expires_in_days: u32,
) -> Result<Share, AppError> {
    let share = run(&app, move |s| s.share_extend(&id, expires_in_days)).await?;
    share_changed(&app, vec![share.id.clone()]);
    Ok(share)
}

#[tauri::command]
pub async fn share_revoke(app: AppHandle, id: String) -> Result<(), AppError> {
    let shared_id = id.clone();
    run(&app, move |s| s.share_revoke(&id)).await?;
    share_changed(&app, vec![shared_id]);
    Ok(())
}

/// Puts a live link on the clipboard. `false` when the clipboard refused it.
#[tauri::command]
pub async fn share_copy_link(app: AppHandle, id: String) -> Result<bool, AppError> {
    let link = run(&app, move |s| s.share_link(&id)).await?;
    Ok(crate::native::capture::copy_to_clipboard(&link))
}

/// Puts the link with its title (`Plan: https://…`) on the clipboard, for a chat.
#[tauri::command]
pub async fn share_copy_link_text(app: AppHandle, id: String) -> Result<bool, AppError> {
    let text = run(&app, move |s| s.share_link_text(&id)).await?;
    Ok(crate::native::capture::copy_to_clipboard(&text))
}

/// The QR code of a live link, for the window to draw. It holds the key: it is shown, never stored or logged.
#[tauri::command]
pub async fn share_qr(app: AppHandle, id: String) -> Result<ShareQr, AppError> {
    run(&app, move |s| s.share_qr(&id)).await
}

#[tauri::command]
pub async fn shares_enabled(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.shares_enabled()).await
}

#[tauri::command]
pub async fn shares_set_enabled(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.shares_set_enabled(enabled)).await
}
