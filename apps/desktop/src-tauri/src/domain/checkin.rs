//! Check-ins: a summary built from your own todos on a schedule, ready to copy (the daily
//! standup is the first template). Pure rules only: when a check-in is due, which period it
//! covers, and how a draft is written out in each format. Where the todos come from is in
//! `services/checkins.rs`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::civil::{Date, days, days_from_monday};
use super::reminders::parse_when;
use super::zone::{Zone, instant_of};

/// A part of a check-in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Section {
    /// Todos completed in the period.
    Done,
    /// Due today, overdue, or marked up next.
    Plan,
    /// Todos marked blocked.
    Blockers,
    /// Free text.
    Notes,
}

/// How the text is written for a chat or a document.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Format {
    Text,
    Markdown,
    Slack,
}

impl Format {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Markdown => "markdown",
            Self::Slack => "slack",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "text" => Some(Self::Text),
            "markdown" => Some(Self::Markdown),
            "slack" => Some(Self::Slack),
            _ => None,
        }
    }
}

impl Section {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Done => "done",
            Self::Plan => "plan",
            Self::Blockers => "blockers",
            Self::Notes => "notes",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "done" => Some(Self::Done),
            "plan" => Some(Self::Plan),
            "blockers" => Some(Self::Blockers),
            "notes" => Some(Self::Notes),
            _ => None,
        }
    }
}

/// What a check-in says, one line per item. The user edits these lines before copying.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Draft {
    #[serde(default)]
    pub done: Vec<String>,
    #[serde(default)]
    pub plan: Vec<String>,
    #[serde(default)]
    pub blockers: Vec<String>,
    #[serde(default)]
    pub notes: String,
}

/// A template as the UI sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Template {
    pub id: String,
    pub name: String,
    /// Days of the week it runs on: bit 0 is Monday, bit 6 is Sunday.
    pub days: u8,
    /// `HH:MM`, local wall clock.
    pub time: String,
    /// The Spaces it covers; empty means all of them.
    pub space_ids: Vec<String>,
    pub sections: Vec<Section>,
    pub format: Format,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewTemplate {
    pub name: String,
    pub days: u8,
    pub time: String,
    #[serde(default)]
    pub space_ids: Vec<String>,
    pub sections: Vec<Section>,
    pub format: Format,
}

/// Fields to change; a field left out stays as it is.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TemplatePatch {
    #[serde(default)]
    #[ts(optional = nullable)]
    pub name: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub days: Option<u8>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub time: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub space_ids: Option<Vec<String>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub sections: Option<Vec<Section>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub format: Option<Format>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub enabled: Option<bool>,
}

/// A check-in: a draft waiting for the user, or a saved one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Checkin {
    pub id: String,
    pub template_id: String,
    pub template_name: String,
    pub format: Format,
    pub sections: Vec<Section>,
    pub saved: bool,
    /// The period it covers, in UTC milliseconds.
    #[ts(type = "number")]
    pub period_start: i64,
    #[ts(type = "number")]
    pub period_end: i64,
    /// It was made well after its time (the Mac was asleep or Pewit was closed).
    pub late: bool,
    pub draft: Draft,
    /// The text as it was saved; empty for a draft.
    pub body: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number | null")]
    pub saved_at: Option<i64>,
}

/// Drafts waiting and the history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CheckinOverview {
    pub pending: Vec<Checkin>,
    pub history: Vec<Checkin>,
}

/// The weekday mask of a template: bit 0 is Monday, bit 6 is Sunday.
pub fn runs_on(mask: u8, date: Date) -> bool {
    mask & (1 << days_from_monday(date.weekday())) != 0
}

fn instant(zone: &dyn Zone, date: Date, time: &str) -> Option<i64> {
    let when = parse_when(&super::civil::format_date(date), time)?;
    Some(instant_of(zone, when))
}

/// The most recent time the template was due at or before `now_ms`, within the last week.
pub fn latest_occurrence(mask: u8, time: &str, now_ms: i64, zone: &dyn Zone) -> Option<i64> {
    let today = zone.local_of(now_ms).date();
    (0..8)
        .filter_map(|back| shifted_date(today, -back))
        .filter(|date| runs_on(mask, *date))
        .filter_map(|date| instant(zone, date, time))
        .find(|at| *at <= now_ms)
}

/// The next time the template is due after `now_ms`.
pub fn next_occurrence(mask: u8, time: &str, now_ms: i64, zone: &dyn Zone) -> Option<i64> {
    let today = zone.local_of(now_ms).date();
    (0..8)
        .filter_map(|ahead| shifted_date(today, ahead))
        .filter(|date| runs_on(mask, *date))
        .filter_map(|date| instant(zone, date, time))
        .find(|at| *at > now_ms)
}

