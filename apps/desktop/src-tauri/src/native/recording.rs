//! Recording a part of the screen for a finding (D-204, D-214): choose it, record it, stop.
//!
//! Every display gets a clear panel to choose on. The one that was chosen on stays while it records, with a frame around the
//! area, and lets every click through; a small bar beside it has the seconds, Discard and Stop. The notch has them too. None
//! of these is in the recording. Esc cancels only while choosing: after that it belongs to the app under test.

#![allow(unsafe_code)] // The list of displays is a C API.

use std::sync::mpsc;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSWindowCollectionBehavior};
use objc2_core_graphics::{CGDisplayBounds, CGError, CGGetActiveDisplayList};
use serde::Serialize;
use tauri::async_runtime::{Sender, channel, spawn_blocking};
use tauri::{AppHandle, Emitter, Manager, Window};
use tauri_nspanel::{ManagerExt, PanelLevel};
use ts_rs::TS;

use super::capture::{self, CaptureError, Draft, Turn};
use super::finding_card::{build, on_main, take_down};
use super::movie::{self, Movie};
use super::recorder::Recorder;
use super::taking::Hint;
use crate::app_state::AppState;
use crate::domain::findings::recording::MAX_MS;
use crate::domain::findings::recording::area::{self, Area};
use crate::domain::placement::{Placement, ScreenRect};

const PREFIX: &str = "record-";
const BAR: &str = "record-bar";
/// Above the open notch (`notch.rs`, 26) and the viewer.
const LEVEL: i32 = 28;
/// Pewit itself is not recorded, whatever it shows meanwhile (a message, a card), but for its ordinary windows up to this
/// level that are open when it starts: they may be what the finding is about.
const RECORDED_UP_TO: isize = 3;
/// Every page that shows a recording hears what became of it.
const STATE_EVENT: &str = "record://state";
/// Tells the panels to choose on that an area was started on another display.
const ELSEWHERE_EVENT: &str = "record://elsewhere";

/// The recording that runs now, for the notch and the bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RecordingNow {
    /// How long it has been running.
    pub ms: u32,
    pub max_ms: u32,
    /// It has stopped, and its file is being made.
    pub finishing: bool,
}

/// What a panel to choose on starts with.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RecordingStart {
    /// What the keyboard starts with; only one display has it. Nothing is chosen yet.
    pub suggested: Option<Area>,
    /// The windows on this display from the front to the back: a click chooses one.
    pub windows: Vec<Area>,
    pub max_ms: u32,
    /// The part of this display where the hint about the keys stands (`taking.rs`); nothing goes there.
    pub hint: Option<Area>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum End {
    Keep(Instant),
    Discard,
}

#[derive(Debug, Clone, Copy)]
struct Display {
    id: u32,
    bounds: ScreenRect,
    suggested: Option<Area>,
}

impl Display {
    fn label(self) -> String {
        format!("{PREFIX}{}", self.id)
    }
}

#[derive(Default)]
enum Phase {
    #[default]
    None,
    Choosing {
        displays: Vec<Display>,
        windows: Vec<Placement>,
        chosen: Sender<Option<(Display, Area)>>,
    },
    /// macOS was asked to begin, and may ask the person something first.
    Starting {
        end: mpsc::Sender<End>,
    },
    Running {
        since: Instant,
        end: mpsc::Sender<End>,
    },
    Finishing {
        ms: u32,
    },
}

#[derive(Default)]
pub struct Recordings(Mutex<Phase>);

