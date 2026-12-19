//! The notch panel: a borderless, non-activating panel that sits in the menu bar area.
//!
//! One window changes its frame between three states (collapsed, peek, expanded). Rust owns the
//! frame; the UI animates its content inside it. All coordinates are logical points with the
//! origin at the top-left of the primary display, which is what Tauri expects.

#![allow(unsafe_code)] // `tauri_panel!` expands to AppKit calls.
#![allow(clippy::unused_unit)] // expansion detail of `tauri_panel!`.

use std::sync::Mutex;

use objc2_app_kit::NSScreen;
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, State, WebviewUrl,
};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask, TrackingAreaOptions,
    tauri_panel,
};

const PANEL_LABEL: &str = "notch";
/// Event the UI listens to; payload is `true` when the pointer enters the panel, `false` on exit.
const POINTER_EVENT: &str = "notch://pointer";
/// Room for text on each side of the notch in the peek strip ("12 today" and a time fit). The
/// strip used to be a fixed 420 pt wide, which covered about 113 pt of menu bar items on each
/// side of a 221 pt notch (KI-002); this covers `PEEK_SIDE + EAR`, about 94 pt.
const PEEK_SIDE: f64 = 80.0;
const PEEK_EXTRA_HEIGHT: f64 = 2.0;
/// The closed pill (D-107): a little room on each side of the notch for a dot and a count. Small, so
/// it covers few menu bar items; the words are in the peek, which the pointer opens.
const PILL_SIDE: f64 = 44.0;
/// Radius of the concave top corners ("ears") that blend the panel into the menu bar. The window
/// of the peek and expanded states is this much wider than the visible body on each side.
const EAR: f64 = 14.0;
// Each side of the notch holds the tabs on the left and the Space, search, scan and Settings on
// the right; 640 leaves the right side room for them (it was clipped at 560).
const EXPANDED_WIDTH: f64 = 640.0;
/// The height of the open panel's black body (the shape). The window is `DOCK_SPACE` taller.
const EXPANDED_HEIGHT: f64 = 440.0;
/// Room under the open panel for the floating dock (D-100): a 12 pt gap, the dock (48 pt) and 30 pt
/// of air under it, so its shadow fades out inside the window instead of being cut off at the edge. The page draws it in the transparent part of the window, outside the shape.
const DOCK_SPACE: f64 = 90.0;
/// The island (D-073): the visible body is this wide, and a row this high hangs under the notch.
const ISLAND_WIDTH: f64 = 360.0;
pub const ISLAND_ROW: f64 = super::island_panel::ROW;
/// Size used on Macs without a notch (sticky mode will replace this later).
const FALLBACK_NOTCH: (f64, f64) = (200.0, 32.0);

