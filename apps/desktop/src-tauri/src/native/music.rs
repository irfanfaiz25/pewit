//! The music module (18E, D-143): what plays on this Mac, in the island. Off until the person turns it on in Settings.
//!
//! One thread follows the helper (`music_helper.rs`) and keeps the state here; the pages read it once and then hear
//! `music://changed`. Nothing is written to disk but the preferences, and nothing leaves the Mac. If anything here
//! fails, the module says it is unavailable and the rest of Pewit does not notice.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use super::island;
use super::music_helper::{Event, Helper, Stop, follow_with_retries};
use crate::commands::{DataServices, run};
use crate::domain::clock::{Clock, SystemClock};
use crate::domain::error::AppError;
use crate::domain::island::IslandKind;
use crate::domain::music::{Announcer, Feed, MusicAction, MusicPrefs, MusicState, MusicStatus};

/// Sent to every window with the new `MusicState`.
const CHANGED: &str = "music://changed";
/// A new track is said once it has settled: some players send the artist after the title.
const SETTLE: Duration = Duration::from_millis(900);

/// Managed by Tauri.
#[derive(Default)]
pub struct Music {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    prefs: MusicPrefs,
    status: MusicStatus,
    feed: Feed,
    announcer: Announcer,
    /// The track whose message waits for `SETTLE`.
    settling: Option<String>,
    /// The app that plays: its id and its name.
    source: (String, String),
    /// The running reader; a reader that is not this one has nothing to say.
    reader: Option<Arc<Stop>>,
}

impl Inner {
    fn state(&self) -> MusicState {
        MusicState {
            prefs: self.prefs,
            status: self.status,
            track: self.feed.track(&self.source.1, now_ms()),
        }
    }

    fn is_reader(&self, stop: &Arc<Stop>) -> bool {
        self.reader
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(current, stop))
    }
}

fn now_ms() -> i64 {
    SystemClock.now_ms()
}

fn lock(app: &AppHandle) -> Option<MutexGuard<'_, Inner>> {
    let music = app.try_state::<Music>()?;
    Some(
        music
            .inner()
            .inner
            .lock()
            .unwrap_or_else(PoisonError::into_inner),
    )
}

/// The name of the app with this id, as its file is called ("Dia"); empty when it is not found.
fn app_name(id: &str) -> String {
    let id = objc2_foundation::NSString::from_str(id);
    objc2_app_kit::NSWorkspace::sharedWorkspace()
        .URLForApplicationWithBundleIdentifier(&id)
        .and_then(|url| url.path())
        .and_then(|path| {
            std::path::Path::new(&path.to_string())
                .file_stem()
                .map(|name| name.to_string_lossy().into_owned())
        })
        .unwrap_or_default()
}

/// Reads the preferences and starts following when the module is on. Call once from `setup`.
pub fn start(app: &AppHandle) {
    let prefs = app
        .state::<DataServices>()
        .0
        .music_prefs_get()
        .unwrap_or_default();
    apply(app, prefs);
}

/// Ends the helper. Called when Pewit quits; if it is not (a crash), the helper ends by itself.
pub fn stop(app: &AppHandle) {
    if let Some(mut inner) = lock(app)
        && let Some(reader) = inner.reader.take()
    {
        reader.stop();
    }
}

/// Takes new preferences: turns the reader on or off when that changed (or tries again after it gave up).
fn apply(app: &AppHandle, prefs: MusicPrefs) -> MusicState {
    let Some(mut inner) = lock(app) else {
        return MusicState::default();
    };
    inner.prefs = prefs;
    if !prefs.enabled {
        if let Some(reader) = inner.reader.take() {
            reader.stop();
        }
        inner.status = MusicStatus::Off;
        inner.feed = Feed::default();
        inner.settling = None;
    } else if inner.reader.is_none() {
        begin(app, &mut inner);
    }
    let state = inner.state();
    drop(inner);
    let _ = app.emit(CHANGED, &state);
    state
}

fn begin(app: &AppHandle, inner: &mut Inner) {
    let Some(helper) = Helper::locate() else {
        eprintln!("music: the helper is missing from this copy of Pewit");
        inner.status = MusicStatus::Unavailable;
        return;
    };
    let reader = Arc::new(Stop::default());
    let (handle, stop) = (app.clone(), Arc::clone(&reader));
    let spawned = std::thread::Builder::new()
        .name("pewit-music".into())
        .spawn(move || {
            follow_with_retries(&helper, &stop, |event| hear(&handle, &stop, event));
        });
    match spawned {
        Ok(_) => {
            inner.status = MusicStatus::Starting;
            inner.reader = Some(reader);
        }
        Err(error) => {
            eprintln!("music: could not start the reader: {error}");
            inner.status = MusicStatus::Unavailable;
        }
    }
}

