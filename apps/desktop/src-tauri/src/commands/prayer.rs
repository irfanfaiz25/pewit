//! Commands for prayer times (Phase 20, D-168), and the thread that downloads them. Thin: what to ask for, when, and whether
//! an answer is right is in `services/prayer.rs` and `domain/prayer/`.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use super::{DataServices, run};
use crate::domain::error::AppError;
use crate::domain::prayer::Prayer;
use crate::domain::prayer::place::{self, PrayerPlace};
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::domain::prayer::view::PrayerState;
use crate::scheduler::Scheduler;
use crate::scheduler::debounce::{Debouncer, Next};
use crate::services::Services;

/// Sent to every window when the times, the choice or the download are different.
const PRAYER_CHANGED: &str = "prayer:changed";

/// How long a reason to look waits for others.
const QUIET: Duration = Duration::from_millis(200);
/// The wait after the database failed.
const PAUSE: Duration = Duration::from_secs(60);

/// Downloads the times. Managed by Tauri.
pub struct PrayerSync(Debouncer);

/// Starts its thread. While prayer times are off, or without a city, there is no request and no timer.
pub fn start_prayer_sync(app: &AppHandle, services: Arc<Services>) -> PrayerSync {
    let app = app.clone();
    PrayerSync(Debouncer::start(
        "prayer-times",
        QUIET,
        PAUSE,
        move || match services.prayer_step() {
            Ok(step) => {
                if step.changed {
                    prayer_changed(&app);
                }
                step.next.map_or(Next::Done, Next::After)
            }
            Err(error) => {
                eprintln!("could not look after the prayer times: {error}");
                Next::Again
            }
        },
    ))
}

/// Looks now whether there is something to download.
pub(crate) fn prayer_soon(app: &AppHandle) {
    if let Some(sync) = app.try_state::<PrayerSync>() {
        sync.0.poke();
    }
}

/// The Mac woke and had a moment to find its network: what failed before is tried again.
pub(crate) fn prayer_after_wake(app: &AppHandle) {
    app.state::<DataServices>().0.prayer_woke();
    prayer_soon(app);
    // Another day, maybe another place in the day.
    prayer_changed(app);
}

fn prayer_changed(app: &AppHandle) {
    let _ = app.emit(PRAYER_CHANGED, ());
    // The next message may be another one. The scheduler starts after the first download may have.
    if let Some(scheduler) = app.try_state::<Scheduler>() {
        scheduler.poke();
    }
}

#[tauri::command]
pub async fn prayer_get(app: AppHandle) -> Result<PrayerState, AppError> {
    run(&app, Services::prayer_state).await
}

/// Saves the choice. Picking a city is what makes the first request.
#[tauri::command]
pub async fn prayer_set(app: AppHandle, prefs: PrayerPrefs) -> Result<PrayerState, AppError> {
    if run(&app, move |s| s.prayer_prefs_set(prefs)).await? {
        prayer_soon(&app);
    }
    prayer_changed(&app);
    prayer_get(app).await
}

/// "Done" to the question about a prayer, or its mark in the tab taken back (D-177). Only for the prayer that is on now.
#[tauri::command]
pub async fn prayer_mark(
    app: AppHandle,
    prayer: Prayer,
    done: bool,
) -> Result<PrayerState, AppError> {
    run(&app, move |s| s.prayer_mark(prayer, done)).await?;
    prayer_changed(&app);
    prayer_get(app).await
}

/// "Later": asks again in ten minutes.
#[tauri::command]
pub async fn prayer_later(app: AppHandle, prayer: Prayer) -> Result<(), AppError> {
    run(&app, move |s| s.prayer_later(prayer)).await?;
    prayer_changed(&app);
    Ok(())
}

/// Rests the questions until a day (`YYYY-MM-DD`), or goes on now with none.
#[tauri::command]
pub async fn prayer_pause(app: AppHandle, until: Option<String>) -> Result<PrayerState, AppError> {
    run(&app, move |s| s.prayer_pause(until.as_deref())).await?;
    prayer_changed(&app);
    prayer_get(app).await
}

/// When Ramadan begins (`YYYY-MM-DD`), as the person says, and how many days it has: 29 or 30, or none for what fits (D-213).
#[tauri::command]
pub async fn prayer_ramadan(
    app: AppHandle,
    first: String,
    days: Option<u8>,
) -> Result<PrayerState, AppError> {
    run(&app, move |s| s.ramadan_set(&first, days)).await?;
    prayer_changed(&app);
    prayer_get(app).await
}

/// Every city there is to pick, from the list in the app.
#[tauri::command]
pub async fn prayer_places() -> Vec<PrayerPlace> {
    place::all().to_vec()
}

/// "Update times": asks for this year and the next again.
#[tauri::command]
pub async fn prayer_update(app: AppHandle) -> Result<PrayerState, AppError> {
    run(&app, Services::prayer_update).await?;
    prayer_soon(&app);
    prayer_get(app).await
}

/// "Try again" after a failure.
#[tauri::command]
pub async fn prayer_retry(app: AppHandle) -> Result<PrayerState, AppError> {
    app.state::<DataServices>().0.prayer_retry();
    prayer_soon(&app);
    prayer_get(app).await
}
