//! The notch panel: a borderless, non-activating panel that sits in the menu bar area.
//!
//! One window with a fixed frame, the largest state's (D-108); a state (collapsed, pill, peek,
//! expanded, island) only moves the zone that takes the pointer. Rust owns the frames; the UI
//! animates the shape inside the window. All coordinates are logical points with the
//! origin at the top-left of the primary display, which is what Tauri expects.

#![allow(unsafe_code)] // `tauri_panel!` expands to AppKit calls.
#![allow(clippy::unused_unit)] // expansion detail of `tauri_panel!`.

use std::sync::Mutex;

use objc2_app_kit::NSScreen;

use crate::commands::run;
use crate::domain::error::AppError;
use crate::domain::hover::NotchHover;
use crate::domain::island_modules::IslandModules;
use crate::domain::pill::{self, NotchStyle};
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, State, WebviewUrl,
};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask, tauri_panel,
};

const PANEL_LABEL: &str = "notch";
/// Event the UI listens to; payload is `true` when the pointer enters the panel, `false` on exit.
const POINTER_EVENT: &str = "notch://pointer";
/// Sent to the page when the menu bar of a full-screen app slides down over the closed notch (D-113).
const MENU_BAR_EVENT: &str = "notch://menubar";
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
/// The least height the open panel's body is drawn at when its height follows the tab (D-115).
const MIN_BODY: f64 = 120.0;
/// Room under the open panel for the floating dock (D-100): a 12 pt gap, the dock (48 pt) and 30 pt
/// of air under it, so its shadow fades out inside the window instead of being cut off at the edge. The page draws it in the transparent part of the window, outside the shape.
const DOCK_SPACE: f64 = 90.0;
/// The island (D-073): the visible body is this wide, and a row this high hangs under the notch.
const ISLAND_WIDTH: f64 = 360.0;
/// The message of a new track (D-143) is larger, as the album is its point.
const TRACK_WIDTH: f64 = 470.0;
const TRACK_ROW: f64 = 80.0;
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
        // Hover comes from `watch_pointer`, not a tracking area: the window is larger than what is
        // drawn (D-108) and ignores the mouse outside the zone of its state.
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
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
    /// A hardware notch: the camera housing hides the middle of the closed notch.
    pub has_notch: bool,
    /// A virtual notch glued to the top edge of a Mac without a notch (D-137): it has the shape of a notch (no gap,
    /// ears, not draggable), but nothing hides its middle.
    pub attached: bool,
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
    /// The island for a new track (D-143): larger, for the album.
    pub track: Rect,
    /// Space between the top of the screen and the shape: the floating pill (a Mac without a
    /// notch, D-112) floats, a notch (or an attached one) is glued to the edge.
    pub gap: f64,
    /// Where the floating pill rests: points from the middle of the display (0 with a notch).
    pub float_offset: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotchState {
    Collapsed,
    Pill,
    Peek,
    Expanded,
    Island,
    Track,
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
        attached: false,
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
        track: centered(
            TRACK_WIDTH.max(notch.width + 2.0 * PEEK_SIDE) + 2.0 * EAR,
            notch.height + TRACK_ROW,
        ),
        gap: if has_notch { 0.0 } else { pill::GAP },
        float_offset: 0.0,
    }
}

/// The layout for what `detect` found.
fn layout_of(found: Found) -> NotchLayout {
    let base = layout_from(found.has_notch, found.notch);
    NotchLayout {
        float_offset: found.float_offset,
        attached: found.attached,
        // An attached notch is glued to the edge like a hardware one.
        gap: if found.attached { 0.0 } else { base.gap },
        ..base
    }
}

/// What the displays show: whether there is a notch, where the notch (or the floating pill) is,
/// and how far the pill was slid from the middle.
#[derive(Debug, Clone, Copy)]
struct Found {
    has_notch: bool,
    /// A virtual notch on a Mac without one (D-137).
    attached: bool,
    notch: Rect,
    float_offset: f64,
}

/// How the notch looks on a Mac without a hardware notch (D-137). Read from the settings at start and set from
/// Settings; a Mac with a hardware notch ignores it.
static STYLE: Mutex<NotchStyle> = Mutex::new(NotchStyle::Floating);

fn style() -> NotchStyle {
    STYLE.lock().map_or(NotchStyle::Floating, |style| *style)
}

/// Where the floating pill rests, in points from the middle of the display (D-112). Set when the
/// person slides it, and read back from the database at start.
static FLOAT_OFFSET: Mutex<f64> = Mutex::new(0.0);

