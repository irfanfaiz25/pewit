//! The menu bar icon and its menu: show or hide the panel, a new note or finding, start or end testing, open the Pewit window, quit.
//!
//! The icon is a template image (black with transparency), so macOS tints it for light and dark
//! menu bars.

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};

use crate::domain::findings::taking::Taking;
use crate::native::{finding_card, main_window, note_window, shortcut, testing};

const ICON: &[u8] = include_bytes!("../../icons/tray.png");
const TOGGLE: &str = "toggle";
const NEW_NOTE: &str = "new-note";
const NEW_FINDING: &str = "new-finding";
const NEW_RECORDING: &str = "new-recording";
const TESTING: &str = "testing";
const OPEN: &str = "open";

/// The item that starts or ends a testing session, with its words for both.
struct TestingItem {
    item: MenuItem<Wry>,
    start: &'static str,
    finish: &'static str,
}

/// The menu labels for a language code (`id` or anything else for English).
fn labels(language: &str) -> [&'static str; 8] {
    if language.starts_with("id") {
        [
            "Tampilkan atau sembunyikan panel",
            "Catatan baru",
            "Temuan baru",
            "Temuan dengan rekaman",
            "Mulai menguji…",
            "Akhiri pengujian",
            "Buka jendela Pewit",
            "Keluar dari Pewit",
        ]
    } else {
        [
            "Show or hide the panel",
            "New note",
            "New finding",
            "Finding with a recording",
            "Start testing…",
            "Finish testing",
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
    let [
        toggle,
        new_note,
        new_finding,
        new_recording,
        start,
        finish,
        open,
        quit,
    ] = labels(language);
    let testing_item = MenuItem::with_id(app, TESTING, start, true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, TOGGLE, toggle, true, None::<&str>)?,
            &MenuItem::with_id(app, NEW_NOTE, new_note, true, None::<&str>)?,
            &MenuItem::with_id(app, NEW_FINDING, new_finding, true, None::<&str>)?,
            &MenuItem::with_id(app, NEW_RECORDING, new_recording, true, None::<&str>)?,
            &testing_item,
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
            NEW_FINDING => finding_card::start(app, Taking::Picture),
            NEW_RECORDING => finding_card::start(app, Taking::Recording),
            TESTING => testing::from_menu(app),
            OPEN => main_window::open(app),
            _ => {}
        })
        .build(app)?;
    app.manage(TestingItem {
        item: testing_item,
        start,
        finish,
    });
    // One may have been on when Pewit quit.
    testing::tray_soon(app);
    Ok(())
}

/// Makes the item say what a click does now.
pub fn show_testing(app: &AppHandle, on: bool) {
    let Some(testing) = app.try_state::<TestingItem>() else {
        return;
    };
    let words = if on { testing.finish } else { testing.start };
    if let Err(error) = testing.item.set_text(words) {
        eprintln!("could not change the menu bar item: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_follow_the_language() {
        assert_eq!(labels("id")[7], "Keluar dari Pewit");
        assert_eq!(labels("id-ID")[0], "Tampilkan atau sembunyikan panel");
        assert_eq!(labels("en")[7], "Quit Pewit");
        assert_eq!(labels("id")[5], "Akhiri pengujian");
        assert_eq!(labels("fr")[1], "New note");
    }

    #[test]
    fn the_icon_is_a_png() {
        assert_eq!(&ICON[1..4], b"PNG");
    }
}
