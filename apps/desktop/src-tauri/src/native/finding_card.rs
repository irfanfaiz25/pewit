//! Taking a finding (D-155): the picture, and the card to write it in.
//!
//! The picture is taken the same way as for reading text (`capture.rs`), and stored with a draft before the card is
//! made, so nothing is lost if Pewit stops in between. The card is a small panel of its own beside the pointer: it does
//! not make Pewit the active app, so the app under test keeps its place and gets the keyboard back when the card closes.
//! A web view needs about 0.4 s to start, so the card is made, hidden, while the person still chooses the area.
//! There is one card per finding; its page saves or discards, and closes it with `finding_card_close`.

#![allow(unsafe_code)] // `tauri_panel!` expands to AppKit calls.
#![allow(clippy::unused_unit)] // expansion detail of `tauri_panel!`.

use std::sync::mpsc::{self, Receiver};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use tauri::ipc::{InvokeBody, Request};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, WebviewUrl, Wry,
};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask, tauri_panel,
};

use super::browser::{self, BrowserAccess};
use super::capture::{self, CaptureError};
use super::front::{self, Front};
use super::island;
use super::note_window::ShownSpace;
use super::panel_observers;
use super::picture::MAX_FILE_BYTES;
use super::recording;
use super::taking::Choice;
use super::testing;
use super::zoom;
use crate::commands::{changed, run};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::page::{Browser, Page, Seen};
use crate::domain::findings::taking::Taking;
use crate::domain::findings::{Finding, card};
use crate::domain::placement::{Placement, ScreenRect};
use crate::services::finding_pictures::Retaken;
use crate::services::finding_recordings::Shot;

const PREFIX: &str = "finding-";
/// Tells the notch to fold, so it is not in the picture.
pub(super) const FOLD_EVENT: &str = "notch://fold";
/// Tells the cards that a new picture is taken: one that holds a draft keeps it and closes.
const LEAVE_EVENT: &str = "finding://leave";
/// Tells a card that was made ready ahead that its finding is stored now.
const STORED_EVENT: &str = "finding://stored";
/// How long a card waits for the address after its picture was taken.
const PAGE_GRACE: Duration = Duration::from_millis(250);
/// How long macOS may take to say whether a browser can be read, before the picture is taken without its address.
const ACCESS_GRACE: Duration = Duration::from_millis(500);

tauri_panel! {
    panel!(CardPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false
        }
    })
}

/// Why a card opens without a picture; its page says so.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Problem {
    /// Screen Recording is not allowed yet.
    Permission,
    /// The picture could not be taken or stored.
    Picture,
    /// The same of a recording.
    Recording,
}

fn label_for(id: &str) -> String {
    format!("{PREFIX}{id}")
}

/// The pointer in points from the top left of the primary display, as windows are placed.
pub(super) fn pointer(app: &AppHandle) -> (f64, f64) {
    let point = NSEvent::mouseLocation();
    let height = app.primary_monitor().ok().flatten().map_or(0.0, |monitor| {
        f64::from(monitor.size().height) / monitor.scale_factor()
    });
    (point.x, height - point.y)
}

/// The labels of the cards that are open.
fn open_cards(app: &AppHandle) -> Vec<String> {
    app.webview_windows()
        .into_keys()
        .filter(|label| label.starts_with(PREFIX))
        .collect()
}

/// Whether a card is open, or made ready for a picture that is being taken.
pub fn any_open(app: &AppHandle) -> bool {
    !open_cards(app).is_empty()
}

/// Runs AppKit work on the main thread, where panels must be used.
pub(super) fn on_main(app: &AppHandle, work: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || work(&handle)) {
        eprintln!("findings: the main thread is gone: {error}");
    }
}

/// A browser whose page could not be read because the person did not allow it (yet); the card offers to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Offer(Browser, BrowserAccess);

impl Offer {
    /// Only when asking can change something.
    fn of(browser: Browser, access: BrowserAccess) -> Option<Self> {
        matches!(access, BrowserAccess::Ask | BrowserAccess::Denied)
            .then_some(Self(browser, access))
    }

    fn query(offer: Option<Self>) -> String {
        offer.map_or_else(String::new, |Self(browser, access)| {
            format!("&browser={}&access={}", browser.key(), access.key())
        })
    }
}

/// What was in front when the person asked for a finding.
#[derive(Debug, Clone, Default)]
struct Scene {
    front: Option<Front>,
    offer: Option<Offer>,
}

