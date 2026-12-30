//! "Next up" (17E, D-121): the Calendars switch, the next events and the Join button. Read only.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_rs::TS;

use super::{DataServices, run};
use crate::domain::calendar::{self, CalendarEvent, HORIZON_MS};
use crate::domain::error::AppError;
use crate::native::calendar::{self as eventkit, CalendarAccess};
use crate::scheduler::Scheduler;
use crate::scheduler::debounce::{Debouncer, Next};

/// Sent to every window when macOS says that the calendar changed, or the switch was used.
const CALENDAR_CHANGED: &str = "calendar:changed";
/// macOS says so many times during one sync.
const QUIET: Duration = Duration::from_secs(2);

/// Waits for changes of the calendar. Managed by Tauri.
pub struct CalendarWatch(Debouncer);

/// Starts its thread. macOS is asked to tell about changes only while the switch is on.
pub fn start_calendar_watch(app: &AppHandle) -> CalendarWatch {
    let told = app.clone();
    let watch = CalendarWatch(Debouncer::start("calendar", QUIET, QUIET, move || {
        calendar_changed(&told);
        Next::Done
    }));
    if app
        .state::<DataServices>()
        .0
        .calendar_enabled_get()
        .unwrap_or(false)
    {
        follow(app);
    }
    watch
}

fn follow(app: &AppHandle) {
    let app = app.clone();
    eventkit::on_change(move || {
        if let Some(watch) = app.try_state::<CalendarWatch>() {
            watch.0.poke();
        }
    });
}

fn calendar_changed(app: &AppHandle) {
    app.state::<DataServices>().0.calendar_changed();
    let _ = app.emit(CALENDAR_CHANGED, ());
    if let Some(scheduler) = app.try_state::<Scheduler>() {
        scheduler.poke();
    }
}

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
            follow(&app);
        }
    } else {
        run(&app, |s| s.calendar_enabled_set(false)).await?;
        eventkit::stop_telling();
    }
    calendar_changed(&app);
    state(&app).await
}

/// The events to show now. Empty while the switch is off or the permission is missing. Nothing is kept.
#[tauri::command]
pub async fn calendar_next(app: AppHandle) -> Result<Vec<CalendarEvent>, AppError> {
    if !run(&app, |s| s.calendar_enabled_get()).await? {
        return Ok(Vec::new());
    }
    let now = now_ms();
    let events =
        tauri::async_runtime::spawn_blocking(move || eventkit::events(now, now + HORIZON_MS))
            .await
            .map_err(AppError::storage)?;
    run(&app, move |s| s.calendar_shown(&events, now)).await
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
