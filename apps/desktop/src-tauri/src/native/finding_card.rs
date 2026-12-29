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
use crate::commands::{changed, run};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::page::{Browser, Page, Seen};
use crate::domain::findings::state::FindingAction;
use crate::domain::findings::{Finding, card};
use crate::domain::placement::{Placement, ScreenRect};

const PREFIX: &str = "finding-";
/// Tells the notch to fold, so it is not in the picture.
const FOLD_EVENT: &str = "notch://fold";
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
}

fn label_for(id: &str) -> String {
    format!("{PREFIX}{id}")
}

/// The pointer in points from the top left of the primary display, as windows are placed.
fn pointer(app: &AppHandle) -> (f64, f64) {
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

/// Runs AppKit work on the main thread, where panels must be used.
fn on_main(app: &AppHandle, work: impl FnOnce(&AppHandle) + Send + 'static) {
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
        }
    }
}

/// Where the card goes now.
fn frame_for(app: &AppHandle, finding: Option<&Finding>, opening: Opening) -> Placement {
    let picture = finding
        .and_then(|finding| finding.picture.as_ref())
        .map(|picture| (picture.width, picture.height));
    let screens: Vec<ScreenRect> = super::sticky::screens(app)
        .into_iter()
        .map(|(_, rect)| rect)
        .collect();
    let lines = card::Lines {
        notice: matches!(opening, Opening::Without(_)),
        details: finding
            .is_some_and(|finding| !finding.page_title.is_empty() || !finding.system.is_empty()),
        talk: finding.is_some_and(|finding| !finding.talk.is_empty()),
    };
    card::frame(pointer(app), picture, lines, &screens)
}

