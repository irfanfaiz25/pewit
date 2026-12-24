//! Where a moved todo lands: today, tomorrow, or the Monday of next week. Pure date arithmetic.

use serde::Deserialize;
use ts_rs::TS;

use super::civil::{Date, SignedDuration, days, days_from_monday};

/// How far to push a todo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Postpone {
    /// Today, for a todo that was left for later or has slipped past.
    Today,
    Tomorrow,
    /// The next Monday, after today (on a Monday that is seven days ahead).
    NextWeek,
}

/// The date `preset` leads to, counted from `today`. `None` only when the calendar runs out.
pub fn postponed_to(today: Date, preset: Postpone) -> Option<Date> {
    let ahead: SignedDuration = match preset {
        Postpone::Today => days(0),
        Postpone::Tomorrow => days(1),
        Postpone::NextWeek => days(7 - days_from_monday(today.weekday())),
    };
    today.checked_add(ahead).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{date, format_date};

    fn to(from: (i32, u32, u32), preset: Postpone) -> String {
        format_date(postponed_to(date(from.0, from.1, from.2).unwrap(), preset).unwrap())
    }

    #[test]
    fn today_stays_on_today_even_at_the_ends_of_a_month_or_year() {
        assert_eq!(to((2026, 12, 16), Postpone::Today), "2026-12-16");
        assert_eq!(to((2026, 12, 31), Postpone::Today), "2026-12-31");
        assert_eq!(to((2028, 2, 29), Postpone::Today), "2028-02-29");
    }

    #[test]
    fn tomorrow_crosses_month_year_and_leap_day_ends() {
        assert_eq!(to((2026, 12, 16), Postpone::Tomorrow), "2026-12-17");
        assert_eq!(to((2026, 12, 31), Postpone::Tomorrow), "2027-01-01");
        assert_eq!(to((2028, 2, 28), Postpone::Tomorrow), "2028-02-29");
        assert_eq!(to((2027, 2, 28), Postpone::Tomorrow), "2027-03-01");
    }

    #[test]
    fn next_week_is_the_next_monday_after_today() {
        // Wednesday 16 Dec 2026 -> Monday 21 Dec.
        assert_eq!(to((2026, 12, 16), Postpone::NextWeek), "2026-12-21");
        // Sunday -> the next day; Monday -> seven days ahead.
        assert_eq!(to((2026, 12, 20), Postpone::NextWeek), "2026-12-21");
        assert_eq!(to((2026, 12, 21), Postpone::NextWeek), "2026-12-28");
        // Over the year end: Thursday 31 Dec 2026 -> Monday 4 Jan 2027.
        assert_eq!(to((2026, 12, 31), Postpone::NextWeek), "2027-01-04");
    }
}
