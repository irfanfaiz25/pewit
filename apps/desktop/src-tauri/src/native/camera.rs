//! The camera of the mirror (20F, D-170): the permission, the way to System Settings, and the stop that does not wait for
//! the page.
//!
//! The picture itself is drawn by the page (`getUserMedia`) and never reaches Rust. The permission is asked for by
//! [`camera_ask`], which the page calls after a click in the mirror, never at launch. The microphone is never asked for:
//! there is no usage text and no entitlement for it, so macOS refuses it.

#![allow(unsafe_code)] // AVFoundation and WebKit are Objective-C APIs.

use std::process::Command;
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use objc2_foundation::NSString;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_rs::TS;

use super::notch::PANEL_LABEL;

/// How long to wait for the person to answer the system's permission dialog.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// Where a refused camera is allowed again.
const SETTINGS_URL: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera";

/// Tells the notch that nobody can see the mirror any more.
const STOP_EVENT: &str = "camera://stop";

/// `WKMediaCaptureStateNone`: the page's cameras are stopped, not only muted.
const CAPTURE_NONE: isize = 0;

#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {
    static AVMediaTypeVideo: &'static NSString;
}

/// Where the Camera permission stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CameraAccess {
    /// Not asked yet: the mirror says what it does first, and then asks.
    NotDetermined,
    Granted,
    /// Refused, now or before; only System Settings can change it.
    Denied,
    /// A profile or parental control forbids it.
    Restricted,
}

/// `AVAuthorizationStatus` as a value of ours. One that is not known counts as refused.
fn status_to_access(status: isize) -> CameraAccess {
    match status {
        0 => CameraAccess::NotDetermined,
        1 => CameraAccess::Restricted,
        3 => CameraAccess::Granted,
        _ => CameraAccess::Denied,
    }
}

/// The permission as it is now. Never shows a dialog.
fn access() -> CameraAccess {
    // SAFETY: a class method that takes a constant string of the framework and returns an NSInteger.
    let status: isize = unsafe {
        msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: AVMediaTypeVideo]
    };
    status_to_access(status)
}

/// Asks for the camera (a system dialog the first time) and returns the answer. Blocks until the person answers, so
/// call it off the main thread.
fn request_access() -> CameraAccess {
    let now = access();
    if now != CameraAccess::NotDetermined {
        return now;
    }
    let (tx, rx) = mpsc::channel::<()>();
    let handler = RcBlock::new(move |_granted: Bool| {
        let _ = tx.send(());
    });
    // SAFETY: `handler` is a valid block of the expected signature; AVFoundation copies it.
    unsafe {
        let _: () = msg_send![
            class!(AVCaptureDevice),
            requestAccessForMediaType: AVMediaTypeVideo,
            completionHandler: &*handler,
        ];
    }
    // The answer also shows up in the status.
    let _ = rx.recv_timeout(ANSWER_TIMEOUT);
    access()
}

#[tauri::command]
pub fn camera_access() -> CameraAccess {
    access()
}

/// The person pressed the button under our own sentence: ask macOS.
#[tauri::command]
pub async fn camera_ask() -> CameraAccess {
    tauri::async_runtime::spawn_blocking(request_access)
        .await
        .unwrap_or(CameraAccess::Denied)
}

/// Opens System Settings where the camera can be allowed.
#[tauri::command]
pub fn open_camera_settings() -> bool {
    Command::new("/usr/bin/open")
        .arg(SETTINGS_URL)
        .spawn()
        .is_ok()
}

/// Turns the camera off, because the screen was locked, went dark or belongs to someone else now. WebKit stops it
/// itself, so it does not depend on a page that may be asleep too; the page is told, to put the mirror away.
pub fn stop(app: &AppHandle) {
    let Some(window) = app.get_webview_window(PANEL_LABEL) else {
        return;
    };
    let _ = window.with_webview(|platform| {
        let webview: *mut AnyObject = platform.inner().cast();
        if webview.is_null() {
            return;
        }
        let done = RcBlock::new(|| {});
        // SAFETY: `inner` is the live WKWebView of the window and this runs on the main thread; the method exists since
        // macOS 12 and copies the block.
        unsafe {
            let _: () = msg_send![
                webview,
                setCameraCaptureState: CAPTURE_NONE,
                completionHandler: &*done,
            ];
        }
    });
    let _ = app.emit_to(PANEL_LABEL, STOP_EVENT, ());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answers_of_macos_are_told_apart() {
        assert_eq!(status_to_access(0), CameraAccess::NotDetermined);
        assert_eq!(status_to_access(1), CameraAccess::Restricted);
        assert_eq!(status_to_access(2), CameraAccess::Denied);
        assert_eq!(status_to_access(3), CameraAccess::Granted);
        assert_eq!(status_to_access(9), CameraAccess::Denied);
    }

    #[test]
    fn reading_the_permission_asks_nothing_and_needs_no_camera() {
        // Only that the framework is linked and the call is right: the answer depends on the Mac.
        let _ = access();
    }

    /// Without the text macOS ends the app at the first question; without the entitlement a signed build is refused.
    #[test]
    fn the_bundle_names_the_camera_and_never_the_microphone() {
        let info = include_str!("../../Info.plist");
        let entitlements = include_str!("../../Entitlements.plist");
        assert!(info.contains("<key>NSCameraUsageDescription</key>"));
        assert!(entitlements.contains("<key>com.apple.security.device.camera</key>"));
        assert!(!info.contains("NSMicrophoneUsageDescription"));
        assert!(!entitlements.contains("audio-input"));
    }
}
