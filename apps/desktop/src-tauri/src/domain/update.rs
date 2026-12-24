//! What Pewit remembers about updates (D-061, D-141), and the rules on it. Pure: the network,
//! the download and the windows are in `native/updater.rs`.

use serde::{Deserialize, Serialize};

/// A version and what is new in it, as written in the changelog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Release {
    pub version: String,
    #[serde(default)]
    pub notes: Option<String>,
}

/// The part of the stored settings that is about releases.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct UpdateRecord {
    /// The newest version the last check found, kept so it is still shown after a restart.
    available: Option<Release>,
    /// The version that was running when `available` was found. Once another one runs (the update,
    /// or an install by hand), what was found is old news.
    found_on: Option<String>,
    /// The person chose "Skip this version".
    skipped: Option<String>,
    /// What was last installed from inside Pewit, for "what's new" after the restart.
    installed: Option<Release>,
    /// The question "check once a day?" was put to the person.
    asked_daily: bool,
}

impl UpdateRecord {
    /// A check found `release` while `current` was running.
    pub fn found(&mut self, release: Release, current: &str) {
        self.available = Some(release);
        self.found_on = Some(current.to_owned());
    }

    /// A check found nothing newer, or the channel changed (another feed).
    pub fn clear_found(&mut self) {
        self.available = None;
        self.found_on = None;
    }

    /// The update to show while `current` is running, skipped or not.
    pub fn available(&self, current: &str) -> Option<&Release> {
        self.available.as_ref().filter(|release| {
            self.found_on.as_deref() == Some(current) && release.version != current
        })
    }

    pub fn skip(&mut self, version: &str) {
        self.skipped = Some(version.to_owned());
    }

    pub fn is_skipped(&self, version: &str) -> bool {
        self.skipped.as_deref() == Some(version)
    }

    /// `release` was installed and takes over at the next start.
    pub fn installed(&mut self, release: Release) {
        self.installed = Some(release);
        self.clear_found();
    }

    /// What to tell once after an update: only when the installed version is the one running.
    pub fn whats_new(&self, current: &str) -> Option<&Release> {
        self.installed
            .as_ref()
            .filter(|release| release.version == current)
    }

    pub fn whats_new_seen(&mut self) {
        self.installed = None;
    }

    /// Whether to ask about the daily check: once, and only while it is off.
    pub fn should_ask_daily(&self, auto: bool) -> bool {
        !auto && !self.asked_daily
    }

    pub fn asked_daily(&mut self) {
        self.asked_daily = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(version: &str) -> Release {
        Release {
            version: version.to_owned(),
            notes: Some("### Added\n\n- Things".to_owned()),
        }
    }

    #[test]
    fn what_was_found_shows_until_another_version_runs() {
        let mut record = UpdateRecord::default();
        record.found(release("1.0.0-beta.15"), "1.0.0-beta.14");
        assert!(record.available("1.0.0-beta.14").is_some());
        assert!(record.available("1.0.0-beta.15").is_none(), "installed");
        assert!(record.available("1.0.0-beta.16").is_none(), "newer by hand");
        record.clear_found();
        assert!(record.available("1.0.0-beta.14").is_none());
    }

    #[test]
    fn skipping_is_for_one_version() {
        let mut record = UpdateRecord::default();
        record.skip("1.0.0-beta.15");
        assert!(record.is_skipped("1.0.0-beta.15"));
        assert!(!record.is_skipped("1.0.0-beta.16"));
    }

    #[test]
    fn whats_new_is_told_once_and_only_on_the_installed_version() {
        let mut record = UpdateRecord::default();
        record.found(release("1.0.0-beta.15"), "1.0.0-beta.14");
        record.installed(release("1.0.0-beta.15"));
        assert!(record.available("1.0.0-beta.14").is_none());
        assert!(record.whats_new("1.0.0-beta.14").is_none(), "not restarted");
        assert!(record.whats_new("1.0.0-beta.15").is_some());
        record.whats_new_seen();
        assert!(record.whats_new("1.0.0-beta.15").is_none());
    }

    #[test]
    fn the_daily_check_is_asked_about_once_and_not_when_it_is_on() {
        let mut record = UpdateRecord::default();
        assert!(record.should_ask_daily(false));
        assert!(!record.should_ask_daily(true));
        record.asked_daily();
        assert!(!record.should_ask_daily(false));
    }
}
