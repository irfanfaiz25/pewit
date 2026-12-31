//! Picture or recording, while the person chooses a part of the screen for a new finding (D-215): 1 is a picture, 2 a
//! recording, and a hint low on the screen says so.
//!
//! The crosshair for a picture belongs to macOS and takes every click, so the hint is only looked at, and the keys are
//! global shortcuts. Both are there until the person begins to select: from then on the digits belong to the app in front
//! again, and the hint is not in the picture.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use objc2_app_kit::NSEvent;
use tauri::{AppHandle, Emitter, Manager};
use tauri_nspanel::{ManagerExt, PanelLevel};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

use super::finding_card::{build, on_main, pointer, screens, take_down};
use super::recording;
use crate::domain::findings::recording::area::Area;
use crate::domain::findings::taking::{self, Taking};
use crate::domain::placement::{Placement, ScreenRect};

const LABEL: &str = "taking";
/// Tells the hint what is taken now.
const CHANGED_EVENT: &str = "taking://changed";
const KEYS: [(Code, Taking); 2] = [
    (Code::Digit1, Taking::Picture),
    (Code::Digit2, Taking::Recording),
];
/// How often it is looked whether the person has begun. Shorter than any drag.
const LOOK_EVERY: Duration = Duration::from_millis(15);

struct Asked {
    taking: Mutex<Taking>,
    /// Another one can still be chosen.
    open: AtomicBool,
}

impl Asked {
    fn taking(&self) -> Taking {
        *self.taking.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether that is a change.
    fn choose(&self, taking: Taking) -> bool {
        if !self.open.load(Ordering::SeqCst) {
            return false;
        }
        let mut now = self.taking.lock().unwrap_or_else(PoisonError::into_inner);
        std::mem::replace(&mut *now, taking) != taking
    }
}

/// The choice that is open now, for the page of the hint and for what has to stay clear of it.
#[derive(Default)]
pub struct Hint(Mutex<Option<(Arc<Asked>, Placement)>>);

impl Hint {
    fn set(&self, now: Option<(Arc<Asked>, Placement)>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = now;
    }

    fn get(&self) -> Option<(Taking, Placement)> {
        let now = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        now.as_ref().map(|(asked, place)| (asked.taking(), *place))
    }

    /// The part of a display it covers.
    pub(super) fn on(&self, display: ScreenRect) -> Option<Area> {
        let (_, place) = self.get()?;
        let area = Area {
            x: place.x - display.x,
            y: place.y - display.y,
            width: place.width,
            height: place.height,
        };
        let inside =
            (0.0..display.width).contains(&area.x) && (0.0..display.height).contains(&area.y);
        inside.then_some(area)
    }
}

/// The choice between the two, until it is dropped.
pub struct Choice(Arc<Asked>);

impl Choice {
    /// Offers it, with `taking` to begin with. Everything that needs the main thread happens beside the crosshair, which
    /// does not wait for it.
    pub fn offer(app: &AppHandle, taking: Taking) -> Self {
        let asked = Arc::new(Asked {
            taking: Mutex::new(taking),
            open: AtomicBool::new(true),
        });
        let (app, shared) = (app.clone(), Arc::clone(&asked));
        std::thread::spawn(move || attend(&app, &shared));
        Self(asked)
    }

    pub fn taking(&self) -> Taking {
        self.0.taking()
    }

    /// For what cannot hold on to the choice: whether something else than `taking` is wanted by now.
    pub fn left(&self, taking: Taking) -> impl Fn() -> bool + Send + 'static {
        let asked = Arc::clone(&self.0);
        move || asked.taking() != taking
    }
}

impl Drop for Choice {
    fn drop(&mut self) {
        self.0.open.store(false, Ordering::SeqCst);
    }
}

