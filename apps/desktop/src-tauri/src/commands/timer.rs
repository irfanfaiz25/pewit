use tauri::{AppHandle, Emitter, Manager};

use super::run;
use crate::domain::error::AppError;
use crate::domain::timer::{Timer, TimerAction};
use crate::scheduler::Scheduler;

/// Sent to every window when the timer changes (the payload is the timer, or null).
pub(crate) const TIMER_CHANGED: &str = "timer:changed";

#[tauri::command]
pub async fn timer_get(app: AppHandle) -> Result<Option<Timer>, AppError> {
    run(&app, |s| s.timer_get()).await
}

#[tauri::command]
pub async fn timer_act(app: AppHandle, action: TimerAction) -> Result<Option<Timer>, AppError> {
    let timer = run(&app, move |s| s.timer_act(action)).await?;
    let _ = app.emit(TIMER_CHANGED, &timer);
    // The end may have moved.
    app.state::<Scheduler>().poke();
    Ok(timer)
}