impl Recordings {
    fn lock(&self) -> MutexGuard<'_, Phase> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn set(&self, phase: Phase) {
        *self.lock() = phase;
    }

    fn now(&self) -> Option<RecordingNow> {
        let (ms, finishing) = match &*self.lock() {
            Phase::Running { since, .. } => (since.elapsed().as_millis(), false),
            Phase::Finishing { ms } => (u128::from(*ms), true),
            _ => return None,
        };
        Some(RecordingNow {
            ms: u32::try_from(ms).unwrap_or(MAX_MS).min(MAX_MS),
            max_ms: MAX_MS,
            finishing,
        })
    }

    /// Asks a recording to end. Twice is once. Before it runs there is nothing to keep.
    fn end(&self, how: End) -> bool {
        match &*self.lock() {
            Phase::Starting { end } => {
                let _ = end.send(End::Discard);
                true
            }
            Phase::Running { end, .. } => {
                let _ = end.send(how);
                true
            }
            _ => false,
        }
    }

    /// Nobody sees the screen any more: what runs is kept, and what would start by itself does not.
    fn unseen(&self) {
        if !self.end(End::Keep(Instant::now())) {
            self.choose(None);
        }
    }

    /// It is past choosing.
    fn has_begun(&self) -> bool {
        !matches!(&*self.lock(), Phase::None | Phase::Choosing { .. })
    }

    fn choose(&self, chosen: Option<(u32, Area)>) {
        if let Phase::Choosing {
            displays,
            chosen: answer,
            ..
        } = &*self.lock()
        {
            let picked = chosen.and_then(|(id, area)| {
                let display = displays.iter().find(|one| one.id == id)?;
                let area = area.on(display.bounds.width, display.bounds.height)?;
                Some((*display, area))
            });
            // An area that is none is no answer.
            if chosen.is_none() || picked.is_some() {
                let _ = answer.try_send(picked);
            }
        }
    }
}

fn tell(app: &AppHandle) {
    let _ = app.emit(STATE_EVENT, app.state::<Recordings>().now());
}

fn displays() -> Vec<Display> {
    let mut ids = [0; 16];
    let mut count = 0;
    // SAFETY: the list has room for as many as it says.
    let found = unsafe { CGGetActiveDisplayList(16, ids.as_mut_ptr(), &raw mut count) };
    if found != CGError::Success {
        return Vec::new();
    }
    ids.into_iter()
        .take(count as usize)
        .map(|id| {
            let bounds = CGDisplayBounds(id);
            Display {
                id,
                bounds: ScreenRect {
                    x: bounds.origin.x,
                    y: bounds.origin.y,
                    width: bounds.size.width,
                    height: bounds.size.height,
                },
                suggested: None,
            }
        })
        .collect()
}

/// The displays, with a suggestion on the one where the window in front is, or else the pointer.
fn with_suggestion(
    mut displays: Vec<Display>,
    front: Option<Placement>,
    pointer: (f64, f64),
) -> Vec<Display> {
    let (x, y) = front.map_or(pointer, |window| {
        (
            window.x + window.width / 2.0,
            window.y + window.height / 2.0,
        )
    });
    let at = displays
        .iter()
        .position(|one| {
            let screen = one.bounds;
            (screen.x..screen.x + screen.width).contains(&x)
                && (screen.y..screen.y + screen.height).contains(&y)
        })
        .unwrap_or_default();
    if let Some(display) = displays.get_mut(at) {
        display.suggested = Some(Area::first(front, display.bounds));
    }
    displays
}

fn frame_of(bounds: ScreenRect) -> Placement {
    Placement {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
    }
}

/// Makes a panel of a recording, not shown yet. On the main thread.
fn make(app: &AppHandle, label: &str, view: &str, frame: Placement) {
    let page = format!("index.html?w=record&view={view}");
    build(app, label, page, frame, PanelLevel::Custom(LEVEL));
    if let Ok(panel) = app.get_webview_panel(label) {
        // The card has a shadow; around these there is nothing.
        panel.set_has_shadow(false);
        // It stays with the display, also when another desktop comes.
        panel.set_collection_behavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
    }
}

/// Takes down the panels of a recording but `keep`. On the main thread.
fn clear(app: &AppHandle, keep: &[&str]) {
    for label in app.webview_windows().into_keys() {
        if label.starts_with(PREFIX) && !keep.contains(&label.as_str()) {
            take_down(app, &label);
        }
    }
}