/// Reads the notch from the displays. Must run on the main thread.
fn detect(mtm: MainThreadMarker) -> Found {
    let screens = NSScreen::screens(mtm);
    let count = screens.count();
    if count == 0 {
        return Found {
            has_notch: false,
            attached: false,
            notch: fallback_rect(0.0, 0.0, 1440.0, 0.0),
            float_offset: 0.0,
        };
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
            if let Ok(mut display) = NOTCH_DISPLAY.lock() {
                *display = Some(Rect {
                    x: frame.origin.x,
                    y: primary_height - (frame.origin.y + frame.size.height),
                    width: frame.size.width,
                    height: frame.size.height,
                });
            }
            return Found {
                has_notch: true,
                attached: false,
                notch: Rect {
                    x: notch_left,
                    // Convert from AppKit (bottom-left origin) to top-left of the primary display.
                    y: primary_height - (frame.origin.y + frame.size.height),
                    width: notch_right - notch_left,
                    height: top_inset,
                },
                float_offset: 0.0,
            };
        }
    }

    let first = screens.objectAtIndex(0).frame();
    if let Ok(mut display) = NOTCH_DISPLAY.lock() {
        // The drawn notch sits on the primary display, whose top-left is the origin.
        *display = Some(Rect {
            x: first.origin.x,
            y: 0.0,
            width: first.size.width,
            height: first.size.height,
        });
    }
    if style() == NotchStyle::Attached {
        let screen = screens.objectAtIndex(0);
        let visible = screen.visibleFrame();
        let bar = pill::menu_bar_height(
            first.origin.y + first.size.height,
            visible.origin.y + visible.size.height,
        );
        return Found {
            has_notch: false,
            attached: true,
            notch: Rect {
                x: first.origin.x + (first.size.width - pill::ATTACHED_WIDTH) / 2.0,
                y: 0.0,
                width: pill::ATTACHED_WIDTH,
                height: bar,
            },
            float_offset: 0.0,
        };
    }
    // The window of every state is as wide as the open panel; it must stay on the display.
    let wanted = FLOAT_OFFSET.lock().map_or(0.0, |offset| *offset);
    let float_offset = pill::clamp_offset(wanted, first.size.width, EXPANDED_WIDTH + 2.0 * EAR);
    Found {
        has_notch: false,
        attached: false,
        notch: fallback_rect(first.origin.x, 0.0, first.size.width, float_offset),
        float_offset,
    }
}

