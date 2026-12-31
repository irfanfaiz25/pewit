//! The viewer: a picture of a finding, as large as the screen allows (22C, D-203).
//!
//! It is opened from a card or from the check, over everything of Pewit, and there is one at a time. Its window is made when it
//! is needed and taken down when it closes, so a large picture takes no memory after that. Whoever opened it waits for the
//! answer, which comes when it closes, however that happens.

use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::async_runtime::{Sender, channel};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Emitter, Manager, Window};
use tauri_nspanel::{ManagerExt, PanelLevel};

use super::finding_card::{self, Retake};
use super::notch::PANEL_LABEL as NOTCH;
use crate::commands::run;
use crate::domain::error::{AppError, Entity};
use crate::domain::findings::zoom::{
    self, ZoomClosed, ZoomDrawn, ZoomLook, ZoomPicture, ZoomShown, ZoomStep,
};

/// Above the open notch (`notch.rs`, 26).
const LEVEL: i32 = 27;

/// What is shown, and who waits for it to close.
struct Showing {
    /// Its own window. Each has a new name: one that is going away cannot be taken for the next.
    label: String,
    finding: String,
    title: String,
    pictures: Vec<ZoomPicture>,
    at: u32,
    /// The window it was opened from.
    from: String,
    closed: Sender<ZoomClosed>,
    /// Hears of every mark at once: the card keeps them, so none is lost however the viewer closes.
    drawn: Channel<ZoomDrawn>,
}

#[derive(Default)]
struct State {
    /// How many there were.
    count: u64,
    showing: Option<Showing>,
}

/// What the viewer shows now, if it is open.
#[derive(Default)]
pub struct Zoomed(Mutex<State>);

impl Zoomed {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads what this window shows.
    fn read<T>(
        &self,
        label: &str,
        read: impl FnOnce(&Showing) -> Option<T>,
    ) -> Result<T, AppError> {
        self.lock()
            .showing
            .as_ref()
            .filter(|showing| showing.label == label)
            .and_then(read)
            .ok_or_else(|| AppError::not_found(Entity::Finding))
    }

    /// Ends what is shown: in this window, or in any.
    fn end(&self, label: Option<&str>) -> Option<Showing> {
        self.lock()
            .showing
            .take_if(|showing| label.is_none_or(|label| showing.label == label))
    }
}

/// The middle of a window, in points as windows are placed.
fn middle(window: &Window) -> Option<(f64, f64)> {
    let scale = window.scale_factor().ok()?;
    let at = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    Some((at.x + size.width / 2.0, at.y + size.height / 2.0))
}

/// Makes the window. On the main thread.
fn show(app: &AppHandle, label: &str, near: (f64, f64)) {
    if let Some(frame) = zoom::frame(near, &finding_card::screens(app)) {
        let level = PanelLevel::Custom(LEVEL);
        finding_card::build(app, label, "index.html?w=zoom".into(), frame, level);
    }
    match app.get_webview_panel(label) {
        Ok(panel) => panel.show_and_make_key(),
        // Whoever waits hears that there is nothing.
        Err(_) => drop(app.state::<Zoomed>().end(Some(label))),
    }
}

/// Looks at pictures of a finding, starting with the one at `at`. Answers when the viewer is closed.
#[tauri::command]
pub async fn zoom_look(
    app: AppHandle,
    window: Window,
    id: String,
    title: String,
    pictures: Vec<ZoomPicture>,
    at: u32,
    drawn: Channel<ZoomDrawn>,
) -> Result<ZoomClosed, AppError> {
    zoom::checked(&pictures, at)?;
    leave(&app);
    let (closed, mut answer) = channel(1);
    let label = {
        let zoomed = app.state::<Zoomed>();
        let mut state = zoomed.lock();
        state.count += 1;
        let label = format!("zoom-{}", state.count);
        state.showing = Some(Showing {
            label: label.clone(),
            finding: id,
            title,
            pictures,
            at,
            from: window.label().to_owned(),
            closed,
            drawn,
        });
        label
    };
    let near = middle(&window).unwrap_or_default();
    finding_card::on_main(&app, move |app| show(app, &label, near));
    Ok(answer.recv().await.unwrap_or(ZoomClosed { at, back: true }))
}

