//! The island (D-073): one queue for every short message, shown where the notch is.
//!
//! When the notch panel exists, its page draws the island (it grows the panel's own shape, so no
//! window and no memory is added) and says when a message is done. Without it (the sticky panel
//! alone) `island_panel.rs` draws it natively and this file times it. The rules (order, how long,
//! island or notification) are pure, in `domain/island.rs`.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock, PoisonError};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::commands::{DataServices, run};
use crate::domain::error::AppError;
use crate::domain::findings::news::News;
use crate::domain::island::{IslandKind, IslandMessage, IslandQueue, one_line, shows_in_island};
use crate::domain::mascot::MascotMode;
use crate::domain::prayer::ask::PrayerAsk;
use crate::domain::prayer::meeting::IslandMeeting;
use crate::domain::prayer::remind::IslandPrayer;

use super::island_panel::{self, Frame};
use super::notch::NotchLayoutState;
use super::{main_window, panels, screen_watch, sticky};

/// The notch panel's label and the event its page draws a message from.
const NOTCH: &str = "notch";
const SHOW_EVENT: &str = "island://show";
/// Tells a panel to show the findings that are ready to check.
const READY_EVENT: &str = "findings://ready";
const TITLE_MAX: usize = 40;
const DETAIL_MAX: usize = 70;
/// After the pointer leaves the native island, it stays this much longer.
const HOVER_GRACE: Duration = Duration::from_millis(1500);
/// The notch page says when a message is done; if it never does (it reloaded), this ends it.
const PAGE_GRACE_MS: u64 = 60_000;

#[derive(Default)]
pub struct IslandState {
    queue: Mutex<IslandQueue>,
    next_id: AtomicU64,
    /// The notch page listens; before that, its messages wait.
    page_ready: AtomicBool,
    /// The native island is out. Kept apart from "is there a notch panel": the panel can be made while a message is
    /// on show, and then nobody would take the native island away.
    native_out: AtomicBool,
}

impl IslandState {
    /// The native island draws the message on show.
    fn native_comes_out(&self) {
        self.native_out.store(true, Ordering::SeqCst);
    }

    /// Something else is on show now, or nothing: whether the native island was out and has to go. Says so once.
    fn native_goes(&self) -> bool {
        self.native_out.swap(false, Ordering::SeqCst)
    }
}

/// For the native view's callbacks, which have no handle of their own.
static APP: OnceLock<AppHandle> = OnceLock::new();
static HOVERING: AtomicBool = AtomicBool::new(false);
/// Counts the native island's timers; only the latest may end its message, so an early timer
/// does not cut short the wait that leaving it started.
static NATIVE_TIMER: AtomicU64 = AtomicU64::new(0);

/// Keeps the handle for the native island. Call once from `setup`.
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn state(app: &AppHandle) -> Option<tauri::State<'_, IslandState>> {
    app.try_state::<IslandState>()
}

fn alerts_on(app: &AppHandle) -> bool {
    app.try_state::<DataServices>()
        .and_then(|services| services.0.island_alerts_get().ok())
        .unwrap_or(true)
}

fn has_notch_panel(app: &AppHandle) -> bool {
    app.get_webview_window(NOTCH).is_some()
}

/// Shows a message in the island, or returns `false` when it does not go there (the setting is
/// off for alerts, or nobody can see the screen). The caller then sends a notification.
pub fn post(
    app: &AppHandle,
    kind: IslandKind,
    title: &str,
    detail: &str,
    reminder_id: Option<String>,
) -> bool {
    queue_message(app, kind, title, detail, About::reminder(reminder_id))
}

/// "Saved" for a new finding (D-155), with what Undo needs.
pub fn post_finding(app: &AppHandle, title: &str, detail: &str, id: String) -> bool {
    let about = About {
        finding: Some(id),
        ..About::default()
    };
    queue_message(app, IslandKind::Finding, title, detail, about)
}

/// Developers answered findings (D-164, D-187). A click opens the Space of the first one.
pub fn post_answered(app: &AppHandle, news: &News) -> bool {
    let kind = if news.wrote {
        IslandKind::FindingsAnswered
    } else {
        IslandKind::FindingsReady
    };
    let about = About {
        finding: Some(news.first.clone()),
        ..About::default()
    };
    queue_message(app, kind, &news.title, &news.detail, about)
}