/// Makes the panel of a card, not shown yet. On the main thread.
fn make(app: &AppHandle, id: &str, frame: Placement, opening: Opening, offer: Option<Offer>) {
    // SAFETY: `CardPanel` is made below from `NSPanel`, without storage.
    unsafe { panel_observers::teach(RawCardPanel::class()) };
    let made = PanelBuilder::<_, CardPanel>::new(app, label_for(id))
        .url(WebviewUrl::App(
            format!(
                "index.html?w=finding&finding={id}{}{}",
                opening.query(),
                Offer::query(offer)
            )
            .into(),
        ))
        .title("Pewit")
        .position(Position::Logical(LogicalPosition::new(frame.x, frame.y)))
        .size(Size::Logical(LogicalSize::new(frame.width, frame.height)))
        .level(PanelLevel::Floating)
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
        // The draft is kept and waits in the list.
        Err(error) => eprintln!("could not open the card of a finding: {error}"),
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
            let _ = window.set_size(LogicalSize::new(frame.width, frame.height));
            let _ = window.set_position(LogicalPosition::new(frame.x, frame.y));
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
    on_main(app, move |app| {
        let Ok(panel) = app.get_webview_panel(&label) else {
            return;
        };
        panel.hide();
        // It stays a panel until it is freed (`panel_observers.rs`): changing it back here crashed on a Mac with a Touch Bar.
        app.remove_webview_panel(&label);
        // Tauri frees the window; AppKit may not do it as well.
        panel.set_released_when_closed(false);
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.destroy();
        }
    });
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
async fn open_taken(
    app: &AppHandle,
    id: String,
    seen: Seen,
    picture: Vec<u8>,
) -> Result<(), AppError> {
    let space = app.state::<ShownSpace>().get();
    let finding = run(app, move |s| {
        s.findings_draft_as(id, space.as_deref(), seen, Some(picture))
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

/// "New finding": the shortcut, the menu bar and the tab. A second press while a picture is taken does nothing.
pub fn start(app: &AppHandle) {
    let Some(turn) = capture::turn() else { return };
    // Read before anything of Pewit moves.
    let front = front::front();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = app.emit_to("notch", FOLD_EVENT, ());
        let others = open_cards(&app);
        for label in &others {
            let _ = app.emit_to(label.as_str(), LEAVE_EVENT, ());
        }
        set_shown(&app, others.clone(), false);

        let (scene, reading) = look(front).await;
        let next = run(&app, |s| Ok(s.findings_new_id())).await;
        if let Ok(id) = next.clone() {
            let offer = scene.offer;
            on_main(&app, move |app| {
                let frame = frame_for(app, None, Opening::Waiting);
                make(app, &id, frame, Opening::Waiting, offer);
            });
        }
        let taken = tauri::async_runtime::spawn_blocking(move || capture::picture(&turn)).await;
        set_shown(&app, others, true);
        let page = read_by_now(reading).await;

        let opened = match (taken.unwrap_or(Err(CaptureError::CaptureFailed)), &next) {
            (Ok(bytes), Ok(id)) => {
                let seen = scene.seen(&app, page.clone());
                open_taken(&app, id.clone(), seen, bytes)
                    .await
                    .map_err(|_| Some(Problem::Picture))
            }
            (Err(CaptureError::Cancelled), _) => Err(None),
            (Err(CaptureError::PermissionDenied), _) => Err(Some(Problem::Permission)),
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
    start(&app);
}

/// Opens the card of a finding, or of a new one without a picture.
#[tauri::command]
pub async fn finding_card_open(app: AppHandle, id: Option<String>) -> Result<(), AppError> {
    let Some(id) = id else {
        return open_without(&app, Scene::default(), None, Opening::Stored).await;
    };
    let finding = run(&app, move |s| s.findings_get(&id)).await?;
    show(&app, finding, Opening::Stored, None);
    Ok(())
}

/// A picture from a file, a drop or the clipboard, as a draft. The bytes are the body of the request.
#[tauri::command]
pub async fn finding_add_picture(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Finding, AppError> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(AppError::invalid(Field::Picture, Reason::Invalid));
    };
    if bytes.len() > MAX_FILE_BYTES {
        return Err(AppError::invalid(Field::Picture, Reason::TooLong));
    }
    let bytes = bytes.clone();
    let space = app.state::<ShownSpace>().get();
    let finding = run(&app, move |s| {
        s.findings_draft(space.as_deref(), Seen::default(), Some(bytes))
    })
    .await?;
    changed(&app, Entity::Finding, vec![finding.id.clone()]);
    Ok(finding)
}

/// The picture of how a finding looks now, until it is returned with it. In memory only, and one at a time: nothing is
/// stored for a finding that turns out to be good.
#[derive(Default)]
pub struct Retake(Mutex<Option<(String, Vec<u8>)>>);

impl Retake {
    fn keep(&self, taken: Option<(String, Vec<u8>)>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = taken;
    }

    /// The picture taken for this finding. Any other stays.
    fn of(&self, id: &str) -> Option<Vec<u8>> {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.as_ref()
            .filter(|(finding, _)| finding == id)
            .map(|(_, bytes)| bytes.clone())
    }
}

/// "Take again" in the check: the person chooses a part of the screen, and the panel comes back with the picture as it
/// would be shown. The notch folds meanwhile, so it is not in the way.
#[tauri::command]
pub async fn finding_retake(
    app: AppHandle,
    window: tauri::Window,
    id: String,
) -> Result<tauri::ipc::Response, CaptureError> {
    let turn = capture::turn().ok_or(CaptureError::Cancelled)?;
    let from_notch = window.label() == "notch";
    if from_notch {
        let _ = app.emit_to("notch", FOLD_EVENT, ());
    }
    let cards = open_cards(&app);
    set_shown(&app, cards.clone(), false);
    let taken = tauri::async_runtime::spawn_blocking(move || capture::picture(&turn))
        .await
        .unwrap_or(Err(CaptureError::CaptureFailed));
    set_shown(&app, cards, true);
    if from_notch {
        let _ = app.emit_to("notch", super::panels::NOTCH_OPEN_EVENT, ());
    }
    let bytes = taken?;
    let (finding, picture) = (id.clone(), bytes.clone());
    let shown = run(&app, move |s| s.findings_retake_shown(&finding, picture))
        .await
        .map_err(|_| CaptureError::CaptureFailed)?;
    app.state::<Retake>().keep(Some((id, bytes)));
    Ok(tauri::ipc::Response::new(shown))
}

/// "Still wrong": with `retaken`, the picture of [`finding_retake`] takes the place of the one it had.
#[tauri::command]
pub async fn finding_return(
    app: AppHandle,
    id: String,
    note: String,
    retaken: bool,
) -> Result<Finding, AppError> {
    let picture = if retaken {
        let kept = app.state::<Retake>().of(&id);
        Some(kept.ok_or_else(|| AppError::invalid(Field::Picture, Reason::Empty))?)
    } else {
        None
    };
    let finding = run(&app, move |s| match picture {
        Some(bytes) => s.findings_return_with(&id, &note, bytes),
        None => s.findings_act(&id, &FindingAction::Return { note }),
    })
    .await?;
    app.state::<Retake>().keep(None);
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
    fn a_new_look_belongs_to_one_finding() {
        let retake = Retake::default();
        assert_eq!(retake.of("a"), None);
        retake.keep(Some(("a".into(), vec![1])));
        assert_eq!(retake.of("b"), None);
        assert_eq!(retake.of("a"), Some(vec![1]));
        retake.keep(Some(("b".into(), vec![2])));
        assert_eq!(retake.of("a"), None);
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
