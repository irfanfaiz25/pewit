//! Copies a secret (D-200): marked as one for clipboard managers, kept on this Mac, and gone from the clipboard after a
//! minute unless something else was copied meanwhile.

#![allow(unsafe_code)] // the type of plain text is a constant of AppKit.

use std::sync::atomic::{AtomicIsize, Ordering};
use std::thread;
use std::time::Duration;

use objc2_app_kit::{NSPasteboard, NSPasteboardContentsOptions, NSPasteboardTypeString};
use objc2_foundation::{NSString, ns_string};
use tauri::AppHandle;

const KEPT_FOR: Duration = Duration::from_secs(60);

const NOTHING: isize = -1;
/// The change count of the clipboard right after a secret was put on it.
static OURS: AtomicIsize = AtomicIsize::new(NOTHING);

fn put(pasteboard: &NSPasteboard, value: &str) -> bool {
    // Not on the clipboard of the person's iPhone or other Macs.
    pasteboard.prepareForNewContentsWithOptions(NSPasteboardContentsOptions::CurrentHostOnly);
    // SAFETY: `NSPasteboardTypeString` is a constant string exported by AppKit.
    let text = unsafe { NSPasteboardTypeString };
    let done = pasteboard.setString_forType(&NSString::from_str(value), text);
    // What clipboard managers look for before they keep something (nspasteboard.org).
    pasteboard.setString_forType(ns_string!(""), ns_string!("org.nspasteboard.ConcealedType"));
    done
}

/// Empties the clipboard if the secret with this change count is still on it.
fn empty(pasteboard: &NSPasteboard, count: isize) {
    if pasteboard.changeCount() == count {
        pasteboard.clearContents();
    }
    let _ = OURS.compare_exchange(count, NOTHING, Ordering::SeqCst, Ordering::SeqCst);
}

/// Puts a secret on the clipboard, for a minute.
pub fn copy(app: &AppHandle, value: &str) -> bool {
    let pasteboard = NSPasteboard::generalPasteboard();
    let done = put(&pasteboard, value);
    let count = pasteboard.changeCount();
    OURS.store(count, Ordering::SeqCst);
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(KEPT_FOR);
        let _ = app.run_on_main_thread(move || empty(&NSPasteboard::generalPasteboard(), count));
    });
    done
}

/// Pewit quits: nobody would empty the clipboard later.
pub fn leave() {
    let count = OURS.load(Ordering::SeqCst);
    if count != NOTHING {
        empty(&NSPasteboard::generalPasteboard(), count);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_is_marked_as_one_and_only_that_one_is_removed() {
        // A clipboard of its own: the person's is left alone.
        let own = NSPasteboard::pasteboardWithUniqueName();
        assert!(put(&own, "hunter2"));
        let types = own.types().unwrap();
        assert!(types.containsObject(ns_string!("org.nspasteboard.ConcealedType")));

        let secret = own.changeCount();
        own.clearContents();
        // SAFETY: a constant string exported by AppKit.
        let text = unsafe { NSPasteboardTypeString };
        own.setString_forType(ns_string!("other"), text);
        empty(&own, secret);
        assert_eq!(own.stringForType(text).unwrap().to_string(), "other");

        put(&own, "hunter2");
        empty(&own, own.changeCount());
        assert!(own.stringForType(text).is_none());
    }
}