/// A prayer is near or has begun (D-169).
pub fn post_prayer(app: &AppHandle, title: &str, detail: &str, prayer: IslandPrayer) -> bool {
    let about = About {
        prayer: Some(prayer),
        ..About::default()
    };
    queue_message(app, IslandKind::Prayer, title, detail, about)
}

/// Whether a prayer was prayed (D-177).
pub fn post_prayer_ask(
    app: &AppHandle,
    title: &str,
    detail: &str,
    ask: PrayerAsk,
    later: bool,
) -> bool {
    let about = About {
        ask: Some(ask),
        later,
        ..About::default()
    };
    queue_message(app, IslandKind::PrayerAsk, title, detail, about)
}

/// A meeting that starts soon falls over a prayer (D-178).
pub fn post_prayer_meeting(
    app: &AppHandle,
    title: &str,
    detail: &str,
    meeting: IslandMeeting,
) -> bool {
    let about = About {
        meeting: Some(meeting),
        ..About::default()
    };
    queue_message(app, IslandKind::PrayerMeeting, title, detail, about)
}

/// Whether Ramadan begins on this day, `YYYY-MM-DD` (D-205).
pub fn post_ramadan(app: &AppHandle, title: &str, detail: &str, first: String) -> bool {
    let about = About {
        ramadan: Some(first),
        ..About::default()
    };
    queue_message(app, IslandKind::Ramadan, title, detail, about)
}

/// What a message is about, for its buttons and its mark.
#[derive(Default)]
struct About {
    reminder: Option<String>,
    agent: Option<String>,
    finding: Option<String>,
    prayer: Option<IslandPrayer>,
    ask: Option<PrayerAsk>,
    meeting: Option<IslandMeeting>,
    ramadan: Option<String>,
    later: bool,
}

impl About {
    fn reminder(reminder: Option<String>) -> Self {
        Self {
            reminder,
            ..Self::default()
        }
    }
}

fn queue_message(
    app: &AppHandle,
    kind: IslandKind,
    title: &str,
    detail: &str,
    about: About,
) -> bool {
    let title = one_line(title, TITLE_MAX);
    if title.is_empty() || !shows_in_island(kind, alerts_on(app), screen_watch::screen()) {
        return false;
    }
    let Some(island) = state(app) else {
        return false;
    };
    let message = IslandMessage {
        id: island.next_id.fetch_add(1, Ordering::SeqCst) + 1,
        kind,
        title,
        detail: one_line(detail, DETAIL_MAX),
        reminder_id: about.reminder,
        finding_id: about.finding,
        prayer: about.prayer,
        ask: about.ask,
        meeting: about.meeting,
        ramadan: about.ramadan,
        later: about.later,
        agent: about.agent.map(|name| one_line(&name, TITLE_MAX)),
        stay_ms: kind.stay_ms(),
    };
    let now = island
        .queue
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push(message);
    if let Some(message) = now {
        present(app, message);
    }
    true
}

/// Puts a message on the screen: in the notch page when there is one, natively otherwise.
fn present(app: &AppHandle, message: IslandMessage) {
    let id = message.id;
    if has_notch_panel(app) {
        take_native_away(app);
        let ready = state(app).is_some_and(|island| island.page_ready.load(Ordering::SeqCst));
        if ready {
            let _ = app.emit_to(NOTCH, SHOW_EVENT, &message);
            // The panel never takes the focus, so VoiceOver hears the message from here.
            // Not a new track: it would talk over the music it is about.
            if message.kind != IslandKind::Track {
                let spoken = spoken(&message);
                let _ = app.run_on_main_thread(move || island_panel::announce(&spoken));
            }
        }
        finish_after(
            app,
            id,
            Duration::from_millis(u64::from(message.stay_ms) + PAGE_GRACE_MS),
            false,
        );
        return;
    }
    let Some((from, to)) = native_shapes(app) else {
        finish(app, id);
        return;
    };
    if let Some(island) = state(app) {
        island.native_comes_out();
    }
    HOVERING.store(false, Ordering::SeqCst);
    let stay = Duration::from_millis(u64::from(message.stay_ms));
    let _ = app.run_on_main_thread(move || island_panel::show(&message, from, to));
    finish_after(app, id, stay, true);
}

/// What VoiceOver says for a message.
fn spoken(message: &IslandMessage) -> String {
    if message.detail.is_empty() {
        message.title.clone()
    } else {
        format!("{}. {}", message.title, message.detail)
    }
}