/// The reader says something. Runs on its thread.
fn hear(app: &AppHandle, reader: &Arc<Stop>, event: Event) {
    let Some(mut inner) = lock(app) else { return };
    // Turned off (or off and on) while this was on its way.
    if !inner.is_reader(reader) {
        return;
    }
    let now = now_ms();
    match event {
        Event::Listening => {
            inner.status = MusicStatus::On;
            inner.announcer.restart(now);
        }
        // What played stays on show for the short time until it is read again.
        Event::Waiting => inner.status = MusicStatus::Starting,
        Event::GaveUp => {
            inner.status = MusicStatus::Unavailable;
            inner.feed = Feed::default();
            inner.reader = None;
        }
        Event::Line(line) => {
            if !inner.feed.apply(&line, now) {
                return;
            }
            let id = inner.feed.source_id().unwrap_or_default().to_owned();
            if id != inner.source.0 {
                let name = app_name(&id);
                inner.source = (id, name);
            }
        }
    }
    let state = inner.state();
    let settle = state
        .track
        .as_ref()
        .filter(|track| track.playing && inner.settling.as_ref() != Some(&track.id))
        .map(|track| track.id.clone());
    if let Some(id) = &settle {
        inner.settling = Some(id.clone());
    }
    drop(inner);
    let _ = app.emit(CHANGED, &state);
    if let Some(id) = settle {
        announce_later(app, id);
    }
}

/// Says the track in the island if it is still the one that plays after `SETTLE`.
fn announce_later(app: &AppHandle, id: String) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pewit-music-say".into())
        .spawn(move || {
            std::thread::sleep(SETTLE);
            let Some(mut inner) = lock(&app) else { return };
            if inner.settling.as_ref() == Some(&id) {
                inner.settling = None;
            }
            let Some(track) = inner.state().track.filter(|track| track.id == id) else {
                return;
            };
            // Asked even when messages are off, so turning them on does not say an old track.
            let wanted = inner.announcer.wants(&track, now_ms());
            let say = wanted && inner.prefs.announce;
            drop(inner);
            if say {
                island::post(&app, IslandKind::Track, &track.title, &track.artist, None);
            }
        });
    if let Err(error) = spawned {
        eprintln!("music: could not time a message: {error}");
    }
}

#[tauri::command]
pub fn music_get(app: AppHandle) -> MusicState {
    lock(&app).map_or_else(MusicState::default, |inner| inner.state())
}

/// Saves the preferences and applies them. Asking for "on" again after the reader gave up tries once more.
#[tauri::command]
pub async fn music_set(app: AppHandle, prefs: MusicPrefs) -> Result<MusicState, AppError> {
    run(&app, move |s| s.music_prefs_set(prefs)).await?;
    Ok(apply(&app, prefs))
}

/// The artwork named `id` as a `data:` address; null when another track plays by now.
#[tauri::command]
pub fn music_art(app: AppHandle, id: String) -> Option<String> {
    let inner = lock(&app)?;
    let track = inner.feed.track("", now_ms())?;
    (track.art_id.as_deref() == Some(id.as_str()))
        .then(|| inner.feed.art_url())
        .flatten()
}

/// Presses a button of the player. `false` when it did not take it (or nothing plays any more).
#[tauri::command]
pub async fn music_act(app: AppHandle, action: MusicAction) -> bool {
    tauri::async_runtime::spawn_blocking(move || act(&app, action))
        .await
        .unwrap_or(false)
}

fn act(app: &AppHandle, action: MusicAction) -> bool {
    let Some((command, target)) = lock(app).and_then(|inner| {
        inner.reader.as_ref()?;
        inner.feed.track("", now_ms())?;
        let target = match action {
            MusicAction::Seek { ms } => inner.feed.seek_target(ms),
            _ => 0,
        };
        Some((inner.feed.command(action)?, target))
    }) else {
        return false;
    };
    let Some(helper) = Helper::locate() else {
        return false;
    };
    if !matches!(action, MusicAction::Seek { .. }) {
        return helper.send(command);
    }
    if !helper.seek(target) {
        return false;
    }
    if let Some(mut inner) = lock(app) {
        inner.feed.seeked(target, now_ms());
        let state = inner.state();
        drop(inner);
        let _ = app.emit(CHANGED, &state);
    }
    true
}