/// The windows of Pewit that are recorded like those of any other app. On the main thread.
fn ordinary_windows() -> Vec<u32> {
    let Some(main) = MainThreadMarker::new() else {
        return Vec::new();
    };
    NSApplication::sharedApplication(main)
        .windows()
        .iter()
        .filter(|window| window.level() <= RECORDED_UP_TO)
        .filter_map(|window| u32::try_from(window.windowNumber()).ok())
        .collect()
}

/// Lets the person choose a part of the screen. `None`: they did not want to.
async fn choose(app: &AppHandle, front: Option<Placement>) -> Option<(Display, Area)> {
    let (chosen, mut answer) = channel(1);
    let start = app.clone();
    on_main(app, move |app| {
        let found = with_suggestion(displays(), front, super::finding_card::pointer(app));
        if found.is_empty() {
            let _ = chosen.try_send(None);
            return;
        }
        start.state::<Recordings>().set(Phase::Choosing {
            displays: found.clone(),
            windows: super::front::window_places(),
            chosen,
        });
        for display in &found {
            make(app, &display.label(), "choose", frame_of(display.bounds));
        }
        // Ready for when it starts; its page takes a moment.
        let bounds = found[0].bounds;
        let bar = area::bar(
            Area {
                x: 0.0,
                y: 0.0,
                width: bounds.width,
                height: bounds.height / 2.0,
            },
            bounds,
            false,
        );
        if let Some(frame) = bar {
            make(app, BAR, "bar", frame);
        }
        // The one with the suggestion gets the keyboard.
        let mut order = found;
        order.sort_by_key(|display| display.suggested.is_some());
        for display in order {
            if let Ok(panel) = app.get_webview_panel(&display.label()) {
                panel.show_and_make_key();
            }
        }
    });
    answer.recv().await.flatten()
}

/// Turns the panel that was chosen on into the frame, and shows the bar. Answers with the windows of Pewit to record.
async fn show_frame(app: &AppHandle, display: Display, area: Area) -> Vec<u32> {
    let (send, mut heard) = channel(1);
    on_main(app, move |app| {
        let label = display.label();
        clear(app, &[&label, BAR]);
        if let Ok(panel) = app.get_webview_panel(&label) {
            // The keyboard goes back to the app under test.
            panel.hide();
            panel.set_ignores_mouse_events(true);
            panel.order_front_regardless();
        }
        let panels = app.state::<AppState>().panels;
        match area::bar(area, display.bounds, panels.notch) {
            Some(frame) => {
                if let Some(window) = app.get_webview_window(BAR) {
                    super::finding_card::set_frame(&window, frame);
                }
                if let Ok(panel) = app.get_webview_panel(BAR) {
                    panel.order_front_regardless();
                }
            }
            None => take_down(app, BAR),
        }
        let _ = send.try_send(ordinary_windows());
    });
    heard.recv().await.unwrap_or_default()
}

/// Records from the moment it runs until it is ended, by the person or by its length.
async fn run(app: &AppHandle, display: Display, area: Area) -> Result<Movie, CaptureError> {
    let (end, asked) = mpsc::channel();
    // From here on it can be stopped, also when the screen locks before it runs.
    app.state::<Recordings>()
        .set(Phase::Starting { end: end.clone() });
    let ours = show_frame(app, display, area).await;
    let file = Draft::new("mp4")?;
    let path = file.path().to_owned();
    let broken = end.clone();
    let recorder = spawn_blocking(move || {
        Recorder::start(display.id, area, &ours, &path, move || {
            let _ = broken.send(End::Keep(Instant::now()));
        })
    })
    .await
    .map_err(|_| CaptureError::CaptureFailed)??;
    app.state::<Recordings>().set(Phase::Running {
        since: Instant::now(),
        end,
    });
    tell(app);
    let limit = Duration::from_millis(u64::from(MAX_MS));
    // It ends by itself after that long.
    let how = spawn_blocking(move || asked.recv_timeout(limit))
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_else(|| End::Keep(Instant::now()));
    let ms = app.state::<Recordings>().now().map_or(0, |now| now.ms);
    app.state::<Recordings>().set(Phase::Finishing { ms });
    tell(app);
    on_main(app, |app| clear(app, &[]));
    spawn_blocking(move || match how {
        End::Discard => {
            recorder.discard();
            Err(CaptureError::Cancelled)
        }
        End::Keep(at) => {
            recorder.stop(at)?;
            let spare = Draft::new("mp4")?;
            movie::take_in(file.path(), spare.path()).map_err(|_| CaptureError::CaptureFailed)
        }
    })
    .await
    .map_err(|_| CaptureError::CaptureFailed)?
}