fn fallback_rect(screen_x: f64, top: f64, screen_width: f64, float_offset: f64) -> Rect {
    Rect {
        x: screen_x + (screen_width - FALLBACK_NOTCH.0) / 2.0 + float_offset,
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
    let layout = layout_of(detect(mtm));
    app.manage(NotchLayoutState(Mutex::new(layout)));
    Ok(layout)
}

/// Reads the displays again; when the layout is not the one in use, stores it and tells the page,
/// which moves the panel. Main thread.
fn refresh_layout(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let next = layout_of(detect(mtm));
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

/// The window frame for every state (D-108). The panel is never resized: a WebView repaints a frame
/// after its window changes size, so every resize showed the old picture in the new frame for one
/// frame, shifted sideways and clipped (the flicker on both sides of the notch). The window is the
/// largest state's frame, the page draws the shape inside it, and the pointer zone below decides
/// where the window takes the mouse.
pub fn canvas(layout: &NotchLayout) -> Rect {
    layout.expanded
}

/// The part of the window that takes the pointer in a state: the frame the window used to have.
pub fn zone(layout: &NotchLayout, state: NotchState) -> Rect {
    match state {
        NotchState::Collapsed => layout.collapsed,
        NotchState::Pill => layout.pill,
        NotchState::Peek => layout.peek,
        NotchState::Expanded => layout.expanded,
        NotchState::Island => layout.island,
        NotchState::Track => layout.track,
    }
}

/// A rect in AppKit's coordinates (origin at the bottom-left of the primary display), the ones
/// `NSEvent::mouseLocation` uses.
#[derive(Debug, Clone, Copy, PartialEq)]
struct ScreenRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl ScreenRect {
    fn from_top_left(frame: Rect, primary_height: f64) -> Self {
        Self {
            x: frame.x,
            y: primary_height - frame.y - frame.height,
            width: frame.width,
            height: frame.height,
        }
    }

    /// Edges count as inside: the pointer pushed against the top of the screen is in the notch.
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x <= self.x + self.width && y >= self.y && y <= self.y + self.height
    }

    /// How far a point is from the rect (0 inside), to poll faster while the pointer is close.
    fn distance(&self, x: f64, y: f64) -> f64 {
        let dx = (self.x - x).max(x - (self.x + self.width)).max(0.0);
        let dy = (self.y - y).max(y - (self.y + self.height)).max(0.0);
        dx.max(dy)
    }

    fn ns_rect(self) -> NSRect {
        NSRect::new(
            NSPoint::new(self.x, self.y),
            NSSize::new(self.width, self.height),
        )
    }
}

/// Points added around the dock on every side, so the pointer need not hit its edge exactly.
const DOCK_MARGIN: f64 = 8.0;

/// Where the notch panel takes the pointer now.
#[derive(Debug, Clone, Copy, PartialEq)]
struct PointerZone {
    state: NotchState,
    rect: ScreenRect,
    /// The open panel's dock (D-110): the transparent gap beside it is not part of the zone.
    extra: Option<ScreenRect>,
    /// The closed and peek states stay quiet while a full-screen app is in front (D-109): the
    /// pointer at the top of the screen is reaching for that app's menu bar, not for Pewit.
    quiet_in_full_screen: bool,
}

impl PointerZone {
    /// `dock` is the dock's box in the window's own coordinates (top-left, as the page measures
    /// it). Until the page has said where the dock is, the open panel takes the whole window.
    fn new(
        layout: &NotchLayout,
        state: NotchState,
        dock: Option<Rect>,
        body: Option<f64>,
        primary_height: f64,
    ) -> Self {
        let mut frame = zone(layout, state);
        let mut extra = None;
        if let Some(dock) = dock_in_screen(layout, dock).filter(|_| state == NotchState::Expanded) {
            // The body hangs `gap` lower on a floating pill, so its zone reaches that far.
            frame.height = body_height(layout, body) + layout.gap;
            extra = Some(ScreenRect::from_top_left(dock, primary_height));
        }
        Self {
            state,
            rect: ScreenRect::from_top_left(frame, primary_height),
            extra,
            quiet_in_full_screen: matches!(
                state,
                NotchState::Collapsed | NotchState::Pill | NotchState::Peek
            ),
        }
    }

    fn contains(&self, x: f64, y: f64) -> bool {
        self.rect.contains(x, y) || self.extra.is_some_and(|extra| extra.contains(x, y))
    }

    fn distance(&self, x: f64, y: f64) -> f64 {
        let near = self.rect.distance(x, y);
        self.extra
            .map_or(near, |extra| near.min(extra.distance(x, y)))
    }
}

/// The open panel's body is at most the layout's frame without the dock band, and never thinner than
/// `MIN_BODY` (D-115). Anything that is not a number, or no height at all, is the full body.
fn body_height(layout: &NotchLayout, body: Option<f64>) -> f64 {
    let full = layout.expanded.height - layout.dock;
    match body {
        Some(height) if height.is_finite() => height.clamp(MIN_BODY.min(full), full),
        _ => full,
    }
}

/// The dock's box the page measured (relative to the window), moved to the screen and made a
/// little bigger. `None` for anything that cannot be a box inside the window (not a number, empty,
/// or outside the window): the zone then stays the whole window, which is always safe.
fn dock_in_screen(layout: &NotchLayout, dock: Option<Rect>) -> Option<Rect> {
    let dock = dock?;
    let window = canvas(layout);
    let numbers = [dock.x, dock.y, dock.width, dock.height];
    if numbers.iter().any(|value| !value.is_finite()) || dock.width <= 0.0 || dock.height <= 0.0 {
        return None;
    }
    let left = (dock.x - DOCK_MARGIN).max(0.0);
    let top = (dock.y - DOCK_MARGIN).max(0.0);
    let right = (dock.x + dock.width + DOCK_MARGIN).min(window.width);
    let bottom = (dock.y + dock.height + DOCK_MARGIN).min(window.height);
    if right <= left || bottom <= top {
        return None;
    }
    Some(Rect {
        x: window.x + left,
        y: window.y + top,
        width: right - left,
        height: bottom - top,
    })
}

/// `None` before the page set a state.
static POINTER_ZONE: Mutex<Option<PointerZone>> = Mutex::new(None);
/// The open panel's dock, in the window's coordinates, as the page last measured it. Only kept
/// while the panel is open.
static DOCK_BOX: Mutex<Option<Rect>> = Mutex::new(None);
/// The height of the open panel's body as the page last said (D-115); `None` is the full height.
static BODY_HEIGHT: Mutex<Option<f64>> = Mutex::new(None);
/// The frame of the display with the notch, top-left coordinates (the ones `CGWindowList` uses).
static NOTCH_DISPLAY: Mutex<Option<Rect>> = Mutex::new(None);
/// Poll interval while the pointer is near the zone: one 60 Hz frame, so hover feels immediate.
const POINTER_POLL_NEAR: std::time::Duration = std::time::Duration::from_millis(16);
/// Poll interval while the pointer is far away; it cannot reach the zone in less than this.
const POINTER_POLL_FAR: std::time::Duration = std::time::Duration::from_millis(80);
/// Points from the zone within which the fast interval is used.
const POINTER_NEAR: f64 = 160.0;

/// What the pointer follower remembers between two looks.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
struct Follow {
    /// The window takes the mouse and the page was told the pointer is in.
    inside: bool,
    /// The pointer is in the zone, but a full-screen app keeps the notch quiet until it leaves.
    held: bool,
}

/// One look at the pointer: the next state, from whether it is in the zone. `full_screen` is asked
/// only when the pointer has just come in to a quiet zone, so the window list is read once per entry.
fn follow(
    previous: Follow,
    in_zone: bool,
    quiet_in_full_screen: bool,
    full_screen: impl FnOnce() -> bool,
) -> Follow {
    if !in_zone {
        return Follow::default();
    }
    let held = if previous.inside || previous.held {
        previous.held
    } else {
        quiet_in_full_screen && full_screen()
    };
    // An open panel (the shortcut works in full screen too) is never held.
    let held = held && quiet_in_full_screen;
    Follow {
        inside: !held,
        held,
    }
}

/// Height (points) of the top strip where the pointer makes a full-screen app's menu bar slide down.
const MENU_BAR_STRIP: f64 = 40.0;

/// One look at whether a full-screen app's menu bar is down over the closed notch (D-113): the
/// pointer is in the top strip of the display, the notch is closed, and a full-screen app is in
/// front. `full_screen` is asked only when the pointer has just come into the strip.
fn menu_bar_revealed(
    previous: bool,
    in_strip: bool,
    closed: bool,
    full_screen: impl FnOnce() -> bool,
) -> bool {
    if !in_strip || !closed {
        return false;
    }
    previous || full_screen()
}

/// Whether the pointer is in the top strip of the notch display, in AppKit coordinates. `top` is
/// the display's top edge (the notch window is glued to it).
fn in_menu_bar_strip(display: Rect, top: f64, x: f64, y: f64) -> bool {
    x >= display.x && x <= display.x + display.width && y <= top && y >= top - MENU_BAR_STRIP
}

/// Whether a window covers the whole display, menu bar area included: a full-screen app (or a
/// borderless game). A zoomed window stops under the menu bar, so it does not count.
fn covers_display(window: Rect, display: Rect) -> bool {
    const SLACK: f64 = 1.0;
    window.x <= display.x + SLACK
        && window.y <= display.y + SLACK
        && window.x + window.width >= display.x + display.width - SLACK
        && window.y + window.height >= display.y + display.height - SLACK
}

/// Whether an app shows a window over the whole notch display, on the current Space. Reads the
/// window list (bounds, layer and owner only, which need no Screen Recording permission).
fn full_screen_app_in_front() -> bool {
    use objc2_core_graphics::{CGWindowListCopyWindowInfo, CGWindowListOption, kCGNullWindowID};
    use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};

    let Some(display) = NOTCH_DISPLAY.lock().ok().and_then(|display| *display) else {
        return false;
    };
    let Some(list) = CGWindowListCopyWindowInfo(
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements,
        kCGNullWindowID,
    ) else {
        return false;
    };
    let pointer: *const _ = &*list;
    // SAFETY: a CFArray is toll-free bridged to NSArray, and each element of this one is a
    // CFDictionary (bridged to NSDictionary) with CFString keys. `list` outlives the borrow.
    let windows: &NSArray<NSDictionary> = unsafe { &*pointer.cast() };
    let value =
        |info: &NSDictionary, key: &str| info.objectForKey(NSString::from_str(key).as_ref());
    let number = |info: &NSDictionary, key: &str| {
        value(info, key)
            .and_then(|found| found.downcast::<NSNumber>().ok())
            .map(|found| found.doubleValue())
    };
    let own = f64::from(std::process::id());
    windows.iter().any(|info| {
        if number(&info, "kCGWindowLayer") != Some(0.0)
            || number(&info, "kCGWindowOwnerPID") == Some(own)
        {
            return false;
        }
        let Some(bounds) =
            value(&info, "kCGWindowBounds").and_then(|found| found.downcast::<NSDictionary>().ok())
        else {
            return false;
        };
        let part = |key| number(&bounds, key);
        match (part("X"), part("Y"), part("Width"), part("Height")) {
            (Some(x), Some(y), Some(width), Some(height)) => covers_display(
                Rect {
                    x,
                    y,
                    width,
                    height,
                },
                display,
            ),
            _ => false,
        }
    })
}