impl Scene {
    /// What to note about it. `page` is what its browser said.
    fn seen(&self, app: &AppHandle, page: Option<Page>) -> Seen {
        let Some(front) = &self.front else {
            return Seen::default();
        };
        let page = page.unwrap_or_default();
        Seen {
            app: front.name.clone(),
            address: page.address,
            page_title: page.title,
            system: front::system(app, pointer(app)),
        }
    }
}

/// What the address of a card says besides the finding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Opening {
    /// Its finding is stored.
    Stored,
    /// Its finding comes later, with [`STORED_EVENT`].
    Waiting,
    /// Without a picture, and why.
    Without(Problem),
}

impl Opening {
    fn query(self) -> &'static str {
        match self {
            Self::Stored => "",
            Self::Waiting => "&waiting=1",
            Self::Without(Problem::Permission) => "&problem=permission",
            Self::Without(Problem::Picture) => "&problem=picture",
            Self::Without(Problem::Recording) => "&problem=recording",
        }
    }
}

pub(super) fn screens(app: &AppHandle) -> Vec<ScreenRect> {
    super::sticky::screens(app)
        .into_iter()
        .map(|(_, rect)| rect)
        .collect()
}

/// The size of the picture a card starts with, and the lines it has.
fn content(finding: &Finding, notice: bool) -> (Option<(u32, u32)>, card::Lines) {
    let first = finding.pictures.first();
    let lines = card::Lines {
        notice,
        details: !finding.page_title.is_empty() || !finding.system.is_empty(),
        talk: !finding.talk.is_empty(),
        strip: finding.pictures.len() > 1,
        recording: finding.pictures.iter().any(|one| one.recording.is_some()),
        // Lines that are broken for their length are counted by the page (`finding_card_room`).
        expected: u32::try_from(finding.expected.lines().count().saturating_sub(1))
            .unwrap_or(u32::MAX),
    };
    (first.map(|picture| (picture.width, picture.height)), lines)
}

/// Where the card goes now.
fn frame_for(app: &AppHandle, finding: Option<&Finding>, opening: Opening) -> Placement {
    let notice = matches!(opening, Opening::Without(_));
    let nothing = card::Lines {
        notice,
        ..card::Lines::default()
    };
    let (picture, lines) = finding.map_or((None, nothing), |finding| content(finding, notice));
    card::frame(pointer(app), picture, lines, &screens(app))
}

pub(super) fn set_frame(window: &tauri::WebviewWindow, frame: Placement) {
    let _ = window.set_size(LogicalSize::new(frame.width, frame.height));
    let _ = window.set_position(LogicalPosition::new(frame.x, frame.y));
}

/// Makes room in an open card, for a picture that was added or for longer words. `first`: it had no picture before. On the
/// main thread.
fn grow(
    app: &AppHandle,
    id: &str,
    (picture, lines): (Option<(u32, u32)>, card::Lines),
    first: bool,
) {
    let Some(window) = app.get_webview_window(&label_for(id)) else {
        return;
    };
    let (Ok(scale), Ok(at), Ok(size)) = (
        window.scale_factor(),
        window.outer_position(),
        window.inner_size(),
    ) else {
        return;
    };
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    let now = Placement {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    };
    let next = card::grown(now, picture, first, lines, &screens(app));
    if next != now {
        set_frame(&window, next);
    }
}

/// Makes the panel of a card, not shown yet. On the main thread.
fn make(app: &AppHandle, id: &str, frame: Placement, opening: Opening, offer: Option<Offer>) {
    let page = format!(
        "index.html?w=finding&finding={id}{}{}",
        opening.query(),
        Offer::query(offer)
    );
    build(app, &label_for(id), page, frame, PanelLevel::Floating);
}