fn shifted_date(date: Date, by: i64) -> Option<Date> {
    date.checked_add(days(by)).ok()
}

/// Where the period of a template's first check-in starts: the beginning of the last day it runs
/// on before today, so a first standup on Monday looks back to Friday. A template that runs only
/// today looks back one day.
pub fn first_period_start(mask: u8, now_ms: i64, zone: &dyn Zone) -> i64 {
    let today = zone.local_of(now_ms).date();
    let day = (1..=7)
        .filter_map(|back| shifted_date(today, -back))
        .find(|date| runs_on(mask, *date))
        .or_else(|| shifted_date(today, -1))
        .unwrap_or(today);
    instant_of(
        zone,
        day.to_datetime(super::civil::time(0, 0, 0).unwrap_or_default()),
    )
}

/// The end of a period that starts at `start` when it is `now` and lasts at most `limit` days:
/// a template left unused for months does not list months of todos.
pub fn clamp_start(start: i64, now_ms: i64, limit_days: i64) -> i64 {
    start.max(now_ms - limit_days * 86_400_000)
}

fn indonesian(language: &str) -> bool {
    language.starts_with("id")
}

fn heading(section: Section, language: &str) -> &'static str {
    match (section, indonesian(language)) {
        (Section::Done, false) => "Done",
        (Section::Plan, false) => "Plan",
        (Section::Blockers, false) => "Blockers",
        (Section::Notes, false) => "Notes",
        (Section::Done, true) => "Selesai",
        (Section::Plan, true) => "Rencana",
        (Section::Blockers, true) => "Hambatan",
        (Section::Notes, true) => "Catatan",
    }
}

fn nothing(language: &str) -> &'static str {
    if indonesian(language) {
        "Tidak ada"
    } else {
        "Nothing"
    }
}

/// The check-in as text, with the template's sections in order. An empty list says "Nothing"; an
/// empty note is left out.
pub fn render(draft: &Draft, sections: &[Section], format: Format, language: &str) -> String {
    let mut parts = Vec::new();
    for section in sections {
        let lines: &[String] = match section {
            Section::Done => &draft.done,
            Section::Plan => &draft.plan,
            Section::Blockers => &draft.blockers,
            Section::Notes => &[],
        };
        let title = heading(*section, language);
        let head = match format {
            Format::Text => format!("{title}:"),
            Format::Markdown => format!("## {title}"),
            Format::Slack => format!("*{title}*"),
        };
        let bullet = if format == Format::Slack { "•" } else { "-" };
        let body = if *section == Section::Notes {
            let note = draft.notes.trim();
            if note.is_empty() {
                continue;
            }
            note.to_owned()
        } else if lines.is_empty() {
            format!("{bullet} {}", nothing(language))
        } else {
            lines
                .iter()
                .map(|line| format!("{bullet} {}", line.trim()))
                .collect::<Vec<_>>()
                .join("\n")
        };
        parts.push(format!("{head}\n{body}"));
    }
    parts.join("\n\n")
}

