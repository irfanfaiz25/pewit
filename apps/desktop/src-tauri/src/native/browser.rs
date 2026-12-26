//! Which page the browser in front shows (D-160), asked with Apple Events.
//!
//! macOS asks the person once per browser whether Pewit may do that (System Settings → Privacy & Security →
//! Automation). Taking a finding never brings that question up: it only looks whether the answer is yes already. The
//! question comes from the button in the card. The script runs in `osascript`, so a browser that does not answer can be
//! left behind, and nothing of it runs on the main thread.

#![allow(unsafe_code)] // The permission check is a C API of the Apple Event Manager.

use std::ffi::c_void;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use ts_rs::TS;

use crate::domain::findings::page::{Browser, Page, page_from};

const OSASCRIPT: &str = "/usr/bin/osascript";
const SETTINGS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation";
/// A browser answers in about a tenth of a second; one that hangs is not waited for.
const ANSWER_WITHIN: Duration = Duration::from_secs(2);
const LOOK_EVERY: Duration = Duration::from_millis(10);

/// Whether Pewit may ask a browser.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BrowserAccess {
    Allowed,
    /// The person was never asked.
    Ask,
    Denied,
    /// The browser is not running, or macOS gave no answer.
    Unknown,
}

impl BrowserAccess {
    fn from_status(status: i32) -> Self {
        match status {
            0 => Self::Allowed,
            // errAEEventWouldRequireUserConsent
            -1744 => Self::Ask,
            // errAEEventNotPermitted
            -1743 => Self::Denied,
            _ => Self::Unknown,
        }
    }

    /// As in the address of the card (`&access=`).
    pub const fn key(self) -> &'static str {
        match self {
            Self::Allowed => "allowed",
            Self::Ask => "ask",
            Self::Denied => "denied",
            Self::Unknown => "unknown",
        }
    }
}

/// `AEDesc`, which the headers pack to two bytes.
#[repr(C, packed(2))]
struct AEDesc {
    kind: u32,
    handle: *mut c_void,
}

const fn code(text: [u8; 4]) -> u32 {
    u32::from_be_bytes(text)
}

const APPLICATION_BUNDLE_ID: u32 = code(*b"bund");
const WILD_CARD: u32 = code(*b"****");

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AECreateDesc(kind: u32, data: *const c_void, size: isize, result: *mut AEDesc) -> i16;
    fn AEDisposeDesc(desc: *mut AEDesc) -> i16;
    fn AEDeterminePermissionToAutomateTarget(
        target: *const AEDesc,
        event_class: u32,
        event_id: u32,
        ask: u8,
    ) -> i32;
}

/// Whether Pewit may ask `browser`. With `ask` macOS puts the question to the person when it never did, and this waits
/// for the answer: never on the main thread.
pub fn access(browser: Browser, ask: bool) -> BrowserAccess {
    let id = browser.bundle_id();
    let mut target = AEDesc {
        kind: 0,
        handle: std::ptr::null_mut(),
    };
    // SAFETY: `id` is alive during the call, which copies its bytes; `target` is filled before it is used, only when
    // that worked, and disposed of once.
    unsafe {
        if AECreateDesc(
            APPLICATION_BUNDLE_ID,
            id.as_ptr().cast(),
            id.len().cast_signed(),
            &raw mut target,
        ) != 0
        {
            return BrowserAccess::Unknown;
        }
        let status = AEDeterminePermissionToAutomateTarget(
            &raw const target,
            WILD_CARD,
            WILD_CARD,
            u8::from(ask),
        );
        AEDisposeDesc(&raw mut target);
        BrowserAccess::from_status(status)
    }
}

/// The page in the front window of `browser`. Only call it when [`access`] allows it, or macOS asks now.
pub fn page(browser: Browser) -> Option<Page> {
    page_from(&answer(
        Command::new(OSASCRIPT).arg("-e").arg(browser.script()),
        ANSWER_WITHIN,
    )?)
}

/// What `command` prints, or nothing when it fails or takes longer than `within`; then it is stopped.
fn answer(command: &mut Command, within: Duration) -> Option<String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let started = Instant::now();
    let worked = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if started.elapsed() < within => std::thread::sleep(LOOK_EVERY),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
        }
    };
    if !worked {
        return None;
    }
    // An address and a title fit in the pipe, so the child never waits for this.
    let mut text = String::new();
    child.stdout.take()?.read_to_string(&mut text).ok()?;
    Some(text)
}

/// The answer to "Fill in from …" in the card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BrowserPage {
    pub access: BrowserAccess,
    /// Empty when the browser shows no web page.
    pub address: String,
    pub title: String,
}

/// Reads the page of a browser for the card, and asks the person first when macOS never did.
#[tauri::command]
pub async fn finding_browser_page(browser: Browser) -> BrowserPage {
    let read = tauri::async_runtime::spawn_blocking(move || {
        let access = access(browser, true);
        let page = if access == BrowserAccess::Allowed {
            page(browser)
        } else {
            None
        };
        (access, page.unwrap_or_default())
    });
    let (access, page) = read
        .await
        .unwrap_or((BrowserAccess::Unknown, Page::default()));
    BrowserPage {
        access,
        address: page.address,
        title: page.title,
    }
}

/// Opens System Settings where the answer about a browser can be changed.
#[tauri::command]
pub fn open_automation_settings() -> bool {
    Command::new("/usr/bin/open")
        .arg(SETTINGS_URL)
        .spawn()
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answers_of_macos_are_told_apart() {
        assert_eq!(BrowserAccess::from_status(0), BrowserAccess::Allowed);
        assert_eq!(BrowserAccess::from_status(-1744), BrowserAccess::Ask);
        assert_eq!(BrowserAccess::from_status(-1743), BrowserAccess::Denied);
        assert_eq!(BrowserAccess::from_status(-600), BrowserAccess::Unknown);
        for access in [
            BrowserAccess::Allowed,
            BrowserAccess::Ask,
            BrowserAccess::Denied,
            BrowserAccess::Unknown,
        ] {
            assert_eq!(
                serde_json::to_value(access).unwrap(),
                serde_json::json!(access.key())
            );
        }
    }

    #[test]
    fn a_program_that_hangs_or_fails_gives_no_answer() {
        let quick = Duration::from_millis(150);
        let started = Instant::now();
        assert_eq!(answer(Command::new("/bin/sleep").arg("30"), quick), None);
        assert!(started.elapsed() < Duration::from_secs(5));
        assert_eq!(
            answer(&mut Command::new("/usr/bin/false"), ANSWER_WITHIN),
            None
        );
        assert_eq!(answer(&mut Command::new("/no/such/program"), quick), None);
        assert_eq!(
            answer(Command::new("/bin/echo").arg("hello"), ANSWER_WITHIN).as_deref(),
            Some("hello\n")
        );
    }

    /// The scripts compile with the words of the browsers on this Mac. Nothing is asked of a browser.
    #[test]
    #[ignore = "needs the browsers installed; run it by hand"]
    fn the_scripts_compile() {
        for browser in [
            Browser::Chrome,
            Browser::Edge,
            Browser::Dia,
            Browser::Safari,
        ] {
            let made = Command::new("/usr/bin/osacompile")
                .args(["-o", "/dev/null", "-e", &browser.script()])
                .status()
                .unwrap();
            assert!(made.success(), "{browser:?}");
        }
    }
}
