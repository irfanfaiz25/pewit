use tauri::{AppHandle, Manager};

use super::{changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{
    NewReminder, Reminder, ReminderLine, ReminderPatch, ReminderTarget, SnoozePreset,
};
use crate::scheduler::Scheduler;

/// Makes the scheduler look again: a change may have moved the next reminder.
fn rearm(app: &AppHandle) {
    app.state::<Scheduler>().poke();
}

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
    rearm(&app);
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
    rearm(&app);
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
    rearm(&app);
    Ok(reminder)
}

/// Marks it done. A repeating reminder moves to its next time and is returned; otherwise `null`.
#[tauri::command]
pub async fn reminders_done(app: AppHandle, id: String) -> Result<Option<Reminder>, AppError> {
    let done = id.clone();
    let next = run(&app, move |s| s.reminders_done(&id)).await?;
    changed(&app, Entity::Reminder, vec![done]);
    rearm(&app);
    Ok(next)
}

#[tauri::command]
pub async fn reminders_delete(app: AppHandle, id: String) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_delete(&id)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    rearm(&app);
    Ok(reminder)
}

#[tauri::command]
pub async fn reminders_restore(app: AppHandle, id: String) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_restore(&id)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    rearm(&app);
    Ok(reminder)
}

/// Reads a quick-add line as a reminder, without saving anything (for the live preview).
#[tauri::command]
pub async fn reminders_parse(app: AppHandle, text: String) -> Result<ReminderLine, AppError> {
    run(&app, move |s| s.reminders_parse(&text)).await
}

/// "remind me to call vendor tomorrow 9am" as a standalone reminder.
#[tauri::command]
pub async fn reminders_quick_add(app: AppHandle, text: String) -> Result<Reminder, AppError> {
    let reminder = run(&app, move |s| s.reminders_quick_add(&text)).await?;
    changed(&app, Entity::Reminder, vec![reminder.id.clone()]);
    rearm(&app);
    Ok(reminder)
}
