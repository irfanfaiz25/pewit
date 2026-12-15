//! The rules of reminders that need no database: what a repeat is, when a reminder is due, what
//! "done" and "snooze" do to it.

use chrono::{Duration, NaiveDateTime, NaiveTime};

use super::dates::parse_quick_add;
use super::error::{AppError, Field, Reason};
use super::model::{ReminderLine, RepeatKind, SnoozePreset};
use super::recurrence::{Repeat, WeekdaySet, next_occurrence};
use super::zone::{Zone, instant_of};

/// A reminder that fires more than this after its time is shown as late (the Mac slept, or
/// Pewit was closed).
pub const LATE_AFTER_MS: i64 = 2 * 60 * 1000;

/// "Tomorrow" in the snooze menu.
const TOMORROW_AT: (u32, u32) = (9, 0);

/// When a reminder has a day but no time ("remind me tomorrow").
const DEFAULT_TIME: (u32, u32) = (9, 0);

/// The words that start a reminder line, longest first, with the title used when only the
/// time is said ("remind me tomorrow 9am").
const PREFIXES: [(&str, &str); 9] = [
    ("ingatkan saya untuk", "Pengingat"),
    ("ingatkan aku untuk", "Pengingat"),
    ("ingatkan saya", "Pengingat"),
    ("ingatkan aku", "Pengingat"),
    ("ingatkan", "Pengingat"),
    ("remind me to", "Reminder"),
    ("remind me", "Reminder"),
    ("remind", "Reminder"),
    ("reminder", "Reminder"),
];

/// The text after a reminder prefix and the title to use when the text has none. The prefix must
/// be a whole word ("reminders" and "remindme" are ordinary todos).
fn strip_prefix(text: &str) -> Option<(&str, &'static str)> {
    let lower = text.to_lowercase();
    PREFIXES.iter().find_map(|(prefix, fallback)| {
        let rest = lower.strip_prefix(prefix)?;
        // Lowercasing can change byte lengths; only slice when it did not.
        let boundary = rest.is_empty() || rest.starts_with(char::is_whitespace);
        (boundary && text.len() == lower.len()).then(|| (&text[prefix.len()..], *fallback))
    })
}

/// Reads a quick-add line as a reminder: "remind me to call vendor tomorrow 9am". A day without a
/// time is 09:00; a time without a day is today, or tomorrow when it has passed.
pub fn parse_line(text: &str, now: NaiveDateTime) -> ReminderLine {
    let Some((rest, fallback)) = strip_prefix(text.trim()) else {
        return ReminderLine::NotAReminder;
    };
    let mut parsed = parse_quick_add(rest, now);
    if parsed.date.is_none() && parsed.time.is_none() {
        // "remind me tomorrow 9am" has no words left for a title, and the date parser then gives
        // the whole line back as the title. Give it the plain title to keep, and read again.
        let again = parse_quick_add(&format!("{fallback} {rest}"), now);
        if again.date.is_some() || again.time.is_some() {
            parsed = again;
        }
    }
    let (date, time) = match (parsed.date, parsed.time) {
        (None, None) => return ReminderLine::NeedsTime,
        (Some(date), Some(time)) => (date, time),
        (Some(date), None) => (
            date,
            NaiveTime::from_hms_opt(DEFAULT_TIME.0, DEFAULT_TIME.1, 0).unwrap_or_default(),
        ),
        (None, Some(time)) => {
            let today = now.date();
            let day = if today.and_time(time) > now {
                today
            } else {
                today.succ_opt().unwrap_or(today)
            };
            (day, time)
        }
    };
    ReminderLine::Reminder {
        title: if parsed.title.is_empty() {
            fallback.to_owned()
        } else {
            parsed.title
        },
        date: date.format("%Y-%m-%d").to_string(),
        time: time.format("%H:%M").to_string(),
    }
}

/// The repeat the user chose, checked: only a weekly repeat has days, and it needs at least one.
pub fn repeat_from_parts(kind: RepeatKind, days: u8) -> Result<Repeat, AppError> {
    let invalid = || AppError::invalid(Field::Repeat, Reason::Invalid);
    match kind {
        RepeatKind::None | RepeatKind::Daily | RepeatKind::Weekdays if days != 0 => Err(invalid()),
        RepeatKind::None => Ok(Repeat::None),
        RepeatKind::Daily => Ok(Repeat::Daily),
        RepeatKind::Weekdays => Ok(Repeat::Weekdays),
        RepeatKind::Weekly => WeekdaySet::from_bits(days)
            .map(Repeat::Weekly)
            .ok_or_else(invalid),
    }
}

