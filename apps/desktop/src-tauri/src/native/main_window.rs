//! The Pewit (Settings) window, made when it is needed and destroyed when it is closed.
//!
//! A webview costs about 40 to 50 MB of memory (see `docs/PERFORMANCE.md`), and this window is
//! only used for the first-run setup and for Settings, so it does not exist while nobody looks at it.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "main";
const WIDTH: f64 = 960.0;
const HEIGHT: f64 = 680.0;
const MIN_WIDTH: f64 = 640.0;
const MIN_HEIGHT: f64 = 480.0;

/// Opens the window for the panels' Settings button. Async, because making a window from a
/// synchronous command can block the main thread.
#[tauri::command]
pub async fn settings_open(app: AppHandle) {
    open(&app);
}

/// Shows the window, making it first when it does not exist. A failure is reported and the app
/// goes on: the panels still work.
pub fn open(app: &AppHandle) {
    if let Err(error) = open_inner(app) {
        eprintln!("could not open the Pewit window: {error}");
    }
}

fn open_inner(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(LABEL) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Pewit")
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .build()?;
    window.set_focus()
}
