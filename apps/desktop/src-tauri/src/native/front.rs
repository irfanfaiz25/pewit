//! The app in front when a finding is taken (D-155, D-160): its name, the title of its window, and the display.

#![allow(unsafe_code)] // The list of windows is a C API with untyped dictionaries.

use objc2_app_kit::NSWorkspace;
use objc2_core_foundation::{
    CFArray, CFDictionary, CFNumber, CFRetained, CFString, CFType, CGRect,
};
use objc2_core_graphics::{
    CGPreflightScreenCaptureAccess, CGRectMakeWithDictionaryRepresentation,
    CGWindowListCopyWindowInfo, CGWindowListOption, kCGNullWindowID, kCGWindowAlpha,
    kCGWindowBounds, kCGWindowLayer, kCGWindowName, kCGWindowOwnerPID,
};
use objc2_foundation::NSProcessInfo;
use tauri::AppHandle;

use crate::domain::findings::page::{Browser, Display, system_line};
use crate::domain::placement::Placement;

/// The app that has the keyboard, unless that is Pewit.
#[derive(Debug, Clone)]
pub struct Front {
    pub name: String,
    /// Set for a browser that says which page it shows.
    pub browser: Option<Browser>,
    pid: i32,
}

pub fn front() -> Option<Front> {
    let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let pid = app.processIdentifier();
    if u32::try_from(pid).ok() == Some(std::process::id()) {
        return None;
    }
    Some(Front {
        name: app
            .localizedName()
            .map(|name| name.to_string())
            .unwrap_or_default(),
        browser: app
            .bundleIdentifier()
            .and_then(|id| Browser::from_bundle_id(&id.to_string())),
        pid,
    })
}

type Window = CFDictionary<CFString, CFType>;

/// The windows on the screen, from the front to the back. `None` without Screen Recording.
fn on_screen() -> Option<CFRetained<CFArray<Window>>> {
    if !CGPreflightScreenCaptureAccess() {
        return None;
    }
    let options =
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID)?;
    // SAFETY: the function is documented to return an array of dictionaries with strings as keys.
    Some(unsafe { CFRetained::cast_unchecked(list) })
}

fn number(window: &Window, key: &CFString) -> Option<CFRetained<CFNumber>> {
    window.get(key)?.downcast::<CFNumber>().ok()
}

/// Layer 0 holds the ordinary windows.
fn is_ordinary(window: &Window) -> bool {
    // SAFETY: a constant of CoreGraphics.
    let key = unsafe { kCGWindowLayer };
    number(window, key).and_then(|value| value.as_i32()) == Some(0)
}

/// Where it is, in points from the top left of the primary display. Small ones are no window to a person.
fn place(window: &Window) -> Option<Placement> {
    // SAFETY: a constant of CoreGraphics.
    let key = unsafe { kCGWindowBounds };
    let bounds = window.get(key)?.downcast::<CFDictionary>().ok()?;
    let mut rect = CGRect::default();
    // SAFETY: the dictionary is the one CoreGraphics wrote for a rectangle, and `rect` is there to be written.
    let read = unsafe { CGRectMakeWithDictionaryRepresentation(Some(&bounds), &raw mut rect) };
    (read && rect.size.width >= 100.0 && rect.size.height >= 100.0).then_some(Placement {
        x: rect.origin.x,
        y: rect.origin.y,
        width: rect.size.width,
        height: rect.size.height,
    })
}

/// Where the ordinary windows of every app are, from the front to the back, without those nobody can see.
pub fn window_places() -> Vec<Placement> {
    // SAFETY: a constant of CoreGraphics.
    let key = unsafe { kCGWindowAlpha };
    let seen = |window: &Window| number(window, key).and_then(|value| value.as_f64()) != Some(0.0);
    on_screen().map_or_else(Vec::new, |list| {
        list.iter()
            .filter(|window| is_ordinary(window) && seen(window))
            .filter_map(|window| place(&window))
            .collect()
    })
}

impl Front {
    /// What `read` finds first in its ordinary windows, from the front to the back.
    fn first<T>(&self, read: impl Fn(&Window) -> Option<T>) -> Option<T> {
        // SAFETY: a constant of CoreGraphics.
        let key = unsafe { kCGWindowOwnerPID };
        on_screen()?
            .iter()
            .filter(|window| {
                number(window, key).and_then(|value| value.as_i32()) == Some(self.pid)
                    && is_ordinary(window)
            })
            .find_map(|window| read(&window))
    }

    /// The title of its front window. Empty without Screen Recording, which macOS wants for it.
    pub fn window_title(&self) -> String {
        // SAFETY: a constant of CoreGraphics.
        let key = unsafe { kCGWindowName };
        self.first(|window| {
            window
                .get(key)
                .and_then(|value| value.downcast::<CFString>().ok())
                .map(|name| name.to_string())
                .filter(|name| !name.trim().is_empty())
        })
        .unwrap_or_default()
    }

    /// Where its front window is.
    pub fn window_place(&self) -> Option<Placement> {
        self.first(place)
    }
}

/// The macOS version and the display the pointer (in points from the top left of the primary one) is on.
pub fn system(app: &AppHandle, (x, y): (f64, f64)) -> String {
    let version = NSProcessInfo::processInfo().operatingSystemVersion();
    let display = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .find_map(|monitor| {
            let scale = monitor.scale_factor();
            let (left, top) = (
                f64::from(monitor.position().x) / scale,
                f64::from(monitor.position().y) / scale,
            );
            let display = Display {
                width: f64::from(monitor.size().width) / scale,
                height: f64::from(monitor.size().height) / scale,
                scale,
            };
            ((left..left + display.width).contains(&x) && (top..top + display.height).contains(&y))
                .then_some(display)
        });
    system_line((version.majorVersion, version.minorVersion), display)
}
