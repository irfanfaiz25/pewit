//! The menu bar icon and its menu: show or hide the panel, a new note or finding, open the Pewit window, quit.
//!
//! The icon is a template image (black with transparency), so macOS tints it for light and dark
//! menu bars.

use tauri::AppHandle;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;

use crate::native::{finding_card, main_window, note_window, shortcut};

const ICON: &[u8] = include_bytes!("../../icons/tray.png");
const TOGGLE: &str = "toggle";
const NEW_NOTE: &str = "new-note";
const NEW_FINDING: &str = "new-finding";
const OPEN: &str = "open";

/// The menu labels for a language code (`id` or anything else for English).
fn labels(language: &str) -> [&'static str; 5] {
    if language.starts_with("id") {
        [
            "Tampilkan atau sembunyikan panel",
            "Catatan baru",
            "Temuan baru",
            "Buka jendela Pewit",
            "Keluar dari Pewit",
        ]
    } else {
        [
            "Show or hide the panel",
            "New note",
            "New finding",
            "Open the Pewit window",
            "Quit Pewit",
        ]
    }
}

/// Adds the icon to the menu bar. A failure is reported; the app works without the icon.
pub fn create(app: &AppHandle, language: &str) {
    if let Err(error) = build(app, language) {
        eprintln!("could not create the menu bar icon: {error}");
    }
}

fn build(app: &AppHandle, language: &str) -> tauri::Result<()> {
    let [toggle, new_note, new_finding, open, quit] = labels(language);
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, TOGGLE, toggle, true, None::<&str>)?,
            &MenuItem::with_id(app, NEW_NOTE, new_note, true, None::<&str>)?,
            &MenuItem::with_id(app, NEW_FINDING, new_finding, true, None::<&str>)?,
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
            NEW_NOTE => note_window::new_out(app),
            NEW_FINDING => finding_card::start(app),
            OPEN => main_window::open(app),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_follow_the_language() {
        assert_eq!(labels("id")[4], "Keluar dari Pewit");
        assert_eq!(labels("id-ID")[0], "Tampilkan atau sembunyikan panel");
        assert_eq!(labels("en")[4], "Quit Pewit");
        assert_eq!(labels("fr")[1], "New note");
    }

    #[test]
    fn the_icon_is_a_png() {
        assert_eq!(&ICON[1..4], b"PNG");
    }
}
