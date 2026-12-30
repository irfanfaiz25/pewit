//! Calendar events from macOS (EventKit), read only (17E, D-121).
//!
//! Pewit never creates, changes or deletes an event, and keeps none: `events` returns what is on the
//! calendars for a window of time and the caller drops it after use. The Calendars permission is asked for
//! by [`request_access`], which the Settings switch calls, never at launch.

#![allow(unsafe_code)] // EventKit is an Objective-C API.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{OnceLock, mpsc};
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject};
use objc2::{AnyThread, define_class, msg_send, sel};
use objc2_app_kit::NSWorkspace;
use objc2_event_kit::{
    EKAuthorizationStatus, EKEntityType, EKEvent, EKEventStatus, EKEventStore,
    EKEventStoreChangedNotification, EKParticipantStatus,
};
use objc2_foundation::{NSDate, NSError, NSNotification, NSNotificationCenter, NSString, NSURL};
use serde::Serialize;
use ts_rs::TS;

use crate::domain::calendar::RawEvent;
use crate::services::CalendarSource;

/// How long to wait for the person to answer the system's permission dialog.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// Where the Calendars permission stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CalendarAccess {
    /// Not asked yet: the switch will ask.
    NotDetermined,
    Granted,
    /// Refused in System Settings (or write-only, which cannot read).
    Denied,
    /// A profile or parental control forbids it.
    Restricted,
}

fn status_to_access(status: EKAuthorizationStatus) -> CalendarAccess {
    if status == EKAuthorizationStatus::NotDetermined {
        CalendarAccess::NotDetermined
    } else if status == EKAuthorizationStatus::FullAccess {
        CalendarAccess::Granted
    } else if status == EKAuthorizationStatus::Restricted {
        CalendarAccess::Restricted
    } else {
        CalendarAccess::Denied
    }
}

/// The permission as it is now. Never shows a dialog.
pub fn access() -> CalendarAccess {
    // SAFETY: a class method with a plain integer argument.
    let status = unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
    status_to_access(status)
}

/// Asks for read access to events (a system dialog the first time) and returns the answer. Blocks until the
/// person answers, so call it off the main thread.
pub fn request_access() -> CalendarAccess {
    let now = access();
    if now != CalendarAccess::NotDetermined {
        return now;
    }
    let (tx, rx) = mpsc::channel::<bool>();
    let handler = RcBlock::new(move |granted: Bool, _error: *mut NSError| {
        let _ = tx.send(granted.as_bool());
    });
    // SAFETY: `handler` is a valid block and outlives the call; EventKit copies it.
    unsafe {
        let store = EKEventStore::new();
        store.requestFullAccessToEventsWithCompletion(&*handler as *const _ as *mut _);
    }
    // The answer also shows up in the status, which is what the rest of the app reads.
    let _ = rx.recv_timeout(ANSWER_TIMEOUT);
    access()
}

fn to_date(ms: i64) -> objc2::rc::Retained<NSDate> {
    NSDate::dateWithTimeIntervalSince1970(ms as f64 / 1000.0)
}

fn date_ms(date: &NSDate) -> i64 {
    (date.timeIntervalSince1970() * 1000.0).round() as i64
}

/// Whether it was cancelled, or the person said no to it.
///
/// # Safety
/// `event` belongs to a store that is still alive.
unsafe fn is_off(event: &EKEvent) -> bool {
    // SAFETY: plain getters; the caller keeps the store alive.
    unsafe {
        event.status() == EKEventStatus::Canceled
            || event.attendees().is_some_and(|all| {
                all.iter().any(|one| {
                    one.isCurrentUser() && one.participantStatus() == EKParticipantStatus::Declined
                })
            })
    }
}

/// What to do when the calendar changed. Set once, by `on_change`.
static CHANGED: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();
/// Whether anybody wants to hear it. macOS keeps telling once it was asked, so while the switch is off it is not passed on.
static LISTENING: AtomicBool = AtomicBool::new(false);

