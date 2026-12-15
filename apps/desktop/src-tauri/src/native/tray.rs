//! The menu bar icon and its menu: show or hide the panel, open the Pewit window, quit.
//!
//! The icon is a template image (black with transparency), so macOS tints it for light and dark
//! menu bars.

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

use crate::native::shortcut;

const ICON: &[u8] = include_bytes!("../../icons/tray.png");
const TOGGLE: &str = "toggle";
const OPEN: &str = "open";

/// The menu labels for a language code (`id` or anything else for English).
fn labels(language: &str) -> (&'static str, &'static str, &'static str) {
    if language.starts_with("id") {
        (
            "Tampilkan atau sembunyikan panel",
            "Buka jendela Pewit",
            "Keluar dari Pewit",
        )
    } else {
        (
            "Show or hide the panel",
            "Open the Pewit window",
            "Quit Pewit",
        )
    }
}

/// Adds the icon to the menu bar. A failure is reported; the app works without the icon.
pub fn create(app: &AppHandle, language: &str) {
    if let Err(error) = build(app, language) {
        eprintln!("could not create the menu bar icon: {error}");
    }
}

fn build(app: &AppHandle, language: &str) -> tauri::Result<()> {
    let (toggle, open, quit) = labels(language);
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, TOGGLE, toggle, true, None::<&str>)?,
            &MenuItem::with_id(app, OPEN, open, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(quit))?,
        ],
    )?;
    TrayIconBuilder::with_id("main")
        .icon(Image::from_bytes(ICON)?)
        .icon_as_template(true)
        .tooltip("Pewit")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            TOGGLE => shortcut::toggle_panel(app),
            OPEN => show_main_window(app),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_follow_the_language() {
        assert_eq!(labels("id").2, "Keluar dari Pewit");
        assert_eq!(labels("id-ID").0, "Tampilkan atau sembunyikan panel");
        assert_eq!(labels("en").2, "Quit Pewit");
        assert_eq!(labels("fr").2, "Quit Pewit");
    }

    #[test]
    fn the_icon_is_a_png() {
        assert_eq!(&ICON[1..4], b"PNG");
    }
}