tauri_panel! {
    panel!(NotchPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false
        }
        with: {
            // Native tracking keeps hover working while Pewit is not the active app, which
            // WebView mouse events do not.
            tracking_area: {
                options: TrackingAreaOptions::new()
                    .active_always()
                    .mouse_entered_and_exited(),
                auto_resize: true
            }
        }
    })

    panel_event!(NotchPanelEvents {
        window_did_resign_key(notification: &NSNotification) -> ()
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where the notch is and the window frame for each state.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotchLayout {
    pub has_notch: bool,
    /// Concave top-corner radius; the peek and expanded frames already include it on both sides.
    pub ear: f64,
    pub collapsed: Rect,
    pub peek: Rect,
    /// The notch a little wider, with a dot and a count, while something needs the person (D-107).
    pub pill: Rect,
    /// The open panel's window: its black body is `expanded.height - dock` high, the floating
    /// dock is drawn in the `dock` points under it.
    pub expanded: Rect,
    /// Height of the area under the open panel's body that holds the floating dock.
    pub dock: f64,
    /// A message growing out of the notch (D-073); its frame includes the ears like peek's.
    pub island: Rect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotchState {
    Collapsed,
    Pill,
    Peek,
    Expanded,
    Island,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NotchError {
    PanelMissing,
    LayoutMissing,
}

/// Pure geometry: frames for each state, centered under the notch and glued to the top edge.
pub fn layout_from(has_notch: bool, notch: Rect) -> NotchLayout {
    let center_x = notch.x + notch.width / 2.0;
    let centered = |width: f64, height: f64| Rect {
        x: center_x - width / 2.0,
        y: notch.y,
        width,
        height,
    };
    NotchLayout {
        has_notch,
        ear: EAR,
        // The collapsed window must not exceed the notch, or it would block menu bar items.
        collapsed: centered(notch.width, notch.height),
        peek: centered(
            notch.width + 2.0 * PEEK_SIDE + 2.0 * EAR,
            notch.height + PEEK_EXTRA_HEIGHT,
        ),
        pill: centered(notch.width + 2.0 * PILL_SIDE + 2.0 * EAR, notch.height),
        expanded: centered(EXPANDED_WIDTH + 2.0 * EAR, EXPANDED_HEIGHT + DOCK_SPACE),
        dock: DOCK_SPACE,
        // Never narrower than the peek strip, so the island always reads as the notch growing.
        island: centered(
            ISLAND_WIDTH.max(notch.width + 2.0 * PEEK_SIDE) + 2.0 * EAR,
            notch.height + ISLAND_ROW,
        ),
    }
}

/// Reads the notch from the displays. Must run on the main thread.
fn detect(mtm: MainThreadMarker) -> (bool, Rect) {
    let screens = NSScreen::screens(mtm);
    let count = screens.count();
    if count == 0 {
        return (false, fallback_rect(0.0, 0.0, 1440.0));
    }
    let primary_height = screens.objectAtIndex(0).frame().size.height;
    // Debug builds can pretend there is no notch, to test the sticky fallback on a notch Mac.
    let pretend_no_notch =
        cfg!(debug_assertions) && std::env::var_os("PEWIT_FORCE_NO_NOTCH").is_some();

    for index in 0..count {
        if pretend_no_notch {
            break;
        }
        let screen = screens.objectAtIndex(index);
        let top_inset = screen.safeAreaInsets().top;
        if top_inset <= 0.0 {
            continue;
        }
        let left = screen.auxiliaryTopLeftArea();
        let right = screen.auxiliaryTopRightArea();
        let frame = screen.frame();
        let notch_left = left.origin.x + left.size.width;
        let notch_right = right.origin.x;
        if notch_right > notch_left {
            return (
                true,
                Rect {
                    x: notch_left,
                    // Convert from AppKit (bottom-left origin) to top-left of the primary display.
                    y: primary_height - (frame.origin.y + frame.size.height),
                    width: notch_right - notch_left,
                    height: top_inset,
                },
            );
        }
    }

    let first = screens.objectAtIndex(0).frame();
    (false, fallback_rect(first.origin.x, 0.0, first.size.width))
}

fn fallback_rect(screen_x: f64, top: f64, screen_width: f64) -> Rect {
    Rect {
        x: screen_x + (screen_width - FALLBACK_NOTCH.0) / 2.0,
        y: top,
        width: FALLBACK_NOTCH.0,
        height: FALLBACK_NOTCH.1,
    }
}

/// How often the displays are looked at for a change (a display plugged in or out, a new
/// resolution, the lid opened or closed). A look is a few reads of the screen list, so this is cheap.
const DISPLAY_POLL: std::time::Duration = std::time::Duration::from_secs(2);
/// Sent to the notch page when the layout changed; the payload is the new `NotchLayout`.
const LAYOUT_EVENT: &str = "notch://layout";

pub struct NotchLayoutState(Mutex<NotchLayout>);

impl NotchLayoutState {
    /// Whether this Mac has a hardware notch (false when the layout cannot be read).
    /// The layout in use (`None` only when its lock was poisoned).
    pub fn current(&self) -> Option<NotchLayout> {
        self.0.lock().ok().map(|layout| *layout)
    }

    pub fn has_notch(&self) -> bool {
        self.0
            .lock()
            .map(|layout| layout.has_notch)
            .unwrap_or(false)
    }
}

/// Reads the displays and stores the layout. Call from the Tauri `setup` hook (main thread).
/// Whether the Mac has a notch decides which panels are shown, so this runs before `create`.
pub fn prepare(app: &AppHandle) -> Result<NotchLayout, Box<dyn std::error::Error>> {
    let mtm = MainThreadMarker::new().ok_or("the notch layout must be read on the main thread")?;
    let (has_notch, notch) = detect(mtm);
    let layout = layout_from(has_notch, notch);
    app.manage(NotchLayoutState(Mutex::new(layout)));
    Ok(layout)
}

/// Reads the displays again; when the layout is not the one in use, stores it and tells the page,
/// which moves the panel. Main thread.
fn refresh_layout(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let (has_notch, notch) = detect(mtm);
    let next = layout_from(has_notch, notch);
    let Some(state) = app.try_state::<NotchLayoutState>() else {
        return;
    };
    {
        let mut current = state
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if *current == next {
            return;
        }
        *current = next;
    }
    let _ = app.emit_to(PANEL_LABEL, LAYOUT_EVENT, next);
}

/// Keeps the notch layout in step with the displays (KI-008). Only worth running while the notch
/// panel exists.
pub fn watch_displays(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pewit-displays".into())
        .spawn(move || {
            loop {
                std::thread::sleep(DISPLAY_POLL);
                let handle = app.clone();
                if app
                    .run_on_main_thread(move || refresh_layout(&handle))
                    .is_err()
                {
                    return; // the app is closing
                }
            }
        });
    if let Err(error) = spawned {
        eprintln!("could not watch the displays: {error}");
    }
}

/// Creates the notch panel from the layout `prepare` returned.
pub fn create(app: &AppHandle, layout: NotchLayout) -> Result<(), Box<dyn std::error::Error>> {
    let frame = layout.collapsed;
    let panel = PanelBuilder::<_, NotchPanel>::new(app, PANEL_LABEL)
        .url(WebviewUrl::App("index.html?w=notch".into()))
        .title("Pewit notch")
        .position(Position::Logical(LogicalPosition::new(frame.x, frame.y)))
        .size(Size::Logical(LogicalSize::new(frame.width, frame.height)))
        // Above the menu bar so it can sit in and over it.
        .level(PanelLevel::Custom(26))
        .has_shadow(false)
        .transparent(true)
        .hides_on_deactivate(false)
        .accepts_mouse_moved_events(true)
        .add_style_mask(StyleMask::empty().nonactivating_panel())
        .collection_behavior(
            CollectionBehavior::new()
                .can_join_all_spaces()
                .stationary()
                .ignores_cycle()
                .full_screen_auxiliary(),
        )
        .with_window(|window| {
            window
                .decorations(false)
                .transparent(true)
                .resizable(false)
                .skip_taskbar(true)
                // The first click on an inactive panel must act, not just activate it.
                .accept_first_mouse(true)
                // Pewit takes no file drops. The handler would swallow the drag events of the
                // page itself, so reordering a todo by dragging would never start.
                .disable_drag_drop_handler()
        })
        .build()?;

    let events = NotchPanelEvents::new();
    let handle = app.clone();
    events.on_mouse_entered(move |_| {
        let _ = handle.emit_to(PANEL_LABEL, POINTER_EVENT, true);
    });
    let handle = app.clone();
    events.on_mouse_exited(move |_| {
        let _ = handle.emit_to(PANEL_LABEL, POINTER_EVENT, false);
    });
    panel.set_event_handler(Some(events.as_ref()));
    // AppKit keeps only a weak reference to a window delegate, and the panel lives as long as
    // the app, so the handler is intentionally leaked once.
    std::mem::forget(events);

    panel.show();
    Ok(())
}

#[tauri::command]
pub fn notch_layout(layout: State<'_, NotchLayoutState>) -> Result<NotchLayout, NotchError> {
    layout
        .0
        .lock()
        .map(|guard| *guard)
        .map_err(|_| NotchError::LayoutMissing)
}

/// Turns a top-left frame (Tauri's coordinates) into AppKit's, whose origin is the bottom-left of
/// the primary display.
fn appkit_rect(frame: Rect, primary_height: f64) -> NSRect {
    NSRect::new(
        NSPoint::new(frame.x, primary_height - frame.y - frame.height),
        NSSize::new(frame.width, frame.height),
    )
}

#[tauri::command]
pub fn notch_set_state(
    app: AppHandle,
    layout: State<'_, NotchLayoutState>,
    state: NotchState,
) -> Result<(), NotchError> {
    let layout = layout
        .0
        .lock()
        .map(|guard| *guard)
        .map_err(|_| NotchError::LayoutMissing)?;
    let frame = match state {
        NotchState::Collapsed => layout.collapsed,
        NotchState::Pill => layout.pill,
        NotchState::Peek => layout.peek,
        NotchState::Expanded => layout.expanded,
        NotchState::Island => layout.island,
    };
    app.get_webview_window(PANEL_LABEL)
        .ok_or(NotchError::PanelMissing)?;

    // Move and resize in one `setFrame:display:`. Setting the position and then the size is two
    // AppKit frame changes, and the screen shows the one in between: the narrower frame's origin
    // with the old width, so the whole shape jumps sideways for a frame and is clipped on the
    // other side (the flicker on both sides of the notch when the pill closes).
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let Some(screen_height) = super::island_panel::primary_height(mtm) else {
            return;
        };
        if let Ok(panel) = handle.get_webview_panel(PANEL_LABEL) {
            panel
                .as_panel()
                .setFrame_display(appkit_rect(frame, screen_height), true);
        }
    })
    .map_err(|_| NotchError::PanelMissing)?;

    // An expanded panel must be the key window so Esc and click-away work, also when it was
    // opened by code (for example after a capture) and not by a click.
    if state == NotchState::Expanded {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Ok(panel) = handle.get_webview_panel(PANEL_LABEL) {
                panel.make_key_and_order_front();
            }
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notch() -> Rect {
        Rect {
            x: 791.0,
            y: 0.0,
            width: 221.0,
            height: 38.0,
        }
    }

    #[test]
    fn a_different_notch_or_display_gives_a_different_layout() {
        let moved = Rect {
            x: 700.0,
            ..notch()
        };
        assert_ne!(layout_from(true, notch()), layout_from(true, moved));
        assert_ne!(layout_from(true, notch()), layout_from(false, notch()));
        assert_eq!(layout_from(true, notch()), layout_from(true, notch()));
    }

    #[test]
    fn appkit_rect_keeps_the_top_edge_on_the_top_of_the_display() {
        let rect = appkit_rect(notch(), 982.0);
        assert!((rect.origin.x - 791.0).abs() < f64::EPSILON);
        assert!((rect.origin.y - (982.0 - 38.0)).abs() < f64::EPSILON);
        assert!((rect.size.width - 221.0).abs() < f64::EPSILON);
        assert!((rect.size.height - 38.0).abs() < f64::EPSILON);
    }

    #[test]
    fn collapsed_frame_matches_the_notch() {
        let layout = layout_from(true, notch());
        assert_eq!(layout.collapsed, notch());
    }

    #[test]
    fn every_state_is_centered_on_the_notch_and_glued_to_the_top() {
        let layout = layout_from(true, notch());
        let center = 791.0 + 221.0 / 2.0;
        for frame in [
            layout.collapsed,
            layout.pill,
            layout.peek,
            layout.expanded,
            layout.island,
        ] {
            assert!((frame.x + frame.width / 2.0 - center).abs() < f64::EPSILON);
            assert!(frame.y.abs() < f64::EPSILON);
        }
    }

    #[test]
    fn states_grow_from_collapsed_to_expanded() {
        let layout = layout_from(true, notch());
        assert!(layout.peek.width > layout.collapsed.width);
        assert!(layout.expanded.width > layout.peek.width);
        assert!(layout.expanded.height > layout.peek.height);
    }

    #[test]
    fn peek_and_expanded_leave_room_for_the_ears_but_collapsed_does_not() {
        let layout = layout_from(true, notch());
        assert!(
            (layout.peek.width - (notch().width + 2.0 * PEEK_SIDE + 2.0 * EAR)).abs()
                < f64::EPSILON
        );
        assert!((layout.expanded.width - (EXPANDED_WIDTH + 2.0 * EAR)).abs() < f64::EPSILON);
        assert_eq!(layout.collapsed.width, notch().width);
        assert!(layout.ear > 0.0);
    }

    #[test]
    fn the_pill_is_between_the_notch_and_the_peek_and_as_tall_as_the_notch() {
        let layout = layout_from(true, notch());
        assert!(layout.pill.width > layout.collapsed.width);
        assert!(layout.pill.width < layout.peek.width);
        assert!((layout.pill.height - notch().height).abs() < f64::EPSILON);
        // It covers at most 60 pt of menu bar on each side, ears included.
        assert!((layout.pill.width - layout.collapsed.width) / 2.0 <= 60.0);
    }

    #[test]
    fn the_peek_covers_less_menu_bar_than_before() {
        // KI-002: it covered (420 - notch) / 2 + ear on each side; now PEEK_SIDE + ear.
        let layout = layout_from(true, notch());
        let covered = (layout.peek.width - layout.collapsed.width) / 2.0;
        assert!(covered <= 95.0, "{covered} pt each side");
        assert!(covered < (420.0 - notch().width) / 2.0 + EAR);
    }

    #[test]
    fn the_island_hangs_a_row_under_the_notch_and_is_at_least_as_wide_as_the_peek() {
        for has_notch in [true, false] {
            let outline = if has_notch {
                notch()
            } else {
                fallback_rect(0.0, 0.0, 1440.0)
            };
            let layout = layout_from(has_notch, outline);
            assert!((layout.island.height - (outline.height + ISLAND_ROW)).abs() < f64::EPSILON);
            assert!(layout.island.width >= layout.peek.width);
            assert!(layout.island.width < layout.expanded.width);
        }
    }

    #[test]
    fn the_open_window_has_room_for_the_dock_under_the_body() {
        let layout = layout_from(true, notch());
        assert!((layout.expanded.height - (EXPANDED_HEIGHT + layout.dock)).abs() < f64::EPSILON);
        assert!(layout.dock > 0.0);
        // The island and the peek stay as tall as they were: they have no dock.
        assert!(layout.island.height < layout.expanded.height - layout.dock);
    }

    #[test]
    fn fallback_is_centered_on_the_screen() {
        let rect = fallback_rect(0.0, 0.0, 1440.0);
        assert!((rect.x + rect.width / 2.0 - 720.0).abs() < f64::EPSILON);
    }
}