/// Follows the pointer for the notch panel. The window is larger than what is drawn, so it ignores
/// the mouse except over the zone of its state (clicks elsewhere reach the menu bar and the apps
/// under it), and this sends the page the enter and exit events a tracking area used to send.
/// `NSEvent::mouseLocation` is safe off the main thread; only a change goes to the main thread.
fn watch_pointer(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("pewit-notch-pointer".into())
        .spawn(move || {
            let mut state = Follow::default();
            let mut menu_bar = false;
            loop {
                let zone = POINTER_ZONE.lock().map(|zone| *zone).unwrap_or(None);
                let point = NSEvent::mouseLocation();
                let in_zone =
                    dragging_pill() || zone.is_some_and(|zone| zone.contains(point.x, point.y));
                let quiet = zone.is_some_and(|zone| zone.quiet_in_full_screen);
                let next = follow(state, in_zone, quiet, full_screen_app_in_front);
                if next.inside != state.inside {
                    let inside = next.inside;
                    let handle = app.clone();
                    let sent = app.run_on_main_thread(move || {
                        if let Ok(panel) = handle.get_webview_panel(PANEL_LABEL) {
                            panel.as_panel().setIgnoresMouseEvents(!inside);
                        }
                        let _ = handle.emit_to(PANEL_LABEL, POINTER_EVENT, inside);
                    });
                    if sent.is_err() {
                        return; // the app is closing
                    }
                }
                state = next;
                let display = NOTCH_DISPLAY.lock().ok().and_then(|display| *display);
                let in_strip = zone.zip(display).is_some_and(|(zone, display)| {
                    in_menu_bar_strip(display, zone.rect.y + zone.rect.height, point.x, point.y)
                });
                let revealed =
                    menu_bar_revealed(menu_bar, in_strip, quiet, full_screen_app_in_front);
                if revealed != menu_bar {
                    menu_bar = revealed;
                    let handle = app.clone();
                    let sent = app.run_on_main_thread(move || {
                        let _ = handle.emit_to(PANEL_LABEL, MENU_BAR_EVENT, revealed);
                    });
                    if sent.is_err() {
                        return; // the app is closing
                    }
                }
                let near = zone.is_some_and(|zone| zone.distance(point.x, point.y) < POINTER_NEAR);
                std::thread::sleep(if near {
                    POINTER_POLL_NEAR
                } else {
                    POINTER_POLL_FAR
                });
            }
        });
    if let Err(error) = spawned {
        eprintln!("could not follow the pointer for the notch: {error}");
    }
}

