//! The sticky panel: a floating note window that can be dragged and resized, remembers where it
//! was on each display, and appears on Macs without a notch.
//!
//! It is a borderless, non-activating panel (typing in it does not switch apps). The UI draws the
//! sheet and the drag area; Rust owns the frame so limits and persistence live in one place.

#![allow(unsafe_code)] // `tauri_panel!` expands to AppKit calls.
#![allow(clippy::unused_unit)] // expansion detail of `tauri_panel!`.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, State, WebviewUrl,
    WindowEvent,
};
use tauri_nspanel::{
    CollectionBehavior, ManagerExt, PanelBuilder, PanelLevel, StyleMask, tauri_panel,
};

use crate::app_state::AppState;
use crate::domain::placement::{
    self, Placement, PrimaryPanel, ScreenRect, clamp_size, default_placement, display_key,
    fit_placement,
};

pub const LABEL: &str = "sticky";
/// Event sent to the sticky UI right after the panel was shown, so it can report its latency.
const SHOWN_EVENT: &str = "sticky://shown";
/// Wait this long after the last move or resize before writing to disk.
const SAVE_DEBOUNCE: Duration = Duration::from_millis(400);

tauri_panel! {
    panel!(StickyPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false
        }
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StickyError {
    PanelMissing,
    SaveFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StickyState {
    pub pinned: bool,
    pub width: f64,
    pub height: f64,
    pub min_width: f64,
    pub min_height: f64,
    pub max_width: f64,
    pub max_height: f64,
}

/// Counts move and resize events so only the last one in a burst is written to disk.
#[derive(Default)]
struct SaveGeneration(AtomicU64);

fn level_for(pinned: bool) -> PanelLevel {
    if pinned {
        PanelLevel::Floating
    } else {
        PanelLevel::Normal
    }
}

/// Work areas of all displays in logical points, the primary display first.
fn screens(app: &AppHandle) -> Vec<(String, ScreenRect)> {
    let mut monitors = app.available_monitors().unwrap_or_default();
    if let Ok(Some(primary)) = app.primary_monitor() {
        let primary_position = *primary.position();
        monitors.sort_by_key(|monitor| *monitor.position() != primary_position);
    }
    monitors
        .iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let area = monitor.work_area();
            let rect = ScreenRect {
                x: f64::from(area.position.x) / scale,
                y: f64::from(area.position.y) / scale,
                width: f64::from(area.size.width) / scale,
                height: f64::from(area.size.height) / scale,
            };
            let size = monitor.size();
            let key = display_key(
                monitor.name().map_or("display", String::as_str),
                f64::from(size.width) / scale,
                f64::from(size.height) / scale,
            );
            (key, rect)
        })
        .collect()
}

/// Where the panel should appear: the remembered spot on the primary display, kept on screen, or
/// the top-right corner the first time.
fn initial_placement(app: &AppHandle, state: &AppState) -> Placement {
    let displays = screens(app);
    let rects: Vec<ScreenRect> = displays.iter().map(|(_, rect)| *rect).collect();
    let Some((key, primary)) = displays.first() else {
        return Placement {
            x: 100.0,
            y: 100.0,
            width: placement::DEFAULT_WIDTH,
            height: placement::DEFAULT_HEIGHT,
        };
    };
    match state.prefs().sticky.placements.get(key).copied() {
        Some(saved) => fit_placement(saved, &rects),
        None => default_placement(*primary),
    }
}

/// Reads the panel's current frame in logical points.
fn current_frame(window: &tauri::WebviewWindow) -> Option<(Placement, String)> {
    let scale = window.scale_factor().ok()?;
    let position = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.outer_size().ok()?.to_logical::<f64>(scale);
    let monitor = window.current_monitor().ok()??;
    let monitor_scale = monitor.scale_factor();
    let monitor_size = monitor.size();
    let key = display_key(
        monitor.name().map_or("display", String::as_str),
        f64::from(monitor_size.width) / monitor_scale,
        f64::from(monitor_size.height) / monitor_scale,
    );
    Some((
        Placement {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
        },
        key,
    ))
}

/// Writes the current frame to the preferences (called after the debounce).
fn persist_frame(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let Some((frame, key)) = current_frame(&window) else {
        return;
    };
    let state = app.state::<AppState>();
    state.prefs().sticky.placements.insert(key, frame);
    if let Err(error) = state.save() {
        eprintln!("could not save the sticky panel position: {error}");
    }
}

/// Schedules a save and drops it if another move or resize arrives within the debounce time.
fn schedule_save(app: &AppHandle) {
    let generation = app.state::<SaveGeneration>();
    let mine = generation.0.fetch_add(1, Ordering::SeqCst) + 1;
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SAVE_DEBOUNCE);
        let latest = handle.state::<SaveGeneration>().0.load(Ordering::SeqCst);
        if latest == mine {
            persist_frame(&handle);
        }
    });
}