/// What the viewer is to show.
#[tauri::command]
pub fn zoom_shown(app: AppHandle, window: Window) -> Result<ZoomShown, AppError> {
    app.state::<Zoomed>().read(window.label(), |showing| {
        Some(ZoomShown {
            title: showing.title.clone(),
            pictures: showing.pictures.iter().map(Into::into).collect(),
            at: showing.at,
        })
    })
}

/// One of its pictures: with its marks, or without them when they are drawn on it here.
#[tauri::command]
pub async fn zoom_picture(app: AppHandle, window: Window, at: u32) -> Result<Response, AppError> {
    let (finding, look) = app.state::<Zoomed>().read(window.label(), |showing| {
        let one = showing.pictures.get(at as usize)?;
        Some((showing.finding.clone(), one.look.clone()))
    })?;
    let taken = match &look {
        ZoomLook::Now { id } => app
            .state::<Retake>()
            .of(&finding, std::slice::from_ref(id))
            .and_then(|mut taken| taken.pop())
            .map(|(_, bytes)| bytes),
        _ => None,
    };
    run(&app, move |s| s.findings_zoomed(&finding, look, taken))
        .await
        .map(Response::new)
}

/// Passes on what was done to the marks of one of its pictures. Stores nothing: that is for the card.
#[tauri::command]
pub fn zoom_draw(app: AppHandle, window: Window, at: u32, step: ZoomStep) -> Result<(), AppError> {
    let (channel, drawn) = app.state::<Zoomed>().read(window.label(), |showing| {
        let drawn = zoom::drawn(&showing.pictures, at, step);
        Some((showing.drawn.clone(), drawn))
    })?;
    channel
        .send(drawn?)
        .map_err(|_| AppError::not_found(Entity::Finding))
}

/// Closes the viewer from its page, at the picture that was on show. `back`: the keyboard goes to where it was opened from.
#[tauri::command]
pub fn zoom_close(app: AppHandle, window: Window, at: u32, back: bool) {
    // Twice is once: Esc and the loss of the keyboard come together.
    if let Some(showing) = app.state::<Zoomed>().end(Some(window.label())) {
        close(&app, showing, Some(at), back);
    }
}

/// Closes the viewer because something else begins, as taking a picture.
pub fn leave(app: &AppHandle) {
    if let Some(showing) = app.state::<Zoomed>().end(None) {
        close(app, showing, None, false);
    }
}

fn close(app: &AppHandle, showing: Showing, at: Option<u32>, back: bool) {
    finding_card::on_main(app, move |app| {
        finding_card::take_down(app, &showing.label);
        if showing.from == NOTCH {
            // The notch waited open. It folds now, as after any click elsewhere, or takes the keyboard back by itself.
            if !back {
                let _ = app.emit_to(NOTCH, finding_card::FOLD_EVENT, ());
            }
        } else if back && let Ok(panel) = app.get_webview_panel(&showing.from) {
            panel.show_and_make_key();
        }
        let at = at.unwrap_or(showing.at);
        // Nobody listens any more when the card is gone.
        let _ = showing.closed.try_send(ZoomClosed { at, back });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn showing(label: &str) -> (Showing, tauri::async_runtime::Receiver<ZoomClosed>) {
        let (closed, answer) = channel(1);
        let one = Showing {
            label: label.into(),
            finding: "f".into(),
            title: String::new(),
            pictures: vec![],
            at: 3,
            from: "notch".into(),
            closed,
            drawn: Channel::new(|_| Ok(())),
        };
        (one, answer)
    }

    #[test]
    fn only_its_own_window_reads_and_ends_it() {
        let zoomed = Zoomed::default();
        let at = |label: &str| zoomed.read(label, |showing| Some(showing.at));
        assert!(at("zoom-1").is_err(), "nothing is open");
        let (two, mut answer) = showing("zoom-2");
        zoomed.lock().showing = Some(two);
        // The page of one that is going away.
        assert!(at("zoom-1").is_err());
        assert!(zoomed.end(Some("zoom-1")).is_none());
        assert_eq!(at("zoom-2").unwrap(), 3);
        assert!(zoomed.end(Some("zoom-2")).is_some());
        assert!(zoomed.end(None).is_none(), "twice is once");
        // Gone without an answer: whoever waits does not wait for ever.
        assert_eq!(tauri::async_runtime::block_on(answer.recv()), None);
    }
}