/// Creates the notch panel from the layout `prepare` returned.
pub fn create(app: &AppHandle, layout: NotchLayout) -> Result<(), Box<dyn std::error::Error>> {
    let frame = canvas(&layout);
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

    // Nothing is drawn until the page sets a state, and the window covers part of the screen
    // under the menu bar: let the mouse through until the pointer zone says otherwise.
    panel.as_panel().setIgnoresMouseEvents(true);
    panel.show();
    watch_pointer(app);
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

/// Event the notch page listens to; the payload is the new `NotchHover`.
const HOVER_EVENT: &str = "notch://hover";

/// How long the notch waits before the peek opens and closes (D-109).
#[tauri::command]
pub async fn notch_hover_get(app: AppHandle) -> Result<NotchHover, AppError> {
    run(&app, |s| s.notch_hover_get()).await
}

/// Saves the waits (brought inside the limits), tells the notch page, and returns what was saved.
#[tauri::command]
pub async fn notch_hover_set(app: AppHandle, hover: NotchHover) -> Result<NotchHover, AppError> {
    let saved = run(&app, move |s| s.notch_hover_set(hover)).await?;
    let _ = app.emit_to(PANEL_LABEL, HOVER_EVENT, saved);
    Ok(saved)
}

/// Event the notch page listens to; the payload is whether swipes are on.
const SWIPE_EVENT: &str = "notch://swipe";

/// "Swipe to open and close" (D-111).
#[tauri::command]
pub async fn notch_swipe_get(app: AppHandle) -> Result<bool, AppError> {
    run(&app, |s| s.notch_swipe_get()).await
}

/// Saves the setting and tells the notch page, which follows it at once.
#[tauri::command]
pub async fn notch_swipe_set(app: AppHandle, enabled: bool) -> Result<(), AppError> {
    run(&app, move |s| s.notch_swipe_set(enabled)).await?;
    let _ = app.emit_to(PANEL_LABEL, SWIPE_EVENT, enabled);
    Ok(())
}

/// Event the notch page listens to; the payload is the dock's tabs (`IslandModules`).
const MODULES_EVENT: &str = "notch://modules";

/// Which tabs the dock shows, and in what order (D-116).
#[tauri::command]
pub async fn island_modules_get(app: AppHandle) -> Result<IslandModules, AppError> {
    run(&app, |s| s.island_modules_get()).await
}

/// Saves the choice (bad entries dropped), tells the notch page, and returns what was saved.
#[tauri::command]
pub async fn island_modules_set(
    app: AppHandle,
    modules: IslandModules,
) -> Result<IslandModules, AppError> {
    let saved = run(&app, move |s| s.island_modules_set(modules)).await?;
    let _ = app.emit_to(PANEL_LABEL, MODULES_EVENT, saved.clone());
    Ok(saved)
}

/// Puts the pointer zone of `state` in place and the window in the layout's frame. The window keeps
/// one frame (D-108); a state only moves the zone. The frame is set again because the layout may
/// have changed (another display, or the floating pill slid), which is a no-op otherwise.
/// Main thread only.
fn apply_state(app: &AppHandle, layout: &NotchLayout, state: NotchState) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let Some(screen_height) = super::island_panel::primary_height(mtm) else {
        return;
    };
    // The dock belongs to one opening of the panel: leaving it forgets the box.
    let dock = DOCK_BOX.lock().ok().and_then(|mut dock| {
        if state != NotchState::Expanded {
            *dock = None;
        }
        *dock
    });
    let body = BODY_HEIGHT.lock().ok().and_then(|mut body| {
        if state != NotchState::Expanded {
            *body = None;
        }
        *body
    });
    if let Ok(mut current) = POINTER_ZONE.lock() {
        *current = Some(PointerZone::new(layout, state, dock, body, screen_height));
    }
    if let Ok(panel) = app.get_webview_panel(PANEL_LABEL) {
        let frame = ScreenRect::from_top_left(canvas(layout), screen_height).ns_rect();
        if panel.as_panel().frame() != frame {
            panel.as_panel().setFrame_display(frame, true);
        }
    }
}

/// How long after the last move of the floating pill the pointer still counts as in the zone: the
/// window follows the pointer a frame late, and losing the mouse would end the drag.
const DRAG_HOLD_MS: u64 = 300;
/// When the floating pill was last moved (milliseconds from `now_ms`'s start), or 0 when it is not
/// being dragged.
static FLOAT_MOVED_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Milliseconds since the first call, never 0.
fn now_ms() -> u64 {
    static START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
    let elapsed = START.get_or_init(std::time::Instant::now).elapsed();
    u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX - 1) + 1
}

/// Whether the floating pill is being dragged right now.
fn dragging_pill() -> bool {
    let moved = FLOAT_MOVED_AT.load(std::sync::atomic::Ordering::Relaxed);
    moved != 0 && now_ms().saturating_sub(moved) < DRAG_HOLD_MS
}

/// Moves the floating pill to `wanted` points from the middle of the display, on the main thread:
/// the layout is made again with the new place, stored, and the window and zone follow in the
/// state they are in. Returns the place it took (kept inside the display), or `None` when there is
/// no floating pill (a Mac with a notch).
fn move_pill(app: &AppHandle, wanted: f64) -> Option<(f64, NotchLayout)> {
    let mtm = MainThreadMarker::new()?;
    let state = app.try_state::<NotchLayoutState>()?;
    // A hardware notch and an attached one (D-137) do not float, so nothing slides them.
    if state.has_notch() || state.current().is_some_and(|layout| layout.attached) {
        return None;
    }
    if let Ok(mut offset) = FLOAT_OFFSET.lock() {
        *offset = wanted;
    }
    let found = detect(mtm);
    if found.has_notch {
        return None;
    }
    // `detect` kept the place inside the display; remember that, not what was asked.
    if let Ok(mut offset) = FLOAT_OFFSET.lock() {
        *offset = found.float_offset;
    }
    let layout = layout_of(found);
    if let Ok(mut current) = state.0.lock() {
        *current = layout;
    }
    let shown = POINTER_ZONE
        .lock()
        .ok()
        .and_then(|zone| zone.map(|zone| zone.state))
        .unwrap_or(NotchState::Collapsed);
    apply_state(app, &layout, shown);
    Some((found.float_offset, layout))
}