/// The notch outline and the island, in AppKit points. Main thread for the screen's height, so
/// this asks for it there and waits a moment.
fn native_shapes(app: &AppHandle) -> Option<(Frame, Frame)> {
    let layout = app.try_state::<NotchLayoutState>()?.current()?;
    let shapes = |height| island_panel::shapes(layout.collapsed, layout.island, layout.ear, height);
    if let Some(mtm) = objc2::MainThreadMarker::new() {
        return island_panel::primary_height(mtm).map(shapes);
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    let asked = app.run_on_main_thread(move || {
        let height = objc2::MainThreadMarker::new().and_then(island_panel::primary_height);
        let _ = sender.send(height);
    });
    asked.ok()?;
    let height = receiver.recv_timeout(Duration::from_secs(1)).ok()??;
    Some(shapes(height))
}

/// Ends message `id` after `wait`, unless it is already over. A native island under the pointer
/// stays; leaving it starts a short wait again.
fn finish_after(app: &AppHandle, id: u64, wait: Duration, native: bool) {
    let handle = app.clone();
    let timer = if native {
        NATIVE_TIMER.fetch_add(1, Ordering::SeqCst) + 1
    } else {
        0
    };
    let spawned = std::thread::Builder::new()
        .name("pewit-island".into())
        .spawn(move || {
            std::thread::sleep(wait);
            if native
                && (HOVERING.load(Ordering::SeqCst) || NATIVE_TIMER.load(Ordering::SeqCst) != timer)
            {
                return;
            }
            finish(&handle, id);
        });
    if let Err(error) = spawned {
        eprintln!("island: could not time a message: {error}");
    }
}

/// Message `id` is done: the next one shows, or the island goes back into the notch. A stale id
/// changes nothing.
pub fn finish(app: &AppHandle, id: u64) {
    let Some(island) = state(app) else { return };
    let mut queue = island.queue.lock().unwrap_or_else(PoisonError::into_inner);
    let was_showing = queue.showing().map(|message| message.id) == Some(id);
    let next = queue.finish(id);
    drop(queue);
    if !was_showing {
        return;
    }
    match next {
        Some(message) => present(app, message),
        None => take_native_away(app),
    }
}

/// Shrinks the native island back into the notch, if it is out.
fn take_native_away(app: &AppHandle) {
    if !state(app).is_some_and(|island| island.native_goes()) {
        return;
    }
    if let Some((into, _)) = native_shapes(app) {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || island_panel::hide(&handle, into));
    }
}

fn showing(app: &AppHandle) -> Option<IslandMessage> {
    state(app)?
        .queue
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .showing()
        .cloned()
}

/// What a click on a message opens: the panel for a reminder or a check-in (they wait there),
/// Settings for an update.
fn open_for(app: &AppHandle, message: &IslandMessage) {
    match message.kind {
        IslandKind::Copied => {}
        IslandKind::Update | IslandKind::UpdateAsk | IslandKind::Agent => {
            main_window::open(app);
        }
        IslandKind::Stopped => main_window::open_at(app, Some("about")),
        IslandKind::FindingsReady | IslandKind::FindingsAnswered => {
            show_answered(app, message.finding_id.as_deref());
        }
        IslandKind::Finding
        | IslandKind::Reminder
        | IslandKind::Checkin
        | IslandKind::AgentStarted
        | IslandKind::AgentFinished
        | IslandKind::Timer
        | IslandKind::Prayer
        | IslandKind::PrayerAsk
        | IslandKind::PrayerMeeting
        | IslandKind::Ramadan
        | IslandKind::Track => {
            if app.get_webview_window(sticky::LABEL).is_some() {
                sticky::reopen(app);
            } else {
                panels::reopen(app);
            }
        }
    }
}

/// Opens the panel on the findings developers answered.
fn show_answered(app: &AppHandle, finding: Option<&str>) {
    open_panel(app, READY_EVENT, finding);
}

/// Opens the panel there is, and tells its page with `event` what to show in it.
pub fn open_panel(app: &AppHandle, event: &str, what: impl serde::Serialize + Clone) {
    if app.get_webview_window(sticky::LABEL).is_some() {
        sticky::reopen(app);
        let _ = app.emit_to(sticky::LABEL, event, what);
    } else {
        panels::reopen(app);
        let _ = app.emit_to(NOTCH, event, what);
    }
}

