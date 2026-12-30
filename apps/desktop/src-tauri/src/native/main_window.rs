//! The Pewit (Settings) window, made when it is needed and destroyed when it is closed.
//!
//! A webview costs about 40 to 50 MB of memory (see `docs/PERFORMANCE.md`), and this window is
//! only used for the first-run setup and for Settings, so it does not exist while nobody looks at it.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "main";
/// Tells an open window which section to show.
const SECTION_EVENT: &str = "settings://section";
const WIDTH: f64 = 960.0;
const HEIGHT: f64 = 680.0;
const MIN_WIDTH: f64 = 640.0;
const MIN_HEIGHT: f64 = 480.0;

/// Opens the window for the panels' Settings button. Async, because making a window from a
/// synchronous command can block the main thread.
#[tauri::command]
pub async fn settings_open(app: AppHandle, section: Option<String>) {
    open_at(&app, section.as_deref().filter(|name| is_section(name)));
}

/// A section goes into the page's address, so only a plain word does. The page knows which sections there are.
fn is_section(name: &str) -> bool {
    !name.is_empty() && name.len() <= 20 && name.bytes().all(|byte| byte.is_ascii_lowercase())
}

/// Shows the window, making it first when it does not exist. A failure is reported and the app
/// goes on: the panels still work.
pub fn open(app: &AppHandle) {
    open_at(app, None);
}

/// Shows the window on a section of Settings.
pub fn open_at(app: &AppHandle, section: Option<&str>) {
    if let Err(error) = open_inner(app, section) {
        eprintln!("could not open the Pewit window: {error}");
    }
}

fn open_inner(app: &AppHandle, section: Option<&str>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(LABEL) {
        window.unminimize()?;
        window.show()?;
        if let Some(section) = section {
            app.emit_to(LABEL, SECTION_EVENT, section)?;
        }
        return window.set_focus();
    }
    let page = section.map_or_else(
        || "index.html".to_owned(),
        |section| format!("index.html?section={section}"),
    );
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App(page.into()))
        .title("Pewit")
        .inner_size(WIDTH, HEIGHT)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .build()?;
    window.set_focus()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_plain_word_names_a_section() {
        assert!(is_section("prayer"));
        for bad in [
            "",
            "a b",
            "../x",
            "a&w=notch",
            "Prayer",
            "aaaaaaaaaaaaaaaaaaaaaaaaa",
        ] {
            assert!(!is_section(bad), "{bad}");
        }
    }
}
