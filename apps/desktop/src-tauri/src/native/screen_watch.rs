//! Follows whether anyone can see the screen: locked, displays asleep, another user's session, or
//! Pewit hidden (Cmd+H). The island (D-073) shows nothing then, and alerts go to a macOS
//! notification instead, so they wait in Notification Center.
//!
//! AppKit and the distributed notification centre post these on the main thread; the state is kept
//! in atomics so the scheduler thread can read it.

#![allow(unsafe_code)] // Objective-C class definition and notification centre calls.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use objc2::rc::Retained;
use objc2::runtime::NSObject;
use objc2::{MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSApplicationDidHideNotification, NSApplicationDidUnhideNotification, NSWorkspace,
    NSWorkspaceScreensDidSleepNotification, NSWorkspaceScreensDidWakeNotification,
    NSWorkspaceSessionDidBecomeActiveNotification, NSWorkspaceSessionDidResignActiveNotification,
    NSWorkspaceWillSleepNotification,
};
use objc2_foundation::{
    NSDistributedNotificationCenter, NSNotification, NSNotificationCenter,
    NSNotificationSuspensionBehavior, NSString,
};

use crate::domain::island::Screen;

static LOCKED: AtomicBool = AtomicBool::new(false);
static ASLEEP: AtomicBool = AtomicBool::new(false);
static AWAY: AtomicBool = AtomicBool::new(false);
static HIDDEN: AtomicBool = AtomicBool::new(false);
static WATCHING: AtomicBool = AtomicBool::new(false);

/// Posted by the login window when the screen locks and unlocks (not public API constants, but
/// stable names used by many apps for years).
const SCREEN_LOCKED: &str = "com.apple.screenIsLocked";
const SCREEN_UNLOCKED: &str = "com.apple.screenIsUnlocked";
/// The screen saver covers the screen, which is not always locked then.
const SAVER_STARTED: &str = "com.apple.screensaver.didstart";

/// What the island needs to know right now.
pub fn screen() -> Screen {
    Screen {
        locked: LOCKED.load(Ordering::Relaxed) || AWAY.load(Ordering::Relaxed),
        asleep: ASLEEP.load(Ordering::Relaxed),
        app_hidden: HIDDEN.load(Ordering::Relaxed),
    }
}

/// What to do when the person is back (the displays woke, or the screen was unlocked). Timers stand still while the Mac
/// sleeps, so what became due meanwhile is looked at now.
static ON_BACK: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

pub fn on_back(work: impl Fn() + Send + Sync + 'static) {
    let _ = ON_BACK.set(Box::new(work));
}

fn came_back() {
    if let Some(work) = ON_BACK.get() {
        work();
    }
}

/// What to do when nobody can see the screen any more: it was locked, the screen saver covers it, its displays went dark, the Mac goes to sleep, someone
/// else's session is in front, or Pewit was hidden. Runs on the main thread, and more than once for one absence.
static ON_AWAY: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

pub fn on_away(work: impl Fn() + Send + Sync + 'static) {
    let _ = ON_AWAY.set(Box::new(work));
}

fn went_away() {
    if let Some(work) = ON_AWAY.get() {
        work();
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class has no ivars or Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "PewitScreenObserver"]
    struct ScreenObserver;

    impl ScreenObserver {
        #[unsafe(method(locked:))]
        fn locked(&self, _note: &NSNotification) {
            LOCKED.store(true, Ordering::Relaxed);
            went_away();
        }

        #[unsafe(method(unlocked:))]
        fn unlocked(&self, _note: &NSNotification) {
            LOCKED.store(false, Ordering::Relaxed);
            came_back();
        }

        #[unsafe(method(slept:))]
        fn slept(&self, _note: &NSNotification) {
            ASLEEP.store(true, Ordering::Relaxed);
            went_away();
        }

        #[unsafe(method(covered:))]
        fn covered(&self, _note: &NSNotification) {
            went_away();
        }

        /// The displays may already be dark, or go dark only after this.
        #[unsafe(method(sleeps:))]
        fn sleeps(&self, _note: &NSNotification) {
            went_away();
        }

        #[unsafe(method(woke:))]
        fn woke(&self, _note: &NSNotification) {
            ASLEEP.store(false, Ordering::Relaxed);
            came_back();
        }

        #[unsafe(method(sessionAway:))]
        fn session_away(&self, _note: &NSNotification) {
            AWAY.store(true, Ordering::Relaxed);
            went_away();
        }

        #[unsafe(method(sessionBack:))]
        fn session_back(&self, _note: &NSNotification) {
            AWAY.store(false, Ordering::Relaxed);
        }

        #[unsafe(method(hid:))]
        fn hid(&self, _note: &NSNotification) {
            HIDDEN.store(true, Ordering::Relaxed);
            went_away();
        }

        #[unsafe(method(unhid:))]
        fn unhid(&self, _note: &NSNotification) {
            HIDDEN.store(false, Ordering::Relaxed);
        }
    }
);

