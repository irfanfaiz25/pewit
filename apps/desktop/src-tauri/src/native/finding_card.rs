//! Taking a finding (D-155): the picture, and the card to write it in.
//!
//! The picture is taken the same way as for reading text (`capture.rs`), and stored with a draft before the card is
//! made, so nothing is lost if Pewit stops in between. The card is a small panel of its own beside the pointer: it does
//! not make Pewit the active app, so the app under test keeps its place and gets the keyboard back when the card closes.
//! There is one card per finding; its page saves or discards, and closes it with `finding_card_close`.

#![allow(unsafe_code)] // `tauri_panel!` expands to AppKit calls.
#![allow(clippy::unused_unit)] // expansion detail of `tauri_panel!`.

use objc2_app_kit::NSWorkspace;
use tauri::ipc::{InvokeBody, Request};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, WebviewUrl,
};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask, tauri_panel,
};

use super::capture::{self, CaptureError};
use super::island;
use super::note_window::ShownSpace;
use super::picture::MAX_FILE_BYTES;
use crate::commands::{changed, run};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::{Finding, card};
use crate::domain::placement::ScreenRect;

const PREFIX: &str = "finding-";
/// Tells the notch to fold, so it is not in the picture.
const FOLD_EVENT: &str = "notch://fold";
/// Tells the cards that a new picture is taken: one that holds a draft keeps it and closes.
const LEAVE_EVENT: &str = "finding://leave";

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

/// The name of the app in front, or nothing when that is Pewit itself.
fn front_app() -> String {
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .filter(|app| u32::try_from(app.processIdentifier()).ok() != Some(std::process::id()))
        .and_then(|app| app.localizedName())
        .map(|name| name.to_string())
        .unwrap_or_default()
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

/// Shows the card of a finding, making it when it is not open.
fn show(app: &AppHandle, finding: &Finding, problem: Option<Problem>) {
    let id = finding.id.clone();
    let picture = finding
        .picture
        .as_ref()
        .map(|picture| (picture.width, picture.height));
    on_main(app, move |app| {
        let label = label_for(&id);
        if let Ok(panel) = app.get_webview_panel(&label) {
            panel.show_and_make_key();
            return;
        }
        let screens: Vec<ScreenRect> = super::sticky::screens(app)
            .into_iter()
            .map(|(_, rect)| rect)
            .collect();
        let frame = card::frame(pointer(app), picture, problem.is_some(), &screens);
        let problem = match problem {
            None => "",
            Some(Problem::Permission) => "&problem=permission",
            Some(Problem::Picture) => "&problem=picture",
        };
        let made = PanelBuilder::<_, CardPanel>::new(app, &label)
            .url(WebviewUrl::App(
                format!("index.html?w=finding&finding={id}{problem}").into(),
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
                    .disable_drag_drop_handler()
            })
            .build();
        match made {
            Ok(panel) => panel.show_and_make_key(),
            // The draft is kept and waits in the list.
            Err(error) => eprintln!("could not open the card of a finding: {error}"),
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
        // Back to an ordinary window first: AppKit may not free the panel behind Tauri's back.
        if let Some(window) = panel.to_window() {
            let _ = window.destroy();
        }
    });
}

/// Hides the open cards while a picture is taken, or brings back those that are still there.
fn set_cards_shown(app: &AppHandle, shown: bool) {
    let labels = open_cards(app);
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

/// Makes a draft in the Space the panel shows and opens its card.
async fn open_new(
    app: &AppHandle,
    front: String,
    picture: Option<Vec<u8>>,
    problem: Option<Problem>,
) -> Result<(), AppError> {
    let space = app.state::<ShownSpace>().get();
    let finding = run(app, move |s| {
        s.findings_draft(space.as_deref(), &front, picture)
    })
    .await?;
    changed(app, Entity::Finding, vec![finding.id.clone()]);
    show(app, &finding, problem);
    Ok(())
}

/// "New finding": the shortcut, the menu bar and the tab. A second press while a picture is taken does nothing.
pub fn start(app: &AppHandle) {
    let Some(turn) = capture::turn() else { return };
    // Read before anything of Pewit moves.
    let front = front_app();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = app.emit_to("notch", FOLD_EVENT, ());
        for label in open_cards(&app) {
            let _ = app.emit_to(label.as_str(), LEAVE_EVENT, ());
        }
        set_cards_shown(&app, false);
        let taken = tauri::async_runtime::spawn_blocking(move || capture::picture(&turn)).await;
        set_cards_shown(&app, true);

        let made = match taken.unwrap_or(Err(CaptureError::CaptureFailed)) {
            Err(CaptureError::Cancelled) => return,
            Err(CaptureError::PermissionDenied) => {
                open_new(&app, front, None, Some(Problem::Permission)).await
            }
            Err(_) => open_new(&app, front, None, Some(Problem::Picture)).await,
            Ok(bytes) => match open_new(&app, front.clone(), Some(bytes), None).await {
                Ok(()) => Ok(()),
                // The sentence can still be written.
                Err(_) => open_new(&app, front, None, Some(Problem::Picture)).await,
            },
        };
        if let Err(error) = made {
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
        return open_new(&app, String::new(), None, None).await;
    };
    let finding = run(&app, move |s| s.findings_get(&id)).await?;
    show(&app, &finding, None);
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
        s.findings_draft(space.as_deref(), "", Some(bytes))
    })
    .await?;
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
}