/// Ends a running recording and keeps it: the shortcut and the menu bar.
pub fn stop(app: &AppHandle) -> bool {
    app.state::<Recordings>().end(End::Keep(Instant::now()))
}

/// The screen went dark, was locked or is another user's: ends a recording, or takes the choosing away before its count ends.
pub fn unseen(app: &AppHandle) {
    app.state::<Recordings>().unseen();
}

/// Whether an area was chosen and is being recorded.
pub(super) fn has_begun(app: &AppHandle) -> bool {
    app.state::<Recordings>().has_begun()
}

/// Takes the choosing away, as Esc does. Once it records this does nothing.
pub(super) fn leave(app: &AppHandle) {
    app.state::<Recordings>().choose(None);
}

/// The whole flow. `front` is the window in front before anything of Pewit moved.
pub async fn record(
    app: &AppHandle,
    turn: &Turn,
    front: Option<Placement>,
) -> Result<Movie, CaptureError> {
    capture::allowed(turn)?;
    let made = match choose(app, front).await {
        Some((display, area)) => run(app, display, area).await,
        None => Err(CaptureError::Cancelled),
    };
    app.state::<Recordings>().set(Phase::None);
    tell(app);
    on_main(app, |app| clear(app, &[]));
    made
}

fn display_of(window: &Window) -> Option<u32> {
    window.label().strip_prefix(PREFIX)?.parse().ok()
}

/// What the panel that asks starts with.
#[tauri::command]
pub fn record_start(app: AppHandle, window: Window) -> RecordingStart {
    let id = display_of(&window);
    let (display, windows) = match &*app.state::<Recordings>().lock() {
        Phase::Choosing {
            displays, windows, ..
        } => (
            displays.iter().find(|one| Some(one.id) == id).copied(),
            windows.clone(),
        ),
        _ => (None, Vec::new()),
    };
    RecordingStart {
        suggested: display.and_then(|one| one.suggested),
        windows: display.map_or_else(Vec::new, |one| {
            windows
                .into_iter()
                .filter_map(|window| Area::of(window, one.bounds))
                .collect()
        }),
        hint: display.and_then(|one| app.state::<Hint>().on(one.bounds)),
        max_ms: MAX_MS,
    }
}

/// An area was started on this display, so the others have none.
#[tauri::command]
pub fn record_here(app: AppHandle, window: Window) {
    // Every page hears it, so it says whose it is.
    let _ = app.emit(ELSEWHERE_EVENT, window.label());
}

/// Records this area, or none: the person does not want to.
#[tauri::command]
pub fn record_choose(app: AppHandle, window: Window, area: Option<Area>) {
    if let Some(id) = display_of(&window) {
        app.state::<Recordings>()
            .choose(area.map(|area| (id, area)));
    }
}

#[tauri::command]
pub fn record_now(app: AppHandle) -> Option<RecordingNow> {
    app.state::<Recordings>().now()
}

