//! The island (D-073): short messages that grow out of the notch, one at a time.
//!
//! Pure rules only: what a message is, how long it stays, the order of the queue and when the
//! island takes the place of a macOS notification. Drawing and timing live in `native/island.rs`.

use std::collections::VecDeque;

use serde::Serialize;
use ts_rs::TS;

use crate::domain::prayer::ask::PrayerAsk;
use crate::domain::prayer::meeting::IslandMeeting;
use crate::domain::prayer::remind::IslandPrayer;

/// One line of text: white space (line breaks too) becomes single spaces, and a long text is cut
/// with an ellipsis. Counts characters, not bytes.
pub fn one_line(text: &str, max: usize) -> String {
    let joined = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if joined.chars().count() <= max {
        return joined;
    }
    let cut: String = joined.chars().take(max.saturating_sub(1)).collect();
    format!("{}…", cut.trim_end())
}

/// What a message is about. Decides its icon, how long it stays and what a click does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum IslandKind {
    /// A scan copied text or a code (the person's own action).
    Copied,
    /// A reminder fired; it offers Done and Snooze.
    Reminder,
    /// A check-in draft is ready.
    Checkin,
    /// An update of Pewit was found by the daily check.
    Update,
    /// Asked once: may Pewit check for updates daily (D-141)? It offers Yes and No.
    UpdateAsk,
    /// An AI agent changed something today for the first time (14D); a click opens Settings.
    Agent,
    /// An agent started working (17H, D-125); the lapwing perks up. A click opens the panel.
    AgentStarted,
    /// Every agent finished (17H, D-125); the lapwing hops. A click opens the panel.
    AgentFinished,
    /// The island's timer reached its end (D-138); a click opens the Timer tab.
    Timer,
    /// A prayer is near or has begun (D-169); a click opens the Prayer times tab.
    Prayer,
    /// Whether a prayer was prayed, before its time ends (D-177). It offers Done and, when it will ask again, Later.
    PrayerAsk,
    /// A meeting that starts soon falls over a prayer (D-178); a click opens Home, where the meeting is.
    PrayerMeeting,
    /// Whether Ramadan begins on the day the calendar says (D-205). It offers Yes and one day later.
    Ramadan,
    /// Another track started (D-143); a click opens the Music tab. The page draws the track itself.
    Track,
    /// Developers fixed findings (19H, D-164); a click opens the Findings tab on what is ready to check.
    FindingsReady,
    /// Developers wrote about findings, and may have fixed some too (21F, D-187); a click opens the Findings tab on one of them.
    FindingsAnswered,
    /// The run before ended by itself, and there is a report of it (21A); a click opens Settings, About.
    Stopped,
    /// A finding was saved (D-155); it offers Undo, and a click opens the Findings tab.
    Finding,
}

impl IslandKind {
    /// How long a message stays when the pointer is not on it, in milliseconds.
    pub const fn stay_ms(self) -> u32 {
        match self {
            Self::Copied => 2_200,
            // Long enough for the bird's perk or hop and a read of two short lines (D-129).
            Self::AgentStarted | Self::AgentFinished => 2_800,
            Self::Track => 4_000,
            Self::Reminder | Self::Timer | Self::Prayer | Self::PrayerMeeting => 8_000,
            // A question: long enough to read and answer.
            Self::UpdateAsk | Self::PrayerAsk | Self::Ramadan => 15_000,
            Self::Stopped => 8_000,
            // Who, what, which finding and where: four things to take in (D-194).
            Self::FindingsReady | Self::FindingsAnswered => 12_000,
            Self::Checkin | Self::Update | Self::Agent | Self::Finding => 6_000,
        }
    }

    /// An alert (as opposed to a confirmation of the person's own action), which the setting
    /// "Show alerts in the notch" turns off.
    pub const fn is_alert(self) -> bool {
        !matches!(self, Self::Copied | Self::Finding)
    }
}

