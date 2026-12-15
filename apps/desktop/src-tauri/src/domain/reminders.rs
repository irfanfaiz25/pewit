//! The rules of reminders that need no database: what a repeat is, when a reminder is due, what
//! "done" and "snooze" do to it.

use chrono::{Duration, NaiveDateTime, NaiveTime};

use super::error::{AppError, Field, Reason};
use super::model::{RepeatKind, SnoozePreset};
use super::recurrence::{Repeat, WeekdaySet, next_occurrence};
use super::zone::{Zone, instant_of};

/// A reminder that fires more than this after its time is shown as late (the Mac slept, or
/// Pewit was closed).
pub const LATE_AFTER_MS: i64 = 2 * 60 * 1000;

/// "Tomorrow" in the snooze menu.
const TOMORROW_AT: (u32, u32) = (9, 0);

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