/// Makes a panel that takes the keyboard but does not make Pewit the active app, not shown yet: a card, or the viewer
/// (`zoom.rs`). On the main thread.
pub(super) fn build(
    app: &AppHandle,
    label: &str,
    page: String,
    frame: Placement,
    level: PanelLevel,
) {
    // SAFETY: `CardPanel` is made below from `NSPanel`, without storage.
    unsafe { panel_observers::teach(RawCardPanel::class()) };
    let made = PanelBuilder::<_, CardPanel>::new(app, label)
        .url(WebviewUrl::App(page.into()))
        .title("Pewit")
        .position(Position::Logical(LogicalPosition::new(frame.x, frame.y)))
        .size(Size::Logical(LogicalSize::new(frame.width, frame.height)))
        .level(level)
        .has_shadow(true)
        .transparent(true)
        .hides_on_deactivate(false)
        .add_style_mask(StyleMask::empty().nonactivating_panel())
        .collection_behavior(
            CollectionBehavior::new()
                .move_to_active_space()
                .full_screen_auxiliary(),
        )
        .with_window(|window| {
            window
                .decorations(false)
                .transparent(true)
                .resizable(false)
                .skip_taskbar(true)
                .accept_first_mouse(true)
                .visible(false)
                .disable_drag_drop_handler()
        })
        .build();
    match made {
        Ok(panel) => {
            if let Some(card) = panel.as_any().downcast_ref::<CardPanel<Wry>>() {
                // SAFETY: the panel was just made from a window of that class, on this thread.
                unsafe { panel_observers::was(panel.as_panel(), card.original_class) };
            }
        }
        // The draft of a card is kept and waits in the list.
        Err(error) => eprintln!("could not open the panel {label}: {error}"),
    }
}

/// Shows the card of a finding: the one that is open or was made ready ahead, or a new one.
fn show(app: &AppHandle, finding: Finding, opening: Opening, offer: Option<Offer>) {
    on_main(app, move |app| {
        let label = label_for(&finding.id);
        if app.get_webview_panel(&label).is_err() {
            make(
                app,
                &finding.id,
                frame_for(app, Some(&finding), opening),
                opening,
                offer,
            );
        } else if opening == Opening::Waiting
            && let Some(window) = app.get_webview_window(&label)
        {
            // Its size follows the picture, and its place the pointer, which has moved since.
            let frame = frame_for(app, Some(&finding), opening);
            set_frame(&window, frame);
        }
        if let Ok(panel) = app.get_webview_panel(&label) {
            panel.show_and_make_key();
        }
        if opening == Opening::Waiting {
            let _ = app.emit_to(label.as_str(), STORED_EVENT, ());
        }
    });
}

/// Closes the card of a finding, if it is open. The page has saved or discarded by then.
pub fn close(app: &AppHandle, id: &str) {
    let label = label_for(id);
    on_main(app, move |app| take_down(app, &label));
}

/// Closes a panel of [`build`] and frees its page. On the main thread.
pub(super) fn take_down(app: &AppHandle, label: &str) {
    let Ok(panel) = app.get_webview_panel(label) else {
        return;
    };
    panel.hide();
    // It stays a panel until it is freed (`panel_observers.rs`): changing it back here crashed on a Mac with a Touch Bar.
    app.remove_webview_panel(label);
    // Tauri frees the window; AppKit may not do it as well.
    panel.set_released_when_closed(false);
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.destroy();
    }
}

/// Hides these cards while a picture is taken, or brings back those that are still there.
fn set_shown(app: &AppHandle, labels: Vec<String>, shown: bool) {
    if labels.is_empty() {
        return;
    }
    on_main(app, move |app| {
        for panel in labels
            .iter()
            .filter_map(|label| app.get_webview_panel(label).ok())
        {
            if shown {
                panel.order_front_regardless();
            } else {
                panel.hide();
            }
        }
    });
}

/// Makes a draft without a picture in the Space the panel shows, and opens its card.
async fn open_without(
    app: &AppHandle,
    scene: Scene,
    page: Option<Page>,
    opening: Opening,
) -> Result<(), AppError> {
    let seen = scene.seen(app, page);
    let space = app.state::<ShownSpace>().get();
    let finding = run(app, move |s| s.findings_draft(space.as_deref(), seen, None)).await?;
    changed(app, Entity::Finding, vec![finding.id.clone()]);
    show(app, finding, opening, scene.offer);
    Ok(())
}

/// Stores the picture as the draft `id`, whose card is ready and waits for it.
async fn open_taken(app: &AppHandle, id: String, seen: Seen, shot: Shot) -> Result<(), AppError> {
    let space = app.state::<ShownSpace>().get();
    let finding = run(app, move |s| {
        s.findings_draft_as(id, space.as_deref(), seen, Some(shot))
    })
    .await?;
    changed(app, Entity::Finding, vec![finding.id.clone()]);
    show(app, finding, Opening::Waiting, None);
    Ok(())
}