/// One message, with its words already in the app's language.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IslandMessage {
    /// Counts up per run; the page names the message it finished by it.
    #[ts(type = "number")]
    pub id: u64,
    pub kind: IslandKind,
    pub title: String,
    pub detail: String,
    /// The reminder a reminder message is about, for Done and Snooze.
    pub reminder_id: Option<String>,
    /// The agent an "agent started" message is about (`claude`, `codex` or a profile's name), for its mark.
    pub agent: Option<String>,
    /// The finding a "saved" message is about, for Undo, or one of those developers answered.
    pub finding_id: Option<String>,
    /// The prayer a prayer message is about: held back by an open panel, it is worded anew or dropped.
    pub prayer: Option<IslandPrayer>,
    /// The prayer a question is about, for its buttons and to word it anew.
    pub ask: Option<PrayerAsk>,
    /// The meeting a message about one is about: held back by an open panel, it is dropped when it is no longer true.
    pub meeting: Option<IslandMeeting>,
    /// The first day of Ramadan a question is about, `YYYY-MM-DD`, for its buttons.
    pub ramadan: Option<String>,
    /// Whether "Later" would ask again.
    pub later: bool,
    pub stay_ms: u32,
}

/// The island's words for an agent's first change of the day (14D): who did it, and where to undo it.
pub fn agent_notice(language: &str, agent: &str) -> (String, String) {
    if language.starts_with("id") {
        (
            format!("{agent} menambahkan ke Pewit"),
            "Batalkan di Pengaturan, Akses AI.".into(),
        )
    } else {
        (
            format!("{agent} added to Pewit"),
            "Undo it in Settings, AI access.".into(),
        )
    }
}

/// The island's words for an agent's first reply to a developer of the day (D-212). No word of Undo: it left already.
pub fn agent_reply_notice(language: &str, agent: &str) -> (String, String) {
    if language.starts_with("id") {
        (
            format!("{agent} membalas pengembang"),
            "Baca di Temuan.".into(),
        )
    } else {
        (
            format!("{agent} replied to a developer"),
            "Read it in Findings.".into(),
        )
    }
}

/// The island's words when an agent asks for a link (14E): the person answers in Settings.
pub fn share_ask_notice(language: &str, agent: &str, title: &str) -> (String, String) {
    if language.starts_with("id") {
        (
            format!("{agent} minta membagikan “{title}”"),
            "Jawab di Pengaturan, Akses AI. Tanpa jawaban berarti tidak.".into(),
        )
    } else {
        (
            format!("{agent} asks to share “{title}”"),
            "Answer in Settings, AI access. No answer means no.".into(),
        )
    }
}

/// That the run before ended by itself. "Crashed" would be a claim: being closed by force looks the same.
pub fn stopped_notice(language: &str) -> (String, String) {
    if language.starts_with("id") {
        (
            "Pewit sempat berhenti sendiri".into(),
            "Ada laporan yang bisa disalin.".into(),
        )
    } else {
        (
            "Pewit stopped unexpectedly".into(),
            "There is a report you can copy.".into(),
        )
    }
}

/// Messages that wait while another one shows. A long sleep can fire many reminders at once; the
/// caller already folds them into a few (see `native/notify.rs`), this is the last guard.
pub const MAX_WAITING: usize = 4;

/// The message on show and the ones after it, oldest first.
#[derive(Debug, Default)]
pub struct IslandQueue {
    showing: Option<IslandMessage>,
    waiting: VecDeque<IslandMessage>,
}

impl IslandQueue {
    pub fn showing(&self) -> Option<&IslandMessage> {
        self.showing.as_ref()
    }

    #[cfg(test)]
    pub fn waiting(&self) -> usize {
        self.waiting.len()
    }

    /// Adds a message. Returns it when the island was free and it should show now.
    ///
    /// A newer "copied" or track replaces a waiting one (only the last matters), and a track that comes while one is
    /// on show is not queued: the page draws the track that plays now. When the line is full, the oldest message
    /// nobody has to act on goes first, then the oldest message.
    pub fn push(&mut self, message: IslandMessage) -> Option<IslandMessage> {
        if self.showing.is_none() {
            self.showing = Some(message.clone());
            return Some(message);
        }
        if message.kind == IslandKind::Track
            && self
                .showing
                .as_ref()
                .is_some_and(|item| item.kind == IslandKind::Track)
        {
            return None;
        }
        // Only the last copy and the last track matter.
        if matches!(message.kind, IslandKind::Copied | IslandKind::Track) {
            self.waiting.retain(|item| item.kind != message.kind);
        }
        if self.waiting.len() >= MAX_WAITING {
            let drop = self
                .waiting
                .iter()
                .position(|item| !item.kind.is_alert() || item.kind == IslandKind::Track)
                .unwrap_or(0);
            self.waiting.remove(drop);
        }
        self.waiting.push_back(message);
        None
    }