/// Creates the sticky panel (hidden). Call from the Tauri `setup` hook (main thread).
pub fn create(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(SaveGeneration::default());
    let state = app.state::<AppState>();
    let frame = initial_placement(app, &state);
    let pinned = state.prefs().sticky.pinned;

    let panel = PanelBuilder::<_, StickyPanel>::new(app, LABEL)
        .url(WebviewUrl::App("index.html?w=sticky".into()))
        .title("Pewit")
        .position(Position::Logical(LogicalPosition::new(frame.x, frame.y)))
        .size(Size::Logical(LogicalSize::new(frame.width, frame.height)))
        .level(level_for(pinned))
        // The native shadow follows the shape of what the UI draws.
        .has_shadow(true)
        .transparent(true)
        .hides_on_deactivate(false)
        .add_style_mask(StyleMask::empty().nonactivating_panel())
        .collection_behavior(
            CollectionBehavior::new()
                .can_join_all_spaces()
                .full_screen_auxiliary(),
        )
        .with_window(|window| {
            window
                .decorations(false)
                .transparent(true)
                // Resizing is done by the UI grip through `sticky_resize`, which enforces limits.
                .resizable(false)
                .skip_taskbar(true)
                .accept_first_mouse(true)
                // Pewit takes no file drops. The handler would swallow the drag events of the
                // page itself, so reordering a todo by dragging would never start.
                .disable_drag_drop_handler()
        })
        .build()?;

    if let Some(window) = app.get_webview_window(LABEL) {
        let handle = app.clone();
        window.on_window_event(move |event| {
            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                schedule_save(&handle);
            }
        });
    }

    // A panel hidden when Pewit last ran stays hidden (KI-034); the shortcut or the menu bar shows it.
    if state.prefs().sticky.visible {
        panel.show();
    }
    Ok(())
}

/// Which panel was used last, for the shortcut in "Both" mode (it is not kept between runs).
static STICKY_USED_LAST: AtomicBool = AtomicBool::new(false);

/// The panel the user used last, if it was the sticky one (`None` means the notch or none yet).
pub fn last_used() -> Option<PrimaryPanel> {
    STICKY_USED_LAST
        .load(Ordering::Relaxed)
        .then_some(PrimaryPanel::Sticky)
}

pub fn note_notch_used() {
    STICKY_USED_LAST.store(false, Ordering::Relaxed);
}

/// Remembers whether the panel is showing, so the next start restores it.
fn remember_visible(app: &AppHandle, visible: bool) {
    let state = app.state::<AppState>();
    state.prefs().sticky.visible = visible;
    if state.save().is_err() {
        eprintln!("could not save whether the sticky panel is showing");
    }
}

/// Shows the panel and makes it the key window, without activating Pewit.
pub fn show(app: &AppHandle) {
    STICKY_USED_LAST.store(true, Ordering::Relaxed);
    remember_visible(app, true);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Ok(panel) = handle.get_webview_panel(LABEL) {
            panel.show_and_make_key();
            let _ = handle.emit_to(LABEL, SHOWN_EVENT, ());
        }
    });
}

pub fn hide(app: &AppHandle) {
    remember_visible(app, false);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Ok(panel) = handle.get_webview_panel(LABEL) {
            panel.hide();
        }
    });
}

/// Hidden or behind other windows: bring it up. In front and focused: hide it.
pub fn toggle(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let showing = window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false);
    if showing {
        hide(app);
    } else {
        show(app);
    }
}

#[tauri::command]
pub fn sticky_state(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StickyState, StickyError> {
    let window = app
        .get_webview_window(LABEL)
        .ok_or(StickyError::PanelMissing)?;
    let (frame, _) = current_frame(&window).ok_or(StickyError::PanelMissing)?;
    Ok(StickyState {
        pinned: state.prefs().sticky.pinned,
        width: frame.width,
        height: frame.height,
        min_width: placement::MIN_WIDTH,
        min_height: placement::MIN_HEIGHT,
        max_width: placement::MAX_WIDTH,
        max_height: placement::MAX_HEIGHT,
    })
}

/// Resizes the panel to the requested size, limited to the allowed range, and returns the size
/// that was applied.
#[tauri::command]
pub fn sticky_resize(app: AppHandle, width: f64, height: f64) -> Result<(f64, f64), StickyError> {
    let window = app
        .get_webview_window(LABEL)
        .ok_or(StickyError::PanelMissing)?;
    let (width, height) = clamp_size(width, height);
    window
        .set_size(LogicalSize::new(width, height))
        .map_err(|_| StickyError::PanelMissing)?;
    Ok((width, height))
}

/// Moves the panel back onto the screen when it was resized past an edge. The UI calls this when a
/// resize ends (not during it, so the grip does not move under the pointer), and returns the final
/// frame size.
#[tauri::command]
pub fn sticky_settle(app: AppHandle) -> Result<(f64, f64), StickyError> {
    let window = app
        .get_webview_window(LABEL)
        .ok_or(StickyError::PanelMissing)?;
    let (frame, _) = current_frame(&window).ok_or(StickyError::PanelMissing)?;
    let rects: Vec<ScreenRect> = screens(&app).into_iter().map(|(_, rect)| rect).collect();
    let fitted = fit_placement(frame, &rects);
    if fitted != frame {
        window
            .set_position(LogicalPosition::new(fitted.x, fitted.y))
            .map_err(|_| StickyError::PanelMissing)?;
        window
            .set_size(LogicalSize::new(fitted.width, fitted.height))
            .map_err(|_| StickyError::PanelMissing)?;
    }
    Ok((fitted.width, fitted.height))
}

#[tauri::command]
pub fn sticky_set_pinned(
    app: AppHandle,
    state: State<'_, AppState>,
    pinned: bool,
) -> Result<bool, StickyError> {
    state.prefs().sticky.pinned = pinned;
    state.save().map_err(|_| StickyError::SaveFailed)?;
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Ok(panel) = handle.get_webview_panel(LABEL) {
            panel.set_level(level_for(pinned).value());
        }
    })
    .map_err(|_| StickyError::PanelMissing)?;
    Ok(pinned)
}

#[tauri::command]
pub fn sticky_hide(app: AppHandle) {
    hide(&app);
}

/// Brings the panel up (the page asks for it when a scan has something to show). Does nothing to a
/// panel that is already in front.
#[tauri::command]
pub fn sticky_show(app: AppHandle) {
    show(&app);
}