/// The page or window in front, read while the person chooses the area.
type Reading = Receiver<Option<Page>>;

/// What macOS says about reading `browser`, or `Unknown` when it does not say so in time: the picture must not wait for it.
async fn access_soon(browser: Browser) -> BrowserAccess {
    let (send, heard) = mpsc::channel();
    tauri::async_runtime::spawn_blocking(move || {
        let _ = send.send(browser::access(browser, false));
    });
    tauri::async_runtime::spawn_blocking(move || heard.recv_timeout(ACCESS_GRACE).ok())
        .await
        .ok()
        .flatten()
        .unwrap_or(BrowserAccess::Unknown)
}

/// Looks at what is in front. Asks nothing of the person: a browser that is not allowed yet becomes an offer.
async fn look(front: Option<Front>) -> (Scene, Option<Reading>) {
    let Some(front) = front else {
        return (Scene::default(), None);
    };
    let access = match front.browser {
        Some(browser) => Some((browser, access_soon(browser).await)),
        None => None,
    };
    let subject = front.clone();
    let (send, reading) = mpsc::channel();
    tauri::async_runtime::spawn_blocking(move || {
        let page = match access {
            Some((browser, BrowserAccess::Allowed)) => browser::page(browser),
            // The title of a browser's window can hold the name of a profile, so it is not used instead.
            Some(_) => None,
            None => Some(Page {
                address: String::new(),
                title: subject.window_title(),
            }),
        };
        // Nobody listens any more when the card did not wait.
        let _ = send.send(page);
    });
    let scene = Scene {
        front: Some(front),
        offer: access.and_then(|(browser, access)| Offer::of(browser, access)),
    };
    (scene, Some(reading))
}

/// What was read by the time the picture is there. Choosing an area takes longer than reading, so this hardly waits;
/// the card is never held up by a browser that hangs.
async fn read_by_now(reading: Option<Reading>) -> Option<Page> {
    let reading = reading?;
    tauri::async_runtime::spawn_blocking(move || reading.recv_timeout(PAGE_GRACE).ok().flatten())
        .await
        .ok()?
}

/// Lets the person take a picture or a recording, and change between the two until they begin (`taking.rs`). Resolves with
/// what it was in the end. `window` is where the window in front is, for a recording.
async fn take(
    app: &AppHandle,
    mut turn: capture::Turn,
    first: Taking,
    window: Option<Placement>,
) -> (Taking, Result<Shot, CaptureError>) {
    let choice = Choice::offer(app, first);
    loop {
        let taking = choice.taking();
        let taken = match taking {
            Taking::Picture => {
                let left = choice.left(taking);
                let work = tauri::async_runtime::spawn_blocking(move || {
                    let taken = capture::picture(&turn, left);
                    (turn, taken)
                });
                match work.await {
                    Ok((back, taken)) => {
                        turn = back;
                        taken.map(Shot::Picture)
                    }
                    Err(_) => return (taking, Err(CaptureError::CaptureFailed)),
                }
            }
            Taking::Recording => recording::record(app, &turn, window)
                .await
                .map(Shot::Recording),
        };
        if taken.is_ok() || choice.taking() == taking {
            return (taking, taken);
        }
    }
}