    /// The message `id` is done (it timed out, was clicked or acted on). Returns the next one to
    /// show. A stale id (an old timer) changes nothing and returns `None`.
    pub fn finish(&mut self, id: u64) -> Option<IslandMessage> {
        if self.showing.as_ref().map(|item| item.id) != Some(id) {
            return None;
        }
        self.showing = self.waiting.pop_front();
        self.showing.clone()
    }
}

/// What the Mac is doing, as far as the island cares.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Screen {
    /// The screen is locked (or the login window is up).
    pub locked: bool,
    /// The displays are asleep.
    pub asleep: bool,
    /// Pewit is hidden (Cmd+H), so its panels are off the screen.
    pub app_hidden: bool,
}

impl Screen {
    /// Someone can see the top of the screen.
    pub const fn visible(self) -> bool {
        !self.locked && !self.asleep && !self.app_hidden
    }
}

/// Whether a message goes to the island. An alert also needs the setting; nothing goes there
/// while nobody can see it.
pub const fn shows_in_island(kind: IslandKind, alerts_on: bool, screen: Screen) -> bool {
    screen.visible() && (alerts_on || !kind.is_alert())
}

/// Whether an alert also needs a macOS notification: only when the island did not show it, so
/// the person never gets the same thing twice and never misses it on a locked Mac.
#[cfg(test)]
pub const fn needs_notification(kind: IslandKind, alerts_on: bool, screen: Screen) -> bool {
    kind.is_alert() && !shows_in_island(kind, alerts_on, screen)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(id: u64, kind: IslandKind) -> IslandMessage {
        IslandMessage {
            id,
            kind,
            title: format!("m{id}"),
            detail: String::new(),
            reminder_id: None,
            agent: None,
            finding_id: None,
            prayer: None,
            ask: None,
            meeting: None,
            ramadan: None,
            later: false,
            stay_ms: kind.stay_ms(),
        }
    }

    #[test]
    fn a_text_becomes_one_short_line() {
        assert_eq!(
            one_line("  hello\n\n  world \t again ", 40),
            "hello world again"
        );
        assert_eq!(one_line("", 10), "");
        let cut = one_line("abcdefghijklmnop", 8);
        assert_eq!(cut, "abcdefg…");
        assert_eq!(cut.chars().count(), 8);
        let text = "日本語のテキストです";
        let cut = one_line(text, 5);
        assert_eq!(cut.chars().count(), 5);
        assert!(cut.ends_with('…'));
        assert_eq!(one_line(text, 50), text);
    }

    #[test]
    fn one_shows_at_a_time_and_the_rest_wait_in_order() {
        let mut queue = IslandQueue::default();
        assert_eq!(
            queue.push(message(1, IslandKind::Reminder)).map(|m| m.id),
            Some(1)
        );
        assert_eq!(queue.push(message(2, IslandKind::Checkin)), None);
        assert_eq!(queue.push(message(3, IslandKind::Update)), None);
        assert_eq!(queue.waiting(), 2);
        assert_eq!(queue.finish(1).map(|m| m.id), Some(2));
        assert_eq!(queue.finish(2).map(|m| m.id), Some(3));
        assert_eq!(queue.finish(3), None);
        assert!(queue.showing().is_none());
        // Free again: the next message shows at once.
        assert_eq!(
            queue.push(message(4, IslandKind::Copied)).map(|m| m.id),
            Some(4)
        );
    }

    #[test]
    fn an_old_timer_does_not_end_a_newer_message() {
        let mut queue = IslandQueue::default();
        queue.push(message(1, IslandKind::Copied));
        queue.push(message(2, IslandKind::Reminder));
        assert_eq!(queue.finish(1).map(|m| m.id), Some(2));
        // The timer of 1 fires again, late.
        assert_eq!(queue.finish(1), None);
        assert_eq!(queue.showing().map(|m| m.id), Some(2));
    }

    #[test]
    fn only_the_last_waiting_copy_is_kept() {
        let mut queue = IslandQueue::default();
        queue.push(message(1, IslandKind::Reminder));
        queue.push(message(2, IslandKind::Copied));
        queue.push(message(3, IslandKind::Copied));
        assert_eq!(queue.waiting(), 1);
        assert_eq!(queue.finish(1).map(|m| m.id), Some(3));
    }

    #[test]
    fn skipping_through_tracks_does_not_build_a_line() {
        let mut queue = IslandQueue::default();
        queue.push(message(1, IslandKind::Track));
        assert_eq!(queue.push(message(2, IslandKind::Track)), None);
        assert_eq!(queue.waiting(), 0);
        queue.finish(1);
        queue.push(message(3, IslandKind::Reminder));
        queue.push(message(4, IslandKind::Track));
        queue.push(message(5, IslandKind::Track));
        assert_eq!(queue.waiting(), 1);
        // A full line gives up the track first.
        for id in 6..=9 {
            queue.push(message(id, IslandKind::Reminder));
        }
        assert_eq!(queue.finish(3).map(|m| m.id), Some(6));
    }

    #[test]
    fn a_full_line_drops_a_confirmation_before_an_alert() {
        let mut queue = IslandQueue::default();
        queue.push(message(1, IslandKind::Update));
        queue.push(message(2, IslandKind::Reminder));
        queue.push(message(3, IslandKind::Copied));
        queue.push(message(4, IslandKind::Reminder));
        queue.push(message(5, IslandKind::Reminder));
        assert_eq!(queue.waiting(), MAX_WAITING);
        queue.push(message(6, IslandKind::Checkin));
        assert_eq!(queue.waiting(), MAX_WAITING);
        let mut order = Vec::new();
        let mut current = 1;
        while let Some(next) = queue.finish(current) {
            order.push(next.id);
            current = next.id;
        }
        assert_eq!(order, vec![2, 4, 5, 6]);
        // Full of alerts: the oldest goes.
        let mut queue = IslandQueue::default();
        queue.push(message(1, IslandKind::Update));
        for id in 2..=6 {
            queue.push(message(id, IslandKind::Reminder));
        }
        assert_eq!(queue.finish(1).map(|m| m.id), Some(3));
    }

    #[test]
    fn alerts_go_to_the_island_or_to_a_notification_never_both_nor_neither() {
        let seen = Screen::default();
        let locked = Screen {
            locked: true,
            ..Screen::default()
        };
        let asleep = Screen {
            asleep: true,
            ..Screen::default()
        };
        let hidden = Screen {
            app_hidden: true,
            ..Screen::default()
        };
        for kind in [
            IslandKind::Reminder,
            IslandKind::Checkin,
            IslandKind::Update,
        ] {
            for alerts_on in [true, false] {
                for screen in [seen, locked, asleep, hidden] {
                    assert_ne!(
                        shows_in_island(kind, alerts_on, screen),
                        needs_notification(kind, alerts_on, screen),
                        "{kind:?} {alerts_on} {screen:?}"
                    );
                }
            }
            assert!(shows_in_island(kind, true, seen));
            assert!(needs_notification(kind, false, seen));
            assert!(needs_notification(kind, true, locked));
        }
    }

    #[test]
    fn a_copy_shows_even_with_alerts_off_and_never_notifies() {
        assert!(shows_in_island(
            IslandKind::Copied,
            false,
            Screen::default()
        ));
        assert!(!needs_notification(
            IslandKind::Copied,
            false,
            Screen::default()
        ));
        let locked = Screen {
            locked: true,
            ..Screen::default()
        };
        assert!(!needs_notification(IslandKind::Copied, true, locked));
    }

    #[test]
    fn a_reminder_stays_longer_than_a_copy() {
        assert!(IslandKind::Reminder.stay_ms() > IslandKind::Copied.stay_ms());
        assert!(IslandKind::Copied.is_alert().eq(&false));
    }

    #[test]
    fn an_agent_notice_names_the_agent_and_where_to_undo_in_both_languages() {
        let (title, detail) = agent_notice("en-US", "APX");
        assert_eq!(title, "APX added to Pewit");
        assert!(detail.contains("Settings"));
        let (title, detail) = agent_notice("id", "APX");
        assert_eq!(title, "APX menambahkan ke Pewit");
        assert!(detail.contains("Pengaturan"));
        assert_eq!(
            agent_reply_notice("en", "APX").0,
            "APX replied to a developer"
        );
        assert_eq!(
            agent_reply_notice("id-ID", "APX").0,
            "APX membalas pengembang"
        );
        assert!(IslandKind::Agent.is_alert());
        assert!(IslandKind::FindingsReady.is_alert() && IslandKind::FindingsAnswered.is_alert());
    }

    #[test]
    fn a_share_request_names_the_agent_and_the_item_in_both_languages() {
        assert_eq!(
            share_ask_notice("en", "APX", "Plan").0,
            "APX asks to share “Plan”"
        );
        assert!(
            share_ask_notice("id-ID", "APX", "Plan")
                .1
                .contains("Pengaturan")
        );
    }
}
