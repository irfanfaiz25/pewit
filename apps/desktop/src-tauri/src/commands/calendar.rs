//! "Next up" (17E, D-121): the Calendars switch, the next events and the Join button. Read only.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::AppHandle;
use ts_rs::TS;

use super::run;
use crate::domain::calendar::{self, CalendarEvent, HORIZON_MS};
use crate::domain::error::AppError;
use crate::native::calendar::{self as eventkit, CalendarAccess};

/// The switch and the system permission, side by side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CalendarState {
    pub enabled: bool,
    pub access: CalendarAccess,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

async fn state(app: &AppHandle) -> Result<CalendarState, AppError> {
    let enabled = run(app, |s| s.calendar_enabled_get()).await?;
    Ok(CalendarState {
        enabled,
        access: eventkit::access(),
    })
}

#[tauri::command]
pub async fn calendar_state(app: AppHandle) -> Result<CalendarState, AppError> {
    state(&app).await
}

/// Turns "Next up" on or off. Turning it on asks macOS for the Calendars permission (a dialog the first time);
/// if the answer is no, the switch stays off and the state says why.
#[tauri::command]
pub async fn calendar_enabled_set(
    app: AppHandle,
    enabled: bool,
) -> Result<CalendarState, AppError> {
    if enabled {
        let access = tauri::async_runtime::spawn_blocking(eventkit::request_access)
            .await
            .map_err(AppError::storage)?;
        if access == CalendarAccess::Granted {
            run(&app, |s| s.calendar_enabled_set(true)).await?;
        }
    } else {
        run(&app, |s| s.calendar_enabled_set(false)).await?;
    }
    state(&app).await
}

/// The events to show now. Empty while the switch is off or the permission is missing. Nothing is kept.
#[tauri::command]
pub async fn calendar_next(app: AppHandle) -> Result<Vec<CalendarEvent>, AppError> {
    if !run(&app, |s| s.calendar_enabled_get()).await? {
        return Ok(Vec::new());
    }
    tauri::async_runtime::spawn_blocking(|| {
        let now = now_ms();
        calendar::next_up(&eventkit::events(now, now + HORIZON_MS), now)
    })
    .await
    .map_err(AppError::storage)
}

/// Opens the meeting link of an event, if it has one of a known video-call host. The page sends only the
/// event's id: the link is read again here and checked, never taken from the page.
#[tauri::command]
pub async fn calendar_join(app: AppHandle, id: String) -> Result<bool, AppError> {
    if !run(&app, |s| s.calendar_enabled_get()).await? {
        return Ok(false);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let now = now_ms();
        let link = eventkit::events(now, now + HORIZON_MS)
            .into_iter()
            .find(|event| event.id == id)
            .and_then(|event| calendar::join_link(&event.texts));
        link.is_some_and(|url| eventkit::open_link(&url))
    })
    .await
    .map_err(AppError::storage)
}