/// A click on the native island (main thread).
pub fn native_clicked() {
    let Some(app) = APP.get().cloned() else {
        return;
    };
    let Some(message) = showing(&app) else { return };
    // Off the main thread: opening the panel and finishing both post work back to it.
    std::thread::spawn(move || {
        open_for(&app, &message);
        finish(&app, message.id);
    });
}

/// A click on a notification about a finding (main thread).
pub fn notice_clicked(finding: String) {
    let Some(app) = APP.get().cloned() else {
        return;
    };
    // Off the main thread, like the click above.
    std::thread::spawn(move || show_answered(&app, Some(&finding)));
}

/// The pointer entered or left the native island (main thread).
pub fn native_hover(inside: bool) {
    HOVERING.store(inside, Ordering::SeqCst);
    if inside {
        return;
    }
    let Some(app) = APP.get() else { return };
    if let Some(message) = showing(app) {
        finish_after(app, message.id, HOVER_GRACE, true);
    }
}

/// A notice from a page (a scan copied text). The words are already translated.
/// Async, so it never runs on the main thread, which drawing the native island waits for.
#[tauri::command]
pub async fn island_show(app: AppHandle, title: String, detail: String) {
    post(&app, IslandKind::Copied, &title, &detail, None);
}

/// The notch page listens now; returns the message it should be showing, if any.
#[tauri::command]
pub fn island_ready(app: AppHandle) -> Option<IslandMessage> {
    let island = state(&app)?;
    island.page_ready.store(true, Ordering::SeqCst);
    showing(&app)
}

/// The notch page is done with message `id` (its time is up, it was clicked or acted on).
#[tauri::command]
pub fn island_finished(app: AppHandle, id: u64) {
    finish(&app, id);
}

/// "Show alerts in the notch".
#[tauri::command]
pub async fn island_alerts_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.island_alerts_get()).await
}

/// "Show status in the closed notch" (D-107).
#[tauri::command]
pub async fn island_status_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.island_status_get()).await
}

/// Saves the setting and tells the notch, which widens or narrows at once.
#[tauri::command]
pub async fn island_status_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.island_status_set(enabled)).await?;
    let _ = app.emit_to(NOTCH, "island://status", enabled);
    Ok(())
}

/// How lively the lapwing on the island is (D-125).
#[tauri::command]
pub async fn island_mascot_get(app: AppHandle) -> Result<MascotMode, AppError> {
    run(&app, |s| s.island_mascot_get()).await
}

/// Saves it and tells the notch, which shows, hides or calms the bird at once.
#[tauri::command]
pub async fn island_mascot_set(app: AppHandle, mode: MascotMode) -> Result<(), AppError> {
    run(&app, move |s| s.island_mascot_set(mode)).await?;
    let _ = app.emit_to(NOTCH, "island://mascot", mode);
    Ok(())
}

/// "Show me" in Settings (D-127): the notch plays every motion of the bird once, so the person need not wait for one.
#[tauri::command]
pub fn island_mascot_preview(app: AppHandle) {
    let _ = app.emit_to(NOTCH, "island://mascot-preview", ());
}

pub fn low_power() -> bool {
    objc2_foundation::NSProcessInfo::processInfo().isLowPowerModeEnabled()
}

/// Whether the bird should hold still now: the screen is locked, asleep or Pewit is hidden, or Low Power Mode is on.
#[tauri::command]
pub fn island_mascot_quiet() -> bool {
    crate::domain::mascot::quiet(screen_watch::screen().visible(), low_power())
}

/// An agent started, or every agent finished (D-125, D-129): a short message in the island, already translated. It follows
/// "Show alerts in the notch" like any other alert.
#[tauri::command]
pub async fn island_activity(
    app: AppHandle,
    finished: bool,
    title: String,
    detail: String,
    agent: Option<String>,
) {
    let kind = if finished {
        IslandKind::AgentFinished
    } else {
        IslandKind::AgentStarted
    };
    let about = About {
        agent,
        ..About::default()
    };
    queue_message(&app, kind, &title, &detail, about);
}

#[tauri::command]
pub async fn island_alerts_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.island_alerts_set(enabled)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_native_island_is_taken_away_once_whoever_draws_next() {
        let island = IslandState::default();
        assert!(!island.native_goes(), "it was never out");
        island.native_comes_out();
        // A second message in the same island.
        island.native_comes_out();
        assert!(island.native_goes());
        assert!(!island.native_goes());
    }
}