/// Ends the recording: kept, or thrown away.
#[tauri::command]
pub fn record_end(app: AppHandle, keep: bool) {
    let how = if keep {
        End::Keep(Instant::now())
    } else {
        End::Discard
    };
    app.state::<Recordings>().end(how);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn display(id: u32, x: f64) -> Display {
        Display {
            id,
            bounds: ScreenRect {
                x,
                y: 0.0,
                width: 900.0,
                height: 600.0,
            },
            suggested: None,
        }
    }

    const AREA: Area = Area {
        x: 10.0,
        y: 10.0,
        width: 300.0,
        height: 200.0,
    };

    #[test]
    fn the_suggestion_is_where_the_window_in_front_is() {
        let all = || vec![display(1, 0.0), display(2, 900.0)];
        let on = |displays: Vec<Display>| -> Vec<bool> {
            displays.iter().map(|one| one.suggested.is_some()).collect()
        };
        let window = Placement {
            x: 1000.0,
            y: 100.0,
            width: 400.0,
            height: 300.0,
        };
        assert_eq!(
            on(with_suggestion(all(), Some(window), (5.0, 5.0))),
            [false, true]
        );
        assert_eq!(on(with_suggestion(all(), None, (5.0, 5.0))), [true, false]);
        assert_eq!(
            on(with_suggestion(all(), None, (-50.0, 5.0))),
            [true, false]
        );
        assert!(with_suggestion(vec![], None, (0.0, 0.0)).is_empty());
    }

    #[test]
    fn a_slip_is_no_answer_but_cancel_is() {
        let recordings = Recordings::default();
        let (chosen, mut answer) = channel(1);
        recordings.set(Phase::Choosing {
            displays: vec![display(7, 0.0)],
            windows: vec![],
            chosen,
        });
        let small = Area { width: 3.0, ..AREA };
        recordings.choose(Some((7, small)));
        recordings.choose(Some((8, AREA)));
        assert!(answer.try_recv().is_err());
        recordings.choose(Some((7, AREA)));
        assert_eq!(
            answer
                .try_recv()
                .unwrap()
                .map(|(display, area)| (display.id, area)),
            Some((7, AREA))
        );
        recordings.choose(None);
        assert!(answer.try_recv().unwrap().is_none());
        assert!(!recordings.end(End::Discard), "nothing runs yet");
        assert!(!recordings.has_begun());
        assert_eq!(recordings.now(), None);
    }

    #[test]
    fn nothing_starts_by_itself_once_nobody_sees_the_screen() {
        let recordings = Recordings::default();
        recordings.unseen();
        let (chosen, mut answer) = channel(1);
        recordings.set(Phase::Choosing {
            displays: vec![display(7, 0.0)],
            windows: vec![],
            chosen,
        });
        recordings.unseen();
        assert!(answer.try_recv().unwrap().is_none());

        let (end, asked) = mpsc::channel();
        recordings.set(Phase::Running {
            since: Instant::now(),
            end,
        });
        recordings.unseen();
        assert!(matches!(asked.try_recv().unwrap(), End::Keep(_)));
    }

    #[test]
    fn a_stop_before_it_runs_is_not_lost_and_keeps_nothing() {
        let recordings = Recordings::default();
        let (end, asked) = mpsc::channel();
        recordings.set(Phase::Starting { end });
        assert!(recordings.has_begun());
        assert_eq!(recordings.now(), None);
        assert!(recordings.end(End::Keep(Instant::now())));
        assert_eq!(asked.try_recv().unwrap(), End::Discard);
    }

    #[test]
    fn it_ends_once_and_says_so_while_the_file_is_made() {
        let recordings = Recordings::default();
        let (end, asked) = mpsc::channel();
        recordings.set(Phase::Running {
            since: Instant::now(),
            end,
        });
        assert!(!recordings.now().unwrap().finishing);
        assert!(recordings.end(End::Discard) && recordings.end(End::Keep(Instant::now())));
        assert_eq!(
            asked.try_recv().unwrap(),
            End::Discard,
            "the first one counts"
        );
        recordings.set(Phase::Finishing { ms: 1234 });
        let now = recordings.now().unwrap();
        assert!(now.finishing && now.ms == 1234);
        assert!(!recordings.end(End::Discard));
    }
}
