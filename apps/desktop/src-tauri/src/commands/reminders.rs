use tauri::AppHandle;

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{NewReminder, Reminder, ReminderPatch, ReminderTarget, SnoozePreset};

/// Open reminders, soonest first; only those about one todo, note or doc when `target` is given.
#[tauri::command]
pub async fn reminders_list(
    app: AppHandle,
    target: Option<ReminderTarget>,
) -> Result<Vec<Reminder>, AppError> {
    run(&app, move |s| s.reminders_list(target.as_ref())).await
}

#[tauri::command]
pub async fn reminders_create(app: AppHandle, new: NewReminder) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_create(new)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    Ok(reminder)
}

#[tauri::command]
pub async fn reminders_update(
    app: AppHandle,
    id: String,
    patch: ReminderPatch,
) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_update(&id, patch)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    Ok(reminder)
}

#[tauri::command]
pub async fn reminders_snooze(
    app: AppHandle,
    id: String,
    preset: SnoozePreset,
) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_snooze(&id, preset)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    Ok(reminder)
}

/// Marks it done. A repeating reminder moves to its next time and is returned; otherwise `null`.
#[tauri::command]
pub async fn reminders_done(app: AppHandle, id: String) -> Result<Option<Reminder>, AppError> {
    let done = id.clone();
    let next = run(&app, move |s| s.reminders_done(&id)).await?;
    changed(&app, Entity::Reminder, vec![done]);
    Ok(next)
}

#[tauri::command]
pub async fn reminders_delete(app: AppHandle, id: String) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_delete(&id)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    Ok(reminder)
}

#[tauri::command]
pub async fn reminders_restore(app: AppHandle, id: String) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_restore(&id)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    Ok(reminder)
}