/// "New finding": the shortcut, the menu bar and the tab. 1 and 2 change what is taken (D-215). A second press while a picture is taken does nothing; while the
/// screen is recorded it stops that, and what was recorded is kept.
pub fn start(app: &AppHandle, taking: Taking) {
    if recording::stop(app) {
        return;
    }
    let Some(turn) = capture::turn() else { return };
    // Read before anything of Pewit moves.
    let front = front::front();
    let window = front.as_ref().and_then(Front::window_place);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = app.emit_to("notch", FOLD_EVENT, ());
        zoom::leave(&app);
        let others = open_cards(&app);
        for label in &others {
            let _ = app.emit_to(label.as_str(), LEAVE_EVENT, ());
        }
        set_shown(&app, others.clone(), false);
        // Before the card that is made ready below counts as an open one.
        testing::settle(&app).await;

        let (scene, reading) = look(front).await;
        let next = run(&app, |s| Ok(s.findings_new_id())).await;
        if let Ok(id) = next.clone() {
            let offer = scene.offer;
            on_main(&app, move |app| {
                let frame = frame_for(app, None, Opening::Waiting);
                make(app, &id, frame, Opening::Waiting, offer);
            });
        }
        let (taking, taken) = take(&app, turn, taking, window).await;
        set_shown(&app, others, true);
        let page = read_by_now(reading).await;

        let opened = match (taken, &next) {
            (Ok(shot), Ok(id)) => {
                let seen = scene.seen(&app, page.clone());
                open_taken(&app, id.clone(), seen, shot).await.map_err(|_| {
                    Some(match taking {
                        Taking::Picture => Problem::Picture,
                        Taking::Recording => Problem::Recording,
                    })
                })
            }
            (Err(CaptureError::Cancelled), _) => Err(None),
            (Err(CaptureError::PermissionDenied), _) => Err(Some(Problem::Permission)),
            _ if taking == Taking::Recording => Err(Some(Problem::Recording)),
            _ => Err(Some(Problem::Picture)),
        };
        let Err(problem) = opened else { return };
        // The card that was made ready has nothing to show.
        if let Ok(id) = next {
            close(&app, &id);
        }
        // The sentence can still be written.
        if let Some(problem) = problem
            && let Err(error) = open_without(&app, scene, page, Opening::Without(problem)).await
        {
            eprintln!("could not start a finding: {error:?}");
        }
    });
}

/// Takes a picture for a new finding (the button in the tab).
#[tauri::command]
pub fn finding_capture(app: AppHandle) {
    start(&app, Taking::Picture);
}

/// The same with a recording of the screen.
#[tauri::command]
pub fn finding_capture_recording(app: AppHandle) {
    start(&app, Taking::Recording);
}

/// Opens the card of a finding, or of a new one without a picture.
#[tauri::command]
pub async fn finding_card_open(app: AppHandle, id: Option<String>) -> Result<(), AppError> {
    testing::settle(&app).await;
    let Some(id) = id else {
        return open_without(&app, Scene::default(), None, Opening::Stored).await;
    };
    let finding = run(&app, move |s| s.findings_get(&id)).await?;
    show(&app, finding, Opening::Stored, None);
    Ok(())
}

/// The picture in the body of a request.
fn picture_in(request: &Request<'_>) -> Result<Vec<u8>, AppError> {
    match request.body() {
        InvokeBody::Raw(bytes) if bytes.len() <= MAX_FILE_BYTES => Ok(bytes.clone()),
        InvokeBody::Raw(_) => Err(AppError::invalid(Field::Picture, Reason::TooLong)),
        InvokeBody::Json(_) => Err(AppError::invalid(Field::Picture, Reason::Invalid)),
    }
}