/// A todo's line, with its Space when the check-in covers more than one.
pub fn line(title: &str, space: &str, show_space: bool) -> String {
    if show_space {
        format!("{title} ({space})")
    } else {
        title.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{at as dt, utc_millis};
    use crate::domain::zone::testing::{DstZone, FixedZone};

    const MON_TO_THU: u8 = 0b0001111;

    fn ms(zone: &dyn Zone, y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        instant_of(zone, dt(y, m, d, h, min))
    }

    #[test]
    fn the_latest_occurrence_skips_days_it_does_not_run_on() {
        let utc = FixedZone(0);
        // Saturday 19 Dec 2026 12:00: the last Mon-Thu 09:00 was Thursday the 17th.
        let now = ms(&utc, 2026, 12, 19, 12, 0);
        assert_eq!(
            latest_occurrence(MON_TO_THU, "09:00", now, &utc),
            Some(ms(&utc, 2026, 12, 17, 9, 0))
        );
        // Thursday 08:00, before the time: the one on Wednesday.
        let early = ms(&utc, 2026, 12, 17, 8, 0);
        assert_eq!(
            latest_occurrence(MON_TO_THU, "09:00", early, &utc),
            Some(ms(&utc, 2026, 12, 16, 9, 0))
        );
    }

    #[test]
    fn the_next_occurrence_after_thursday_is_monday() {
        let utc = FixedZone(0);
        let now = ms(&utc, 2026, 12, 17, 10, 0);
        assert_eq!(
            next_occurrence(MON_TO_THU, "09:00", now, &utc),
            Some(ms(&utc, 2026, 12, 21, 9, 0))
        );
        // Exactly at the time is not "next": it is the one that just happened.
        let at_time = ms(&utc, 2026, 12, 17, 9, 0);
        assert_eq!(
            next_occurrence(MON_TO_THU, "09:00", at_time, &utc),
            Some(ms(&utc, 2026, 12, 21, 9, 0))
        );
        assert_eq!(next_occurrence(0, "09:00", now, &utc), None);
    }

    #[test]
    fn the_first_period_of_a_monday_standup_starts_on_thursday() {
        let utc = FixedZone(0);
        // Monday 21 Dec 09:00; Mon-Thu runs, so the last day before was Thursday the 17th.
        let monday = ms(&utc, 2026, 12, 21, 9, 0);
        assert_eq!(
            first_period_start(MON_TO_THU, monday, &utc),
            ms(&utc, 2026, 12, 17, 0, 0)
        );
        // A template that runs on all days looks back one day.
        assert_eq!(
            first_period_start(0b1111111, monday, &utc),
            ms(&utc, 2026, 12, 20, 0, 0)
        );
    }

    #[test]
    fn occurrences_follow_the_wall_clock_across_daylight_saving_time() {
        let zone = DstZone;
        // 09:00 in New York is 14:00 UTC before 8 March 2026 and 13:00 UTC after it.
        let before = latest_occurrence(0b1111111, "09:00", ms(&zone, 2026, 3, 7, 12, 0), &zone);
        let after = latest_occurrence(0b1111111, "09:00", ms(&zone, 2026, 3, 9, 12, 0), &zone);
        let utc = |y, m, d, h| utc_millis(dt(y, m, d, h, 0));
        assert_eq!(before, Some(utc(2026, 3, 7, 14)));
        assert_eq!(after, Some(utc(2026, 3, 9, 13)));
        // A time inside the spring gap is not skipped.
        assert!(
            latest_occurrence(0b1111111, "02:30", ms(&zone, 2026, 3, 8, 12, 0), &zone).is_some()
        );
    }

    #[test]
    fn a_period_is_never_longer_than_the_limit() {
        let now = 100 * 86_400_000;
        assert_eq!(clamp_start(0, now, 14), now - 14 * 86_400_000);
        assert_eq!(clamp_start(now - 1000, now, 14), now - 1000);
    }

    fn draft() -> Draft {
        Draft {
            done: vec!["Ship beta".into(), "Fix bug (Work)".into()],
            plan: vec!["Write docs".into()],
            blockers: vec![],
            notes: "  Out on Friday ".into(),
        }
    }

    const ALL: [Section; 4] = [
        Section::Done,
        Section::Plan,
        Section::Blockers,
        Section::Notes,
    ];

    #[test]
    fn markdown_text_and_slack_write_the_same_content() {
        let markdown = render(&draft(), &ALL, Format::Markdown, "en");
        assert_eq!(
            markdown,
            "## Done\n- Ship beta\n- Fix bug (Work)\n\n## Plan\n- Write docs\n\n## Blockers\n- Nothing\n\n## Notes\nOut on Friday"
        );
        let text = render(&draft(), &ALL, Format::Text, "en");
        assert!(text.starts_with("Done:\n- Ship beta"));
        let slack = render(&draft(), &ALL, Format::Slack, "en");
        assert!(slack.starts_with("*Done*\n• Ship beta"));
    }

    #[test]
    fn sections_follow_the_template_and_empty_notes_are_left_out() {
        let mut empty = draft();
        empty.notes = "   ".into();
        let text = render(
            &empty,
            &[Section::Plan, Section::Done, Section::Notes],
            Format::Text,
            "en",
        );
        assert_eq!(
            text,
            "Plan:\n- Write docs\n\nDone:\n- Ship beta\n- Fix bug (Work)"
        );
        assert_eq!(render(&Draft::default(), &[], Format::Text, "en"), "");
    }

    #[test]
    fn indonesian_has_its_own_headings() {
        let text = render(&Draft::default(), &ALL, Format::Markdown, "id-ID");
        assert!(text.contains("## Selesai\n- Tidak ada"));
        assert!(text.contains("## Hambatan"));
    }

    #[test]
    fn a_line_names_its_space_only_when_there_are_several() {
        assert_eq!(line("Call", "Work", true), "Call (Work)");
        assert_eq!(line("Call", "Work", false), "Call");
    }
}
