//! The app in front when a finding is taken (D-155, D-160): its name, the title of its window, and the display.

#![allow(unsafe_code)] // The list of windows is a C API with untyped dictionaries.

use objc2_app_kit::NSWorkspace;
use objc2_core_foundation::{
    CFArray, CFDictionary, CFNumber, CFRetained, CFString, CFType, CGRect,
};
use objc2_core_graphics::{
    CGPreflightScreenCaptureAccess, CGRectMakeWithDictionaryRepresentation,
    CGWindowListCopyWindowInfo, CGWindowListOption, kCGNullWindowID, kCGWindowBounds,
    kCGWindowLayer, kCGWindowName, kCGWindowOwnerPID,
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

impl Front {
    /// What `read` finds first in its ordinary windows, from the front to the back.
    fn first<T>(&self, read: impl Fn(&Window) -> Option<T>) -> Option<T> {
        if !CGPreflightScreenCaptureAccess() {
            return None;
        }
        let options =
            CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
        let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID)?;
        // SAFETY: the function is documented to return an array of dictionaries with strings as keys.
        let list: CFRetained<CFArray<Window>> = unsafe { CFRetained::cast_unchecked(list) };
        // SAFETY: constants of CoreGraphics.
        let (pid_key, layer_key) = unsafe { (kCGWindowOwnerPID, kCGWindowLayer) };
        let number = |window: &Window, key: &CFString| {
            window
                .get(key)
                .and_then(|value| value.downcast::<CFNumber>().ok())
                .and_then(|value| value.as_i32())
        };
        // Front to back; layer 0 holds the ordinary windows.
        list.iter()
            .filter(|window| {
                number(window, pid_key) == Some(self.pid) && number(window, layer_key) == Some(0)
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

    /// Where its front window is, in points from the top left of the primary display. Small ones are no window to a person.
    pub fn window_place(&self) -> Option<Placement> {
        // SAFETY: a constant of CoreGraphics.
        let key = unsafe { kCGWindowBounds };
        self.first(|window| {
            let bounds = window.get(key)?.downcast::<CFDictionary>().ok()?;
            let mut rect = CGRect::default();
            // SAFETY: the dictionary is the one CoreGraphics wrote for a rectangle, and `rect` is there to be written.
            let read =
                unsafe { CGRectMakeWithDictionaryRepresentation(Some(&bounds), &raw mut rect) };
            (read && rect.size.width >= 100.0 && rect.size.height >= 100.0).then_some(Placement {
                x: rect.origin.x,
                y: rect.origin.y,
                width: rect.size.width,
                height: rect.size.height,
            })
        })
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