/// A picture from a file, a drop or the clipboard, as a draft. The bytes are the body of the request.
#[tauri::command]
pub async fn finding_add_picture(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Finding, AppError> {
    let bytes = picture_in(&request)?;
    testing::settle(&app).await;
    let space = app.state::<ShownSpace>().get();
    let finding = run(&app, move |s| {
        s.findings_draft(space.as_deref(), Seen::default(), Some(bytes))
    })
    .await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// Keeps one more picture for the finding of the card that asked (D-176), and makes room for it there.
async fn add_to(
    app: &AppHandle,
    id: String,
    bytes: Vec<u8>,
    removed: Vec<String>,
) -> Result<Finding, AppError> {
    let finding = run(app, move |s| s.findings_add_picture(&id, bytes, &removed)).await?;
    added(app, &finding);
    Ok(finding)
}

/// Tells who shows findings of a new picture or recording, and makes room for it in its card.
fn added(app: &AppHandle, finding: &Finding) {
    changed(app, Entity::Finding, vec![finding.id.clone()]);
    let shown = finding.clone();
    on_main(app, move |app| {
        let first = shown.pictures.len() == 1;
        grow(app, &shown.id, content(&shown, false), first);
    });
}

/// As [`finding_add_picture`], for a finding that is there: its id is in the header `finding`, and in `removed` are the ids
/// of the pictures its card has removed but not saved yet, with commas between them.
#[tauri::command]
pub async fn finding_picture_add(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Finding, AppError> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    let id = header("finding")
        .map(str::to_owned)
        .ok_or_else(|| AppError::not_found(Entity::Finding))?;
    let removed = header("removed")
        .unwrap_or_default()
        .split(',')
        .map(str::to_owned)
        .collect();
    let bytes = picture_in(&request)?;
    add_to(&app, id, bytes, removed).await
}

/// Makes room for what the card holds now: `more_lines` of "Expected" after its first, and the line that says why there is no
/// picture. A card never gets lower, so asking twice changes nothing.
#[tauri::command]
pub async fn finding_card_room(
    app: AppHandle,
    id: String,
    more_lines: u32,
    notice: bool,
) -> Result<(), AppError> {
    let finding = run(&app, move |s| s.findings_get(&id)).await?;
    on_main(&app, move |app| {
        let (picture, lines) = content(&finding, notice);
        let lines = card::Lines {
            expected: more_lines,
            ..lines
        };
        grow(app, &finding.id, (picture, lines), false);
    });
    Ok(())
}

/// "Add picture" on the card: it steps aside while the person chooses a part of the screen, and comes back with it.
/// `removed` is as for [`finding_picture_add`].
#[tauri::command]
pub async fn finding_picture_take(
    app: AppHandle,
    id: String,
    removed: Vec<String>,
) -> Result<Finding, CaptureError> {
    let turn = capture::turn().ok_or(CaptureError::Cancelled)?;
    let _ = app.emit_to("notch", FOLD_EVENT, ());
    let taken = capture_aside(&app, turn).await;
    let added = match taken {
        Ok(bytes) => add_to(&app, id.clone(), bytes, removed)
            .await
            .map_err(|_| CaptureError::CaptureFailed),
        Err(error) => Err(error),
    };
    back_to(&app, id);
    added
}

/// Typing goes on where it was.
fn back_to(app: &AppHandle, id: String) {
    on_main(app, move |app| {
        if let Ok(panel) = app.get_webview_panel(&label_for(&id)) {
            panel.show_and_make_key();
        }
    });
}

/// "Record" on the card: as [`finding_picture_take`], with a recording. One the finding has already is taken anew.
#[tauri::command]
pub async fn finding_recording_take(
    app: AppHandle,
    id: String,
    removed: Vec<String>,
) -> Result<Finding, CaptureError> {
    let turn = capture::turn().ok_or(CaptureError::Cancelled)?;
    let failed = |_: AppError| CaptureError::CaptureFailed;
    // Nobody records for nothing.
    let (asked, gone) = (id.clone(), removed.clone());
    run(&app, move |s| s.findings_can_record(&asked, &gone))
        .await
        .map_err(failed)?;
    let _ = app.emit_to("notch", FOLD_EVENT, ());
    zoom::leave(&app);
    let window = front::front().and_then(|front| front.window_place());
    let cards = open_cards(&app);
    set_shown(&app, cards.clone(), false);
    let taken = recording::record(&app, &turn, window).await;
    drop(turn);
    set_shown(&app, cards, true);
    let stored = match taken {
        Ok(movie) => {
            let finding = id.clone();
            run(&app, move |s| {
                s.findings_add_recording(&finding, movie, &removed)
            })
            .await
            .map_err(failed)
        }
        Err(error) => Err(error),
    };
    if let Ok(finding) = &stored {
        added(&app, finding);
    }
    back_to(&app, id);
    stored
}

/// Takes a picture with every open card out of its way.
async fn capture_aside(app: &AppHandle, turn: capture::Turn) -> Result<Vec<u8>, CaptureError> {
    let cards = open_cards(app);
    set_shown(app, cards.clone(), false);
    let taken = tauri::async_runtime::spawn_blocking(move || capture::picture(&turn, || false))
        .await
        .unwrap_or(Err(CaptureError::CaptureFailed));
    set_shown(app, cards, true);
    taken
}

/// The pictures of how a finding looks now, until it is returned with them. In memory only, and for one finding at a time:
/// nothing is stored for a finding that turns out to be good.
#[derive(Default)]
pub struct Retake(Mutex<Option<(String, Vec<Retaken>)>>);

impl Retake {
    /// Keeps a picture in the place of `picture`. Those of another finding go.
    fn keep(&self, finding: &str, picture: Option<String>, bytes: Vec<u8>) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let mut taken = match kept.take() {
            Some((of, taken)) if of == finding => taken,
            _ => Vec::new(),
        };
        taken.retain(|(place, _)| *place != picture);
        taken.push((picture, bytes));
        *kept = Some((finding.to_owned(), taken));
    }

    fn clear(&self) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }

    /// What was taken for these places of a finding. `None` when one of them is not there.
    pub(super) fn of(&self, finding: &str, places: &[Option<String>]) -> Option<Vec<Retaken>> {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let taken = kept
            .as_ref()
            .filter(|(of, _)| of == finding)
            .map_or(&[][..], |(_, taken)| taken);
        places
            .iter()
            .map(|place| taken.iter().find(|(of, _)| of == place).cloned())
            .collect()
    }
}