fn tell(listening: &AtomicBool, changed: Option<&(dyn Fn() + Send + Sync)>) {
    if listening.load(Ordering::Relaxed)
        && let Some(changed) = changed
    {
        changed();
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class has no ivars or Drop.
    #[unsafe(super(NSObject))]
    #[name = "PewitCalendarObserver"]
    struct CalendarObserver;

    impl CalendarObserver {
        /// Comes on whichever thread EventKit is on.
        #[unsafe(method(changed:))]
        fn changed(&self, _note: &NSNotification) {
            tell(&LISTENING, CHANGED.get().map(AsRef::as_ref));
        }
    }
);

/// Not to be told any more, until `on_change` is called again.
pub fn stop_telling() {
    LISTENING.store(false, Ordering::Relaxed);
}

/// Calls `changed` whenever macOS says that the calendar changed, until `stop_telling`. Does nothing without the permission;
/// the second time it only goes on with what was given first.
pub fn on_change(changed: impl Fn() + Send + Sync + 'static) {
    LISTENING.store(true, Ordering::Relaxed);
    if access() != CalendarAccess::Granted || CHANGED.set(Box::new(changed)).is_err() {
        return;
    }
    // SAFETY: `init` is NSObject's designated initializer, the selector exists on the observer with the `(&NSNotification)`
    // signature, and both objects are kept alive for the rest of the run (below).
    unsafe {
        // macOS tells only an app that has a store.
        let store = EKEventStore::new();
        let observer: Retained<CalendarObserver> =
            msg_send![super(CalendarObserver::alloc().set_ivars(())), init];
        NSNotificationCenter::defaultCenter().addObserver_selector_name_object(
            &observer,
            sel!(changed:),
            Some(EKEventStoreChangedNotification),
            None,
        );
        std::mem::forget(observer);
        std::mem::forget(store);
    }
}

/// The calendars of this Mac, for the services.
pub struct EventKit;

impl CalendarSource for EventKit {
    fn events(&self, from_ms: i64, to_ms: i64) -> Vec<RawEvent> {
        events(from_ms, to_ms)
    }
}

/// The events that overlap `[from_ms, to_ms)`, from every calendar. Empty unless access is granted.
pub fn events(from_ms: i64, to_ms: i64) -> Vec<RawEvent> {
    if access() != CalendarAccess::Granted {
        return Vec::new();
    }
    // SAFETY: the store, predicate and events are retained objects used on this thread only; the
    // getters have no preconditions.
    unsafe {
        let store = EKEventStore::new();
        let predicate = store.predicateForEventsWithStartDate_endDate_calendars(
            &to_date(from_ms),
            &to_date(to_ms),
            None,
        );
        store
            .eventsMatchingPredicate(&predicate)
            .iter()
            .map(|event| {
                let start_ms = date_ms(&event.startDate());
                let identifier = event
                    .eventIdentifier()
                    .map(|id| id.to_string())
                    .unwrap_or_default();
                let mut texts = Vec::new();
                if let Some(url) = event.URL().and_then(|url| url.absoluteString()) {
                    texts.push(url.to_string());
                }
                if let Some(location) = event.location() {
                    texts.push(location.to_string());
                }
                if let Some(notes) = event.notes() {
                    texts.push(notes.to_string());
                }
                RawEvent {
                    id: format!("{identifier}|{start_ms}"),
                    title: event.title().to_string(),
                    start_ms,
                    end_ms: date_ms(&event.endDate()),
                    all_day: event.isAllDay(),
                    off: is_off(&event),
                    texts,
                }
            })
            .collect()
    }
}

/// Opens a link in the default browser or app. The caller has already checked the link
/// (`domain::calendar::join_link`).
pub fn open_link(url: &str) -> bool {
    let url = NSURL::URLWithString(&NSString::from_str(url));
    url.is_some_and(|url| NSWorkspace::sharedWorkspace().openURL(&url))
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::ClassType;

    #[test]
    fn the_observer_class_registers() {
        assert_eq!(
            CalendarObserver::class().name().to_str(),
            Ok("PewitCalendarObserver")
        );
    }

    #[test]
    fn a_change_is_passed_on_only_while_the_switch_is_on() {
        let heard = std::sync::atomic::AtomicU32::new(0);
        let changed: &(dyn Fn() + Send + Sync) = &|| {
            heard.fetch_add(1, Ordering::Relaxed);
        };
        let listening = AtomicBool::new(false);
        tell(&listening, Some(changed));
        assert_eq!(heard.load(Ordering::Relaxed), 0);
        listening.store(true, Ordering::Relaxed);
        tell(&listening, Some(changed));
        tell(&listening, None);
        assert_eq!(heard.load(Ordering::Relaxed), 1);
    }
}