/// Takes both keys, or none: a hint that is half true helps nobody. One at a time, because the plugin holds a lock that
/// its key handler needs while it registers several.
fn take_keys(app: &AppHandle, asked: &Arc<Asked>) -> bool {
    let taken = KEYS.into_iter().all(|(key, taking)| {
        let asked = Arc::clone(asked);
        app.global_shortcut()
            .on_shortcut(Shortcut::new(None, key), move |app, _, event| {
                if event.state() == ShortcutState::Pressed && asked.choose(taking) {
                    let _ = app.emit_to(LABEL, CHANGED_EVENT, taking);
                }
            })
            .inspect_err(|error| eprintln!("could not take the key of {taking:?}: {error}"))
            .is_ok()
    });
    if !taken {
        give_keys_back(app);
    }
    taken
}

fn give_keys_back(app: &AppHandle) {
    for (key, _) in KEYS {
        // One that was not taken is no matter.
        let _ = app.global_shortcut().unregister(Shortcut::new(None, key));
    }
}

/// Follows the choice from the first moment to the last. Not on the main thread, which it waits for.
fn attend(app: &AppHandle, asked: &Arc<Asked>) {
    if !take_keys(app, asked) {
        return;
    }
    let shown = Arc::clone(asked);
    on_main(app, move |app| show(app, shown));
    while asked.open.load(Ordering::SeqCst) {
        if NSEvent::pressedMouseButtons() != 0 || recording::has_begun(app) {
            asked.open.store(false, Ordering::SeqCst);
            break;
        }
        if asked.taking() == Taking::Picture {
            // Asked each time: the panels to choose on may only be on their way.
            recording::leave(app);
        }
        std::thread::sleep(LOOK_EVERY);
    }
    on_main(app, |app| {
        app.state::<Hint>().set(None);
        // Out of sight at once; taking it down may take longer.
        if let Ok(panel) = app.get_webview_panel(LABEL) {
            panel.hide();
        }
        take_down(app, LABEL);
    });
    give_keys_back(app);
}

/// On the main thread.
fn show(app: &AppHandle, asked: Arc<Asked>) {
    let Some(place) = taking::hint(pointer(app), &screens(app)) else {
        return;
    };
    app.state::<Hint>().set(Some((asked, place)));
    let page = "index.html?w=record&view=taking".to_owned();
    // Above the crosshair of macOS.
    build(app, LABEL, page, place, PanelLevel::ScreenSaver);
    if let Ok(panel) = app.get_webview_panel(LABEL) {
        panel.set_has_shadow(false);
        panel.set_ignores_mouse_events(true);
        panel.order_front_regardless();
    }
}

/// What is taken now, for the hint.
#[tauri::command]
pub fn taking_now(app: AppHandle) -> Option<Taking> {
    app.state::<Hint>().get().map(|(taking, _)| taking)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(taking: Taking) -> Arc<Asked> {
        Arc::new(Asked {
            taking: Mutex::new(taking),
            open: AtomicBool::new(true),
        })
    }

    #[test]
    fn the_other_one_is_wanted_after_its_key_and_not_once_it_is_too_late() {
        let choice = Choice(asked(Taking::Picture));
        let left = choice.left(Taking::Picture);
        assert!(!choice.0.choose(Taking::Picture) && !left());
        assert!(choice.0.choose(Taking::Recording) && left());
        assert_eq!(choice.taking(), Taking::Recording);
        choice.0.open.store(false, Ordering::SeqCst);
        assert!(!choice.0.choose(Taking::Picture));
        assert_eq!(choice.taking(), Taking::Recording);
    }

    #[test]
    fn it_covers_a_part_of_its_own_display_only() {
        let hint = Hint::default();
        let display = |x| ScreenRect {
            x,
            y: 0.0,
            width: 1000.0,
            height: 600.0,
        };
        assert_eq!(hint.on(display(0.0)), None);
        let place = Placement {
            x: 1384.0,
            y: 536.0,
            width: 232.0,
            height: 40.0,
        };
        hint.set(Some((asked(Taking::Recording), place)));
        assert_eq!(hint.on(display(0.0)), None);
        assert_eq!(
            hint.on(display(1000.0)).map(|area| (area.x, area.y)),
            Some((384.0, 536.0))
        );
    }
}
