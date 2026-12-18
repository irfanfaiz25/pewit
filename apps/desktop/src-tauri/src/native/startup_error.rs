//! A start that cannot go on, told in a window instead of a crash.
//!
//! The one case so far: the database was written by a newer Pewit (for example a build of the next version was run
//! on the same data, or the app was replaced by an older one). Opening it could lose data, so Pewit refuses; the
//! person is told what to do and nothing is touched.

use std::error::Error;

use objc2::MainThreadMarker;
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSAlertStyle, NSApplication, NSWorkspace};
use objc2_foundation::{NSString, NSURL};

use crate::store::db::DbError;

/// Where a newer Pewit can be had.
const RELEASES_URL: &str = "https://github.com/irfanfaiz25/pewit/releases/latest";

/// What the window says: the title, the explanation and the two buttons (download, quit).
#[derive(Debug, PartialEq, Eq)]
pub struct Words {
    pub title: &'static str,
    pub body: &'static str,
    pub download: &'static str,
    pub quit: &'static str,
}

/// The words of the window, in English or Indonesian.
pub fn words(indonesian: bool) -> Words {
    if indonesian {
        Words {
            title: "Versi Pewit ini terlalu lama untuk data Anda",
            body: "Data Anda dibuat atau dibuka oleh versi Pewit yang lebih baru, jadi versi ini tidak membukanya agar tidak ada yang rusak. Perbarui Pewit (misalnya dengan “brew upgrade --cask pewit”, atau unduh yang terbaru), lalu buka lagi. Data Anda tidak diubah.",
            download: "Buka halaman unduhan",
            quit: "Keluar",
        }
    } else {
        Words {
            title: "This version of Pewit is too old for your data",
            body: "Your data was made or opened by a newer version of Pewit, so this version does not open it, to keep it safe. Update Pewit (for example with “brew upgrade --cask pewit”, or download the latest), then open it again. Your data has not been changed.",
            download: "Open the download page",
            quit: "Quit",
        }
    }
}

/// Whether a setup error is "the data is from a newer Pewit".
pub fn is_newer_database(error: &(dyn Error + 'static)) -> bool {
    matches!(
        error.downcast_ref::<DbError>(),
        Some(DbError::FromTheFuture { .. })
    )
}

/// Shows the window and waits for an answer. Main thread only (the setup hook runs there). Returns without
/// showing anything when not on the main thread.
pub fn show_newer_database(indonesian: bool) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let text = words(indonesian);
    let alert = NSAlert::new(mtm);
    alert.setAlertStyle(NSAlertStyle::Warning);
    alert.setMessageText(&NSString::from_str(text.title));
    alert.setInformativeText(&NSString::from_str(text.body));
    alert.addButtonWithTitle(&NSString::from_str(text.download));
    alert.addButtonWithTitle(&NSString::from_str(text.quit));
    // The app has no window yet, so bring the alert in front of whatever else is open.
    #[allow(deprecated)]
    NSApplication::sharedApplication(mtm).activateIgnoringOtherApps(true);
    if alert.runModal() == NSAlertFirstButtonReturn {
        open_download_page();
    }
}

fn open_download_page() {
    if let Some(url) = NSURL::URLWithString(&NSString::from_str(RELEASES_URL)) {
        let _ = NSWorkspace::sharedWorkspace().openURL(&url);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_database_from_a_newer_version_is_explained() {
        let newer = DbError::FromTheFuture {
            found: 7,
            supported: 6,
        };
        assert!(is_newer_database(&newer));
        assert!(!is_newer_database(&DbError::ChecksumMismatch {
            version: 3
        }));
        let other = std::io::Error::other("disk");
        assert!(!is_newer_database(&other));
    }

    #[test]
    fn a_boxed_error_is_still_recognised() {
        // The setup hook sees `Box<dyn Error>`, not the concrete type.
        let boxed: Box<dyn Error> = Box::new(DbError::FromTheFuture {
            found: 9,
            supported: 7,
        });
        assert!(is_newer_database(boxed.as_ref()));
    }

    #[test]
    fn the_words_exist_in_both_languages_and_say_the_data_is_safe() {
        let (en, id) = (words(false), words(true));
        for text in [&en, &id] {
            assert!(!text.title.is_empty() && !text.download.is_empty() && !text.quit.is_empty());
            assert!(text.body.contains("brew upgrade --cask pewit"));
        }
        assert_ne!(en, id);
        assert!(en.body.contains("not been changed"));
        assert!(id.body.contains("tidak diubah"));
    }
}