/// Sets how the notch looks on a Mac without a hardware notch (D-137); call before the panel is made.
pub fn set_style(style: NotchStyle) {
    if let Ok(mut current) = STYLE.lock() {
        *current = style;
    }
}

/// How the notch looks on a Mac without a hardware notch (D-137).
#[tauri::command]
pub async fn notch_style_get(app: AppHandle) -> Result<NotchStyle, AppError> {
    run(&app, |s| s.notch_style_get()).await
}

/// Saves it and applies it at once: the layout is read again, and the page moves the panel and redraws the
/// shape (a Mac with a hardware notch keeps its layout).
#[tauri::command]
pub async fn notch_style_set(app: AppHandle, style: NotchStyle) -> Result<(), AppError> {
    run(&app, move |s| s.notch_style_set(style)).await?;
    set_style(style);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || refresh_layout(&handle));
    Ok(())
}

/// Slides the floating pill (D-112). `done` ends a drag: the place is saved and the page told.
/// Ignored on a Mac with a notch.
#[tauri::command]
pub fn notch_float_to(app: AppHandle, offset: f64, done: bool) -> Result<(), NotchError> {
    if !offset.is_finite() {
        return Ok(());
    }
    FLOAT_MOVED_AT.store(
        if done { 0 } else { now_ms() },
        std::sync::atomic::Ordering::Relaxed,
    );
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let Some((placed, layout)) = move_pill(&handle, offset) else {
            return;
        };
        if !done {
            return;
        }
        let _ = handle.emit_to(PANEL_LABEL, LAYOUT_EVENT, layout);
        let saved = handle.clone();
        tauri::async_runtime::spawn(async move {
            let _ = run(&saved, move |s| s.notch_pill_offset_set(placed)).await;
        });
    })
    .map_err(|_| NotchError::PanelMissing)
}

/// Puts the floating pill where it was left, before the panel is made (a Mac without a notch).
/// Returns the layout to build the panel with.
pub fn place_pill(app: &AppHandle, layout: NotchLayout, offset: f64) -> NotchLayout {
    if layout.has_notch {
        return layout;
    }
    match move_pill(app, offset) {
        Some((_, placed)) => placed,
        None => layout,
    }
}

