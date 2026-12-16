//! Follows whether Pewit is the active app, so the unpinned sticky panel can sit in front while
//! Pewit is active and fall back to an ordinary window when another app is (feedback item 13).
//!
//! AppKit posts `NSApplicationDidBecomeActiveNotification` and `...DidResignActiveNotification`
//! on the main thread; a small Objective-C object receives them and calls into `sticky.rs`.

#![allow(unsafe_code)] // Objective-C class definition and notification centre calls.

use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::NSObject;
use objc2::{MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSApplication, NSApplicationDidBecomeActiveNotification,
    NSApplicationDidResignActiveNotification,
};
use objc2_foundation::{NSNotification, NSNotificationCenter};
use tauri::AppHandle;

use super::sticky;

/// The app the observer reports to. Set once, by `watch`.
static APP: OnceLock<AppHandle> = OnceLock::new();

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class has no ivars or Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "PewitActivationObserver"]
    struct ActivationObserver;

    impl ActivationObserver {
        #[unsafe(method(didBecomeActive:))]
        fn did_become_active(&self, _note: &NSNotification) {
            if let Some(app) = APP.get() {
                sticky::app_activation_changed(app, true);
            }
        }

        #[unsafe(method(didResignActive:))]
        fn did_resign_active(&self, _note: &NSNotification) {
            if let Some(app) = APP.get() {
                sticky::app_activation_changed(app, false);
            }
        }
    }
);

impl ActivationObserver {
    fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(());
        // SAFETY: `init` is NSObject's designated initializer.
        unsafe { msg_send![super(this), init] }
    }
}

/// Starts following the app's activation. Call once, on the main thread (the `setup` hook).
pub fn watch(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else {
        eprintln!("activation: not on the main thread, the sticky panel keeps its level");
        return;
    };
    if APP.set(app.clone()).is_err() {
        return; // already watching
    }
    let observer = ActivationObserver::new(mtm);
    let center = NSNotificationCenter::defaultCenter();
    // SAFETY: the selectors exist on the observer with the `(&NSNotification)` signature, and the
    // observer is kept alive for the rest of the run (below), so the centre never calls a freed one.
    unsafe {
        center.addObserver_selector_name_object(
            &observer,
            sel!(didBecomeActive:),
            Some(NSApplicationDidBecomeActiveNotification),
            None,
        );
        center.addObserver_selector_name_object(
            &observer,
            sel!(didResignActive:),
            Some(NSApplicationDidResignActiveNotification),
            None,
        );
    }
    // The notification centre does not retain its observers; this one lives as long as the app.
    std::mem::forget(observer);
}

/// Whether Pewit is the active app right now (false off the main thread).
pub fn is_active() -> bool {
    MainThreadMarker::new().is_some_and(|mtm| NSApplication::sharedApplication(mtm).isActive())
}
