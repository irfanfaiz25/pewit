//! macOS notifications, for a message nobody can see in the island (D-073). Sent with Foundation, so that a click can lead to
//! what it is about (D-194, KI-039); the Tauri plugin that did this before had no word of a click.
//!
//! It is the older API of macOS on purpose: the plugin used the same one, so the permission a person gave stays, and it needs
//! no dependency. Nothing is asked for at launch: macOS asks by itself with the first notification (AGENTS rule 3).
//!
//! A program outside an app bundle (`pnpm dev`) has no notifications; there the words go to the terminal.

#![allow(unsafe_code)] // A delegate class and untyped user info.
#![allow(deprecated)] // `NSUserNotification`, see above.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, ProtocolObject};
use objc2::{MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_foundation::{
    NSBundle, NSDictionary, NSObject, NSObjectProtocol, NSString, NSUserNotification,
    NSUserNotificationCenter, NSUserNotificationCenterDelegate, ns_string,
};
use tauri::AppHandle;

/// What a click leads to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Leads {
    /// Only to Pewit, as macOS does by itself.
    App,
    /// To this finding, in its tab.
    Finding(String),
}

/// The key of a finding's id in the notification, which macOS keeps with it.
fn finding_key() -> &'static NSString {
    ns_string!("finding")
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class has no ivars or Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "PewitNoticeDelegate"]
    struct NoticeDelegate;

    // SAFETY: nothing to uphold.
    unsafe impl NSObjectProtocol for NoticeDelegate {}

    // SAFETY: the signatures are those of the protocol.
    unsafe impl NSUserNotificationCenterDelegate for NoticeDelegate {
        #[unsafe(method(userNotificationCenter:didActivateNotification:))]
        fn activated(&self, center: &NSUserNotificationCenter, notice: &NSUserNotification) {
            center.removeDeliveredNotification(notice);
            if let Leads::Finding(id) = leads_of(notice) {
                super::island::notice_clicked(id);
            }
        }

        /// Also while Pewit is the active app: one is only sent when the island cannot say it.
        #[unsafe(method(userNotificationCenter:shouldPresentNotification:))]
        fn should_present(&self, _: &NSUserNotificationCenter, _: &NSUserNotification) -> bool {
            true
        }
    }
);

fn center() -> Option<Retained<NSUserNotificationCenter>> {
    // Without a bundle there is none, and asking for it would end the program.
    NSBundle::mainBundle().bundleIdentifier()?;
    Some(NSUserNotificationCenter::defaultUserNotificationCenter())
}

/// Listens for clicks. Once, from `setup`, on the main thread.
pub fn listen() {
    let (Some(mtm), Some(center)) = (MainThreadMarker::new(), center()) else {
        return;
    };
    // SAFETY: `init` is NSObject's.
    let delegate: Retained<NoticeDelegate> =
        unsafe { msg_send![super(NoticeDelegate::alloc(mtm).set_ivars(())), init] };
    // SAFETY: the center does not retain its delegate, which is why it is never let go.
    unsafe { center.setDelegate(Some(ProtocolObject::from_ref(&*delegate))) };
    std::mem::forget(delegate);
}

fn notice(title: &str, body: &str, leads: &Leads) -> Retained<NSUserNotification> {
    let notice = NSUserNotification::new();
    notice.setTitle(Some(&NSString::from_str(title)));
    notice.setInformativeText(Some(&NSString::from_str(body)));
    notice.setHasActionButton(false);
    if let Leads::Finding(id) = leads {
        let id: Retained<AnyObject> =
            Retained::into_super(Retained::into_super(NSString::from_str(id)));
        let about =
            NSDictionary::<NSString, AnyObject>::from_retained_objects(&[finding_key()], &[id]);
        // SAFETY: a dictionary of strings, which is a property list.
        unsafe { notice.setUserInfo(Some(&about)) };
    }
    notice
}

fn leads_of(notice: &NSUserNotification) -> Leads {
    notice
        .userInfo()
        .and_then(|about| about.objectForKey(finding_key()))
        .and_then(|id| id.downcast::<NSString>().ok())
        .map_or(Leads::App, |id| Leads::Finding(id.to_string()))
}

/// Sends a notification, without a sound. Returns whether it could be handed to macOS.
pub fn send(app: &AppHandle, title: &str, body: &str, leads: Leads) -> bool {
    if NSBundle::mainBundle().bundleIdentifier().is_none() {
        eprintln!("notification (needs the built app): {title}. {body}");
        return false;
    }
    let (title, body) = (title.to_owned(), body.to_owned());
    let sent = app.run_on_main_thread(move || {
        if let Some(center) = center() {
            center.deliverNotification(&notice(&title, &body, &leads));
        }
    });
    if let Err(error) = &sent {
        eprintln!("could not show a notification: {error}");
    }
    sent.is_ok()
}

#[cfg(test)]
mod tests {
    use objc2::ClassType;

    use super::*;

    #[test]
    fn the_delegate_is_a_class_macos_accepts() {
        // Made at the first use, where a wrong signature ends the program.
        let answers = |selector| NoticeDelegate::class().instance_method(selector).is_some();
        assert!(answers(
            objc2::sel!(userNotificationCenter:didActivateNotification:)
        ));
        assert!(answers(
            objc2::sel!(userNotificationCenter:shouldPresentNotification:)
        ));
    }

    #[test]
    fn a_notification_remembers_the_finding_it_is_about() {
        let about = Leads::Finding("f1".into());
        let made = notice("Budi fixed a finding", "Total, Shop", &about);
        assert_eq!(leads_of(&made), about);
        assert_eq!(made.title().unwrap().to_string(), "Budi fixed a finding");
        assert_eq!(leads_of(&notice("Reminder", "", &Leads::App)), Leads::App);
    }
}