impl ScreenObserver {
    fn new(mtm: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(());
        // SAFETY: `init` is NSObject's designated initializer.
        unsafe { msg_send![super(this), init] }
    }
}

/// Starts following the screen. Call once, on the main thread (the `setup` hook).
pub fn watch() {
    let Some(mtm) = MainThreadMarker::new() else {
        eprintln!("screen watch: not on the main thread; alerts always go to notifications too");
        return;
    };
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    let observer = ScreenObserver::new(mtm);
    let distributed = NSDistributedNotificationCenter::defaultCenter();
    let workspace = NSWorkspace::sharedWorkspace().notificationCenter();
    let local = NSNotificationCenter::defaultCenter();
    let locked = NSString::from_str(SCREEN_LOCKED);
    let unlocked = NSString::from_str(SCREEN_UNLOCKED);
    let saver = NSString::from_str(SAVER_STARTED);
    // SAFETY: each selector exists on the observer with the `(&NSNotification)` signature, and the
    // observer is kept alive for the rest of the run (below), so no centre calls a freed one.
    unsafe {
        for (selector, name) in [
            (sel!(locked:), &locked),
            (sel!(covered:), &saver),
            (sel!(unlocked:), &unlocked),
        ] {
            // At once: while another app is in front, macOS would hold these back, and a secret stay open meanwhile (D-210).
            distributed.addObserver_selector_name_object_suspensionBehavior(
                &observer,
                selector,
                Some(name),
                None,
                NSNotificationSuspensionBehavior::DeliverImmediately,
            );
        }
        for (selector, name) in [
            (sel!(slept:), NSWorkspaceScreensDidSleepNotification),
            (sel!(woke:), NSWorkspaceScreensDidWakeNotification),
            (sel!(sleeps:), NSWorkspaceWillSleepNotification),
            (
                sel!(sessionAway:),
                NSWorkspaceSessionDidResignActiveNotification,
            ),
            (
                sel!(sessionBack:),
                NSWorkspaceSessionDidBecomeActiveNotification,
            ),
        ] {
            workspace.addObserver_selector_name_object(&observer, selector, Some(name), None);
        }
        local.addObserver_selector_name_object(
            &observer,
            sel!(hid:),
            Some(NSApplicationDidHideNotification),
            None,
        );
        local.addObserver_selector_name_object(
            &observer,
            sel!(unhid:),
            Some(NSApplicationDidUnhideNotification),
            None,
        );
    }
    // The centres do not retain their observers; this one lives as long as the app.
    std::mem::forget(observer);
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::ClassType;

    #[test]
    fn the_observer_class_registers_and_nothing_is_hidden_at_first() {
        assert_eq!(
            ScreenObserver::class().name().to_str(),
            Ok("PewitScreenObserver")
        );
        assert!(screen().visible());
    }

    #[test]
    fn every_way_the_screen_goes_out_of_sight_is_told() {
        use std::sync::atomic::AtomicU32;
        static TOLD: AtomicU32 = AtomicU32::new(0);
        on_away(|| {
            TOLD.fetch_add(1, Ordering::SeqCst);
        });
        went_away();
        assert_eq!(TOLD.load(Ordering::SeqCst), 1);
        // The selectors that say so are all on the class.
        for selector in [
            sel!(locked:),
            sel!(covered:),
            sel!(slept:),
            sel!(sleeps:),
            sel!(sessionAway:),
            sel!(hid:),
        ] {
            assert!(ScreenObserver::class().instance_method(selector).is_some());
        }
    }
}
