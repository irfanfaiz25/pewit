//! Popped-out notes (D-071): a small window per note, at most `pop::MAX_POPPED`, each with its own
//! pin. The window's frame and pin are kept with the note, and the notes that were out when Pewit
//! quit open again at start. Closing a window (the page saves first) puts its note back in the list.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, TitleBarStyle, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::commands::{DataServices, changed, run};
use crate::domain::error::{AppError, Entity};
use crate::domain::model::Note;
use crate::domain::placement::ScreenRect;
use crate::domain::pop::{self, PopFrame};

const PREFIX: &str = "note-";
/// A move or resize is saved once the window has been still this long.
const SAVE_DEBOUNCE: Duration = Duration::from_millis(400);

/// The open note windows: a save counter (for the debounce) and the pin of each, by note id.
#[derive(Default)]
pub struct NoteWindows(Mutex<HashMap<String, Entry>>);

#[derive(Default, Clone, Copy)]
struct Entry {
    generation: u64,
    on_top: bool,
}

/// Note ids are UUIDs, which are valid in a label.
fn label_for(id: &str) -> String {
    format!("{PREFIX}{id}")
}

fn window_of(app: &AppHandle, id: &str) -> Option<WebviewWindow> {
    app.get_webview_window(&label_for(id))
}

fn screen_rects(app: &AppHandle) -> Vec<ScreenRect> {
    super::sticky::screens(app)
        .into_iter()
        .map(|(_, rect)| rect)
        .collect()
}

/// Where the window goes: its kept frame, kept on a screen, or the next default spot.
fn frame_for(app: &AppHandle, kept: Option<PopFrame>, open: usize) -> Option<PopFrame> {
    let screens = screen_rects(app);
    match kept {
        Some(frame) => Some(pop::fit(frame, &screens)),
        None => screens
            .first()
            .map(|screen| pop::default_frame(*screen, open)),
    }
}

fn open_count(app: &AppHandle) -> usize {
    app.webview_windows()
        .keys()
        .filter(|label| label.starts_with(PREFIX))
        .count()
}

/// Shows the window of a note, making it when it is not open yet.
fn show(app: &AppHandle, note: &Note, kept: Option<PopFrame>) -> Result<(), AppError> {
    if let Some(window) = window_of(app, &note.id) {
        let _ = window.unminimize();
        let _ = window.show();
        return window.set_focus().map_err(AppError::storage);
    }
    let frame = frame_for(app, kept, open_count(app));
    let on_top = frame.is_some_and(|frame| frame.on_top);
    let title = if note.title.trim().is_empty() {
        "Pewit"
    } else {
        note.title.as_str()
    };
    let mut builder = WebviewWindowBuilder::new(
        app,
        label_for(&note.id),
        // The page starts with the pin shown right; it changes it through `note_window_set_on_top`.
        WebviewUrl::App(
            format!(
                "index.html?w=note&note={}&top={}",
                note.id,
                u8::from(on_top)
            )
            .into(),
        ),
    )
    .title(title)
    // The page draws the title row; the traffic lights sit on it.
    .title_bar_style(TitleBarStyle::Overlay)
    .hidden_title(true)
    .min_inner_size(pop::MIN_WIDTH, pop::MIN_HEIGHT)
    .max_inner_size(pop::MAX_WIDTH, pop::MAX_HEIGHT)
    .always_on_top(on_top)
    // Pewit takes no file drops; the handler would swallow the editor's own drag events.
    .disable_drag_drop_handler();
    builder = match frame {
        Some(frame) => builder
            .inner_size(frame.width, frame.height)
            .position(frame.x, frame.y),
        None => builder.inner_size(pop::DEFAULT_WIDTH, pop::DEFAULT_HEIGHT),
    };
    let window = builder.build().map_err(AppError::storage)?;

    if let Ok(mut windows) = app.state::<NoteWindows>().0.lock() {
        windows.insert(
            note.id.clone(),
            Entry {
                generation: 0,
                on_top,
            },
        );
    }
    let handle = app.clone();
    let id = note.id.clone();
    window.on_window_event(move |event| match event {
        // Closing is the page's: it saves the text first, then calls `notes_pop_in`. Quitting
        // Pewit closes nothing this way, so the note stays out for the next start.
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => schedule_save(&handle, &id),
        WindowEvent::Destroyed => {
            if let Ok(mut windows) = handle.state::<NoteWindows>().0.lock() {
                windows.remove(&id);
            }
        }
        _ => {}
    });
    window.set_focus().map_err(AppError::storage)
}