/// When a reminder is set for, from the text stored in the database.
pub fn parse_when(date: &str, time: &str) -> Option<NaiveDateTime> {
    let date = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()?;
    let time = NaiveTime::parse_from_str(time, "%H:%M").ok()?;
    Some(date.and_time(time))
}

/// The instant a reminder is due: the end of its snooze, or its wall-clock time in the zone the
/// user is in right now.
pub fn due_at(zone: &dyn Zone, when: NaiveDateTime, snoozed_until: Option<i64>) -> i64 {
    snoozed_until.unwrap_or_else(|| instant_of(zone, when))
}

/// Where a repeating reminder goes when it is done: its next time after now (so times that were
/// missed while it waited are skipped, not replayed one by one). `None` if it does not repeat.
pub fn next_when(
    repeat: Repeat,
    when: NaiveDateTime,
    now_local: NaiveDateTime,
) -> Option<NaiveDateTime> {
    next_occurrence(repeat, when.time(), when.max(now_local))
}

/// The instant a snooze ends.
pub fn snooze_until(preset: SnoozePreset, now_ms: i64, zone: &dyn Zone) -> i64 {
    match preset {
        SnoozePreset::TenMinutes => now_ms + Duration::minutes(10).num_milliseconds(),
        SnoozePreset::OneHour => now_ms + Duration::hours(1).num_milliseconds(),
        SnoozePreset::Tomorrow => {
            let today = zone.local_of(now_ms).date();
            let (hour, minute) = TOMORROW_AT;
            let tomorrow = today
                .succ_opt()
                .and_then(|day| day.and_hms_opt(hour, minute, 0));
            // Past the end of the calendar there is no tomorrow; a day from now is close enough.
            tomorrow.map_or(now_ms + Duration::days(1).num_milliseconds(), |when| {
                instant_of(zone, when)
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use chrono::{NaiveDate, Weekday};

    use super::*;
    use crate::domain::zone::testing::{DstZone, FixedZone};

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(y, m, d)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap()
    }

    fn line(text: &str) -> ReminderLine {
        parse_line(text, at(2026, 12, 16, 10, 0)) // Wednesday
    }

    fn reminder(title: &str, date: &str, time: &str) -> ReminderLine {
        ReminderLine::Reminder {
            title: title.into(),
            date: date.into(),
            time: time.into(),
        }
    }

    #[test]
    fn a_reminder_line_gives_a_title_a_day_and_a_time() {
        assert_eq!(
            line("remind me to call vendor tomorrow 9am"),
            reminder("call vendor", "2026-12-17", "09:00")
        );
        assert_eq!(
            line("Remind me tomorrow 9am"),
            reminder("Reminder", "2026-12-17", "09:00"),
            "no words: a plain title"
        );
        assert_eq!(
            line("ingatkan saya untuk telepon vendor besok jam 9"),
            reminder("telepon vendor", "2026-12-17", "09:00")
        );
        assert_eq!(
            line("ingatkan besok 14:30"),
            reminder("Pengingat", "2026-12-17", "14:30")
        );
    }

    #[test]
    fn a_missing_part_is_filled_in_sensibly() {
        assert_eq!(
            line("remind me to stretch tomorrow"),
            reminder("stretch", "2026-12-17", "09:00"),
            "a day alone is 09:00"
        );
        assert_eq!(
            line("remind me to stretch at 3pm"),
            reminder("stretch", "2026-12-16", "15:00"),
            "a time still ahead is today"
        );
        assert_eq!(
            line("remind me to stretch at 8am"),
            reminder("stretch", "2026-12-17", "08:00"),
            "a time that has passed is tomorrow"
        );
    }

    #[test]
    fn other_lines_are_left_alone_and_a_reminder_needs_a_time() {
        assert_eq!(line("call vendor tomorrow 9am"), ReminderLine::NotAReminder);
        assert_eq!(
            line("reminders app review tomorrow"),
            ReminderLine::NotAReminder
        );
        assert_eq!(line("remindme tomorrow"), ReminderLine::NotAReminder);
        assert_eq!(line(""), ReminderLine::NotAReminder);
        assert_eq!(line("remind me to call vendor"), ReminderLine::NeedsTime);
        assert_eq!(line("remind me"), ReminderLine::NeedsTime);
        assert_eq!(
            line("  REMIND me to X friday 8am").clone(),
            reminder("X", "2026-12-18", "08:00")
        );
    }

    #[test]
    fn only_a_weekly_repeat_has_days() {
        assert_eq!(repeat_from_parts(RepeatKind::None, 0), Ok(Repeat::None));
        assert_eq!(repeat_from_parts(RepeatKind::Daily, 0), Ok(Repeat::Daily));
        assert_eq!(
            repeat_from_parts(RepeatKind::Weekdays, 0),
            Ok(Repeat::Weekdays)
        );
        let days = WeekdaySet::new(&[Weekday::Mon, Weekday::Fri]).unwrap();
        assert_eq!(
            repeat_from_parts(RepeatKind::Weekly, days.bits()),
            Ok(Repeat::Weekly(days))
        );
    }

    #[test]
    fn a_repeat_with_wrong_days_is_refused() {
        let invalid = Err(AppError::invalid(Field::Repeat, Reason::Invalid));
        assert_eq!(repeat_from_parts(RepeatKind::Weekly, 0), invalid);
        assert_eq!(repeat_from_parts(RepeatKind::Weekly, 128), invalid);
        assert_eq!(repeat_from_parts(RepeatKind::Daily, 1), invalid);
        assert_eq!(repeat_from_parts(RepeatKind::None, 3), invalid);
    }

    #[test]
    fn when_is_read_from_the_stored_text() {
        assert_eq!(
            parse_when("2026-12-16", "09:05"),
            Some(at(2026, 12, 16, 9, 5))
        );
        assert_eq!(parse_when("2026-13-16", "09:05"), None);
        assert_eq!(parse_when("2026-12-16", "25:00"), None);
        assert_eq!(parse_when("", ""), None);
    }

    #[test]
    fn a_snooze_replaces_the_wall_clock_time_as_the_due_instant() {
        let zone = FixedZone(0);
        let when = at(2026, 12, 16, 9, 0);
        assert_eq!(due_at(&zone, when, None), when.and_utc().timestamp_millis());
        assert_eq!(due_at(&zone, when, Some(42)), 42);
    }

    #[test]
    fn the_same_wall_clock_time_moves_the_instant_when_the_zone_changes() {
        let when = at(2026, 12, 16, 9, 0);
        let jakarta = due_at(&FixedZone(7 * 60), when, None);
        let new_york = due_at(&FixedZone(-5 * 60), when, None);
        assert_eq!(
            new_york - jakarta,
            12 * 3_600_000,
            "9:00 in New York is 12 h after 9:00 in Jakarta"
        );
    }

    #[test]
    fn done_moves_a_repeating_reminder_past_now_not_one_day_at_a_time() {
        let when = at(2026, 12, 10, 9, 0); // due a week ago
        let now = at(2026, 12, 16, 10, 0);
        assert_eq!(
            next_when(Repeat::Daily, when, now),
            Some(at(2026, 12, 17, 9, 0))
        );
        // Done early: this occurrence is skipped, not the next one.
        let when = at(2026, 12, 17, 9, 0);
        let now = at(2026, 12, 16, 10, 0);
        assert_eq!(
            next_when(Repeat::Daily, when, now),
            Some(at(2026, 12, 18, 9, 0))
        );
        assert_eq!(next_when(Repeat::None, when, now), None);
    }

    #[test]
    fn snoozes_are_fixed_lengths_or_tomorrow_morning() {
        let zone = FixedZone(7 * 60);
        let now = at(2026, 12, 16, 21, 30).and_utc().timestamp_millis() - 7 * 3_600_000;
        assert_eq!(
            snooze_until(SnoozePreset::TenMinutes, now, &zone),
            now + 600_000
        );
        assert_eq!(
            snooze_until(SnoozePreset::OneHour, now, &zone),
            now + 3_600_000
        );
        let tomorrow = snooze_until(SnoozePreset::Tomorrow, now, &zone);
        assert_eq!(zone.local_of(tomorrow), at(2026, 12, 17, 9, 0));
    }

    #[test]
    fn tomorrow_is_tomorrow_even_just_after_midnight_and_across_a_clock_change() {
        let zone = FixedZone(0);
        let now = at(2026, 12, 16, 0, 5).and_utc().timestamp_millis();
        assert_eq!(
            zone.local_of(snooze_until(SnoozePreset::Tomorrow, now, &zone)),
            at(2026, 12, 17, 9, 0)
        );
        // The evening before the clocks go forward: tomorrow 9:00 is an hour earlier in UTC.
        let evening = instant_of(&DstZone, at(2026, 3, 7, 20, 0));
        let tomorrow = snooze_until(SnoozePreset::Tomorrow, evening, &DstZone);
        assert_eq!(DstZone.local_of(tomorrow), at(2026, 3, 8, 9, 0));
        assert_eq!(
            tomorrow - evening,
            12 * 3_600_000,
            "13 h on the wall clock, 12 h really"
        );
    }
}