/// Tells where the open panel's dock is (window coordinates, top-left), so the empty space beside
/// it lets clicks through (D-110). `None` when the dock is not shown. Ignored unless the panel is
/// open: a late report from a panel that has closed must not shrink the next zone.
#[tauri::command]
pub fn notch_set_dock(
    app: AppHandle,
    layout: State<'_, NotchLayoutState>,
    dock: Option<Rect>,
    body: Option<f64>,
) -> Result<(), NotchError> {
    let layout = layout
        .0
        .lock()
        .map(|guard| *guard)
        .map_err(|_| NotchError::LayoutMissing)?;
    app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let Some(screen_height) = super::island_panel::primary_height(mtm) else {
            return;
        };
        let Ok(mut current) = POINTER_ZONE.lock() else {
            return;
        };
        if current.is_none_or(|zone| zone.state != NotchState::Expanded) {
            return;
        }
        if let Ok(mut stored) = DOCK_BOX.lock() {
            *stored = dock;
        }
        if let Ok(mut stored) = BODY_HEIGHT.lock() {
            *stored = body;
        }
        *current = Some(PointerZone::new(
            &layout,
            NotchState::Expanded,
            dock,
            body,
            screen_height,
        ));
    })
    .map_err(|_| NotchError::PanelMissing)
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
    app.get_webview_window(PANEL_LABEL)
        .ok_or(NotchError::PanelMissing)?;

    let handle = app.clone();
    app.run_on_main_thread(move || apply_state(&handle, &layout, state))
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
    fn screen_rect_keeps_the_top_edge_on_the_top_of_the_display() {
        let rect = ScreenRect::from_top_left(notch(), 982.0);
        assert_eq!(
            rect,
            ScreenRect {
                x: 791.0,
                y: 982.0 - 38.0,
                width: 221.0,
                height: 38.0,
            }
        );
        // The pointer pushed against the top edge of the screen is in the notch.
        assert!(rect.contains(900.0, 982.0));
        assert!(!rect.contains(900.0, 982.0 - 39.0));
        assert!(!rect.contains(790.0, 970.0));
        assert!(rect.distance(900.0, 970.0).abs() < f64::EPSILON);
        assert!((rect.distance(771.0, 970.0) - 20.0).abs() < f64::EPSILON);
    }

    #[test]
    fn the_pointer_comes_in_and_out_of_a_zone() {
        let start = Follow::default();
        let entered = follow(start, true, true, || false);
        assert_eq!(
            entered,
            Follow {
                inside: true,
                held: false
            }
        );
        assert_eq!(follow(entered, false, true, || false), Follow::default());
    }

    #[test]
    fn a_full_screen_app_keeps_the_closed_notch_quiet_until_the_pointer_leaves() {
        let held = follow(Follow::default(), true, true, || true);
        assert_eq!(
            held,
            Follow {
                inside: false,
                held: true
            }
        );
        // Still in the zone: the window list is not read again, and the notch stays quiet.
        let again = follow(held, true, true, || panic!("read only once per entry"));
        assert_eq!(again, held);
        assert_eq!(follow(again, false, true, || true), Follow::default());
    }

    #[test]
    fn an_open_panel_takes_the_pointer_in_full_screen_too() {
        // Opened by the shortcut while the pointer rested in a held zone.
        let held = Follow {
            inside: false,
            held: true,
        };
        let open = follow(held, true, false, || true);
        assert!(open.inside);
        // The window list is never read for a zone that is not quiet.
        assert!(follow(Follow::default(), true, false, || panic!("not asked")).inside);
    }

    #[test]
    fn the_menu_bar_is_down_only_in_the_top_strip_over_a_closed_notch_and_a_full_screen_app() {
        let display = Rect {
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        };
        let top = 982.0;
        assert!(in_menu_bar_strip(display, top, 100.0, 975.0));
        assert!(!in_menu_bar_strip(display, top, 100.0, 900.0));
        assert!(!in_menu_bar_strip(display, top, 2000.0, 975.0));

        assert!(menu_bar_revealed(false, true, true, || true));
        // No full-screen app: the pill stays.
        assert!(!menu_bar_revealed(false, true, true, || false));
        // Once down it stays down, without reading the window list again.
        assert!(menu_bar_revealed(true, true, true, || panic!("not asked")));
        // Leaving the strip, or an open panel, ends it.
        assert!(!menu_bar_revealed(true, false, true, || panic!(
            "not asked"
        )));
        assert!(!menu_bar_revealed(true, true, false, || panic!(
            "not asked"
        )));
    }

    #[test]
    fn only_a_window_over_the_whole_display_is_full_screen() {
        let display = Rect {
            x: 0.0,
            y: 0.0,
            width: 1512.0,
            height: 982.0,
        };
        assert!(covers_display(display, display));
        // A zoomed window starts under the menu bar.
        let zoomed = Rect {
            y: 38.0,
            height: 944.0,
            ..display
        };
        assert!(!covers_display(zoomed, display));
        // A full-screen window on another display.
        let other = Rect {
            x: 1512.0,
            ..display
        };
        assert!(!covers_display(other, display));
    }

    #[test]
    fn the_open_panel_leaves_the_gap_beside_its_dock_to_the_apps_under_it() {
        let layout = layout_from(true, notch());
        let window = canvas(&layout);
        // A dock 300 wide in the middle of the bottom band, as the page measures it.
        let dock = Rect {
            x: (window.width - 300.0) / 2.0,
            y: window.height - 78.0,
            width: 300.0,
            height: 48.0,
        };
        let zone = PointerZone::new(&layout, NotchState::Expanded, Some(dock), None, 982.0);
        let middle = window.x + window.width / 2.0;
        let band = 982.0 - (window.y + window.height - 54.0);
        let body = 982.0 - 100.0;
        assert!(zone.contains(middle, body), "the body takes the pointer");
        assert!(zone.contains(middle, band), "the dock takes the pointer");
        assert!(
            !zone.contains(window.x + 20.0, band),
            "the gap beside the dock lets it through"
        );
        assert!(
            !zone.contains(middle, 982.0 - window.height - 1.0),
            "nothing under the window"
        );
        // Without the box (not measured yet) the whole window takes the pointer.
        let whole = PointerZone::new(&layout, NotchState::Expanded, None, None, 982.0);
        assert!(whole.contains(window.x + 20.0, band));
        // A dock box does not change the other states.
        let peek = PointerZone::new(&layout, NotchState::Peek, Some(dock), None, 982.0);
        assert_eq!(peek.extra, None);
    }

    #[test]
    fn the_body_of_a_floating_pill_takes_the_pointer_down_to_its_lower_edge() {
        let layout = layout_from(false, notch());
        let window = canvas(&layout);
        let dock = Rect {
            x: (window.width - 300.0) / 2.0,
            y: window.height - 78.0,
            width: 300.0,
            height: 48.0,
        };
        let zone = PointerZone::new(&layout, NotchState::Expanded, Some(dock), None, 982.0);
        // The body ends `gap` below where a notch's would, and the zone follows it.
        let edge = 982.0 - (window.y + EXPANDED_HEIGHT + layout.gap - 1.0);
        assert!(zone.contains(window.x + 20.0, edge));
        assert!(!zone.contains(window.x + 20.0, edge - layout.gap - 40.0));
    }

    #[test]
    fn a_shorter_body_leaves_what_is_under_it_to_the_apps_below() {
        let layout = layout_from(true, notch());
        let window = canvas(&layout);
        let dock = Rect {
            x: (window.width - 300.0) / 2.0,
            y: window.height - 78.0,
            width: 300.0,
            height: 48.0,
        };
        let middle = window.x + window.width / 2.0;
        let at = |y_from_top: f64| 982.0 - (window.y + y_from_top);
        let zone = PointerZone::new(
            &layout,
            NotchState::Expanded,
            Some(dock),
            Some(200.0),
            982.0,
        );
        assert!(
            zone.contains(window.x + 20.0, at(150.0)),
            "inside the shorter body"
        );
        assert!(
            !zone.contains(window.x + 20.0, at(260.0)),
            "below it the pointer goes through"
        );
        assert!(
            zone.contains(middle, at(window.height - 50.0)),
            "the dock keeps its own box"
        );
    }

    #[test]
    fn the_body_height_stays_between_the_least_and_the_full_height() {
        let layout = layout_from(true, notch());
        assert!((body_height(&layout, None) - EXPANDED_HEIGHT).abs() < f64::EPSILON);
        assert!((body_height(&layout, Some(9999.0)) - EXPANDED_HEIGHT).abs() < f64::EPSILON);
        assert!((body_height(&layout, Some(10.0)) - MIN_BODY).abs() < f64::EPSILON);
        assert!((body_height(&layout, Some(f64::NAN)) - EXPANDED_HEIGHT).abs() < f64::EPSILON);
        assert!((body_height(&layout, Some(250.0)) - 250.0).abs() < f64::EPSILON);
    }

    #[test]
    fn a_dock_box_that_cannot_be_right_is_ignored() {
        let layout = layout_from(true, notch());
        let window = canvas(&layout);
        let at = |x: f64, y: f64, width: f64, height: f64| {
            dock_in_screen(
                &layout,
                Some(Rect {
                    x,
                    y,
                    width,
                    height,
                }),
            )
        };
        assert_eq!(dock_in_screen(&layout, None), None);
        assert_eq!(at(f64::NAN, 0.0, 10.0, 10.0), None);
        assert_eq!(at(0.0, 0.0, 0.0, 10.0), None);
        assert_eq!(at(0.0, 0.0, 10.0, -3.0), None);
        assert_eq!(at(window.width + 50.0, 10.0, 20.0, 20.0), None);
        // A box that sticks out of the window is cut to it.
        let cut = at(window.width - 10.0, window.height - 10.0, 500.0, 500.0).unwrap_or(window);
        assert!(cut.x + cut.width <= window.x + window.width + f64::EPSILON);
        assert!(cut.y + cut.height <= window.y + window.height + f64::EPSILON);
    }

    #[test]
    fn a_notch_is_glued_to_the_top_and_a_floating_pill_is_not() {
        assert!(layout_from(true, notch()).gap.abs() < f64::EPSILON);
        let floating = layout_from(false, notch());
        assert!((floating.gap - pill::GAP).abs() < f64::EPSILON);
        assert!(floating.float_offset.abs() < f64::EPSILON);
    }

    #[test]
    fn an_attached_notch_is_glued_like_a_hardware_one_and_does_not_float_or_slide() {
        let found = Found {
            has_notch: false,
            attached: true,
            notch: Rect {
                x: 620.0,
                y: 0.0,
                width: pill::ATTACHED_WIDTH,
                height: 24.0,
            },
            float_offset: 0.0,
        };
        let attached = layout_of(found);
        assert!(attached.attached && !attached.has_notch);
        assert!(attached.gap.abs() < f64::EPSILON, "glued to the top edge");
        assert!(attached.float_offset.abs() < f64::EPSILON);
        // The closed shape is the virtual notch itself, and the other states grow from it like a notch's.
        assert_eq!(attached.collapsed, found.notch);
        let floating = layout_of(Found {
            attached: false,
            ..found
        });
        assert!(!floating.attached);
        assert!(
            (floating.gap - pill::GAP).abs() < f64::EPSILON,
            "a pill floats"
        );
        assert_eq!(attached.expanded, floating.expanded);
        assert_eq!(attached.island, floating.island);
        // A hardware notch is never "attached".
        assert!(!layout_from(true, notch()).attached);
    }

    #[test]
    fn the_pill_slides_with_every_state_of_the_window() {
        let middle = fallback_rect(0.0, 0.0, 1440.0, 0.0);
        let moved = fallback_rect(0.0, 0.0, 1440.0, -120.0);
        assert!((moved.x - (middle.x - 120.0)).abs() < f64::EPSILON);
        let layout = layout_of(Found {
            has_notch: false,
            attached: false,
            notch: moved,
            float_offset: -120.0,
        });
        assert!((layout.float_offset + 120.0).abs() < f64::EPSILON);
        // Every state keeps its centre on the pill, so the window moves as one.
        let centre = moved.x + moved.width / 2.0;
        for frame in [
            layout.collapsed,
            layout.pill,
            layout.peek,
            layout.expanded,
            layout.island,
            layout.track,
        ] {
            assert!((frame.x + frame.width / 2.0 - centre).abs() < f64::EPSILON);
        }
    }

    #[test]
    fn the_window_holds_every_state_so_it_never_resizes() {
        for has_notch in [true, false] {
            let layout = layout_from(has_notch, notch());
            let window = canvas(&layout);
            for state in [
                NotchState::Collapsed,
                NotchState::Pill,
                NotchState::Peek,
                NotchState::Expanded,
                NotchState::Island,
                NotchState::Track,
            ] {
                let part = zone(&layout, state);
                assert!(part.x >= window.x && part.y >= window.y, "{state:?}");
                assert!(
                    part.x + part.width <= window.x + window.width
                        && part.y + part.height <= window.y + window.height,
                    "{state:?}"
                );
            }
        }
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
            layout.track,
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
                fallback_rect(0.0, 0.0, 1440.0, 0.0)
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
        let rect = fallback_rect(0.0, 0.0, 1440.0, 0.0);
        assert!((rect.x + rect.width / 2.0 - 720.0).abs() < f64::EPSILON);
    }
}