/// The window's frame now, in logical points, with its pin.
fn current_frame(app: &AppHandle, id: &str) -> Option<PopFrame> {
    let window = window_of(app, id)?;
    let scale = window.scale_factor().ok()?;
    let position: LogicalPosition<f64> = window.outer_position().ok()?.to_logical(scale);
    let size: LogicalSize<f64> = window.inner_size().ok()?.to_logical(scale);
    let on_top = app
        .state::<NoteWindows>()
        .0
        .lock()
        .ok()?
        .get(id)
        .is_some_and(|entry| entry.on_top);
    Some(PopFrame {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        on_top,
    })
}

fn services(app: &AppHandle) -> Arc<crate::services::Services> {
    Arc::clone(&app.state::<DataServices>().0)
}

fn persist(app: &AppHandle, id: &str) {
    let Some(frame) = current_frame(app, id) else {
        return;
    };
    if let Err(error) = services(app).notes_set_pop_frame(id, frame) {
        eprintln!("could not save the note window frame: {error:?}");
    }
}

/// Saves the frame once moves and resizes have stopped for a moment.
fn schedule_save(app: &AppHandle, id: &str) {
    let state = app.state::<NoteWindows>();
    let mine = {
        let Ok(mut windows) = state.0.lock() else {
            return;
        };
        let entry = windows.entry(id.to_owned()).or_default();
        entry.generation += 1;
        entry.generation
    };
    let handle = app.clone();
    let id = id.to_owned();
    std::thread::spawn(move || {
        std::thread::sleep(SAVE_DEBOUNCE);
        let latest = handle
            .state::<NoteWindows>()
            .0
            .lock()
            .ok()
            .and_then(|windows| windows.get(&id).map(|entry| entry.generation));
        if latest == Some(mine) {
            persist(&handle, &id);
        }
    });
}

/// Closes a note's window without asking, if it is open (the note was deleted or put back).
pub fn close(app: &AppHandle, id: &str) {
    if let Some(window) = window_of(app, id) {
        // `destroy` skips `CloseRequested`, so this does not put the note back a second time.
        let _ = window.destroy();
    }
}

/// Opens the windows of the notes that were out when Pewit quit. Call from `setup`.
pub fn restore(app: &AppHandle) {
    app.manage(NoteWindows::default());
    let popped = match services(app).notes_popped() {
        Ok(popped) => popped,
        Err(error) => {
            eprintln!("could not read the popped notes: {error:?}");
            return;
        }
    };
    for (note, frame) in popped {
        if let Err(error) = show(app, &note, frame) {
            eprintln!("could not reopen a popped note: {error:?}");
        }
    }
}

/// Pops a note out into its own window, or brings its window to the front.
#[tauri::command]
pub async fn notes_pop_out(app: AppHandle, id: String) -> Result<Note, AppError> {
    let (note, frame) = {
        let id = id.clone();
        run(&app, move |s| {
            Ok((s.notes_pop_out(&id)?, s.notes_pop_frame(&id)?))
        })
        .await?
    };
    if let Err(error) = show(&app, &note, frame) {
        // No window, so the note must not stay marked as out.
        let id = note.id.clone();
        let _ = run(&app, move |s| s.notes_pop_in(&id)).await;
        changed(&app, Entity::Note, vec![note.id.clone()]);
        return Err(error);
    }
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

/// Puts a popped note back in the list and closes its window.
#[tauri::command]
pub async fn notes_pop_in(app: AppHandle, id: String) -> Result<Note, AppError> {
    persist(&app, &id);
    let note = run(&app, move |s| s.notes_pop_in(&id)).await?;
    close(&app, &note.id);
    changed(&app, Entity::Note, vec![note.id.clone()]);
    Ok(note)
}

/// The popped note's own pin: keep its window above other windows, or not.
#[tauri::command]
pub async fn note_window_set_on_top(
    app: AppHandle,
    id: String,
    on_top: bool,
) -> Result<(), AppError> {
    let window = window_of(&app, &id).ok_or_else(|| AppError::not_found(Entity::Note))?;
    window
        .set_always_on_top(on_top)
        .map_err(AppError::storage)?;
    if let Ok(mut windows) = app.state::<NoteWindows>().0.lock() {
        windows.entry(id.clone()).or_default().on_top = on_top;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || persist(&handle, &id))
        .await
        .map_err(AppError::storage)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_label_of_a_note_window_is_valid() {
        let label = label_for("0193e7b0-5f3a-7c11-9d2e-1a2b3c4d5e6f");
        assert!(label.starts_with("note-"));
        assert!(
            label
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/' | ':'))
        );
    }
}