/// "Take again" in the check, for the picture on show, or none when the finding has none: the person chooses a part of
/// the screen, and the panel comes back with the picture as it would be shown. The notch folds meanwhile, so it is not
/// in the way.
#[tauri::command]
pub async fn finding_retake(
    app: AppHandle,
    window: tauri::Window,
    id: String,
    picture: Option<String>,
) -> Result<tauri::ipc::Response, CaptureError> {
    let turn = capture::turn().ok_or(CaptureError::Cancelled)?;
    let from_notch = window.label() == "notch";
    if from_notch {
        let _ = app.emit_to("notch", FOLD_EVENT, ());
    }
    let taken = capture_aside(&app, turn).await;
    if from_notch {
        let _ = app.emit_to("notch", super::panels::NOTCH_OPEN_EVENT, ());
    }
    let bytes = taken?;
    let (finding, place, taken) = (id.clone(), picture.clone(), bytes.clone());
    let shown = run(&app, move |s| {
        s.findings_retake_shown(&finding, place.as_deref(), taken)
    })
    .await
    .map_err(|_| CaptureError::CaptureFailed)?;
    app.state::<Retake>().keep(&id, picture, bytes);
    Ok(tauri::ipc::Response::new(shown))
}

/// "Still wrong": the pictures of [`finding_retake`] for the places in `retaken` go in there.
#[tauri::command]
pub async fn finding_return(
    app: AppHandle,
    id: String,
    note: String,
    retaken: Vec<Option<String>>,
) -> Result<Finding, AppError> {
    let pictures = app
        .state::<Retake>()
        .of(&id, &retaken)
        .ok_or_else(|| AppError::invalid(Field::Picture, Reason::Empty))?;
    let finding = run(&app, move |s| s.findings_return_with(&id, &note, pictures)).await?;
    app.state::<Retake>().clear();
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// Closes a card. With `title` a new finding was saved, and the notch says so for a moment, with Undo.
/// The words are already translated.
#[tauri::command]
pub async fn finding_card_close(
    app: AppHandle,
    id: String,
    title: Option<String>,
    detail: Option<String>,
) {
    // The quiet time of a testing session starts when the last card is gone.
    testing::settle(&app).await;
    close(&app, &id);
    if let Some(title) = title {
        island::post_finding(&app, &title, &detail.unwrap_or_default(), id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_label_of_a_card_is_valid() {
        assert!(
            label_for("0193e7b0-5f3a-7c11-9d2e-1a2b3c4d5e6f")
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-')
        );
    }

    #[test]
    fn new_looks_belong_to_the_pictures_of_one_finding() {
        let retake = Retake::default();
        let place = |id: &str| Some(id.to_owned());
        assert_eq!(retake.of("a", &[]), Some(vec![]), "returned without any");
        assert_eq!(retake.of("a", &[None]), None);
        retake.keep("a", place("1"), vec![1]);
        retake.keep("a", place("2"), vec![2]);
        retake.keep("a", place("1"), vec![3]);
        assert_eq!(
            retake.of("a", &[place("2"), place("1")]),
            Some(vec![(place("2"), vec![2]), (place("1"), vec![3])])
        );
        assert_eq!(retake.of("a", &[place("2")]).unwrap().len(), 1);
        assert_eq!(retake.of("b", &[place("1")]), None);
        retake.keep("b", None, vec![4]);
        assert_eq!(retake.of("a", &[place("1")]), None);
        assert_eq!(retake.of("b", &[None]), Some(vec![(None, vec![4])]));
    }

    #[test]
    fn a_card_offers_to_ask_only_when_that_can_help() {
        let offer = |access| Offer::query(Offer::of(Browser::Dia, access));
        assert_eq!(offer(BrowserAccess::Ask), "&browser=dia&access=ask");
        assert_eq!(offer(BrowserAccess::Denied), "&browser=dia&access=denied");
        assert_eq!(offer(BrowserAccess::Allowed), "");
        assert_eq!(offer(BrowserAccess::Unknown), "");
    }
}
