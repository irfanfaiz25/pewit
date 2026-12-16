//! The dates of a repeat series (10H, D-072): which date comes next, and where a date stands in
//! the series ("2 of 3").
//!
//! Everything is on calendar dates (a series' time of day is the same on every date), so daylight
//! saving time cannot move an occurrence. A rule is expected in normal form
//! (`validation::series_rule`); a date that does not parse is skipped rather than trusted.

use super::civil::{Date, Shift, parse_date};
use super::model::{SeriesEnd, SeriesRule};
use super::validation::MAX_SERIES_COUNT;

/// No series looks further than this from its start (a guard against odd data; 100 years).
const MAX_SPAN_DAYS: usize = 36_600;

/// One date of a series and its place in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Occurrence {
    pub date: Date,
    /// 1 for the first date of the series.
    pub index: u32,
    /// How many dates there are in all; `None` for a series without an end.
    pub total: Option<u32>,
}

fn weekday_bit(date: Date) -> u8 {
    1 << date.weekday().to_monday_zero_offset()
}

/// Whether a weekly or monthly rule falls on `date`. A day of the month the month does not have
/// (31 in April, 29 to 31 in February) falls on the month's last day.
fn falls_on(rule: &SeriesRule, date: Date) -> bool {
    match rule {
        SeriesRule::Dates { .. } => false,
        SeriesRule::Weekly { days, .. } => days & weekday_bit(date) != 0,
        SeriesRule::Monthly { days, .. } => {
            let day = u8::try_from(date.day()).unwrap_or(0);
            let last = u8::try_from(date.days_in_month()).unwrap_or(31);
            days.iter()
                .any(|&wanted| wanted == day || (day == last && wanted > last))
        }
    }
}

/// Every date of the series, in order, from its first.
fn dates(rule: &SeriesRule) -> Box<dyn Iterator<Item = Date> + '_> {
    match rule {
        SeriesRule::Dates { dates } => Box::new(dates.iter().filter_map(|text| parse_date(text))),
        SeriesRule::Weekly { start, end, .. } | SeriesRule::Monthly { start, end, .. } => {
            let Some(first) = parse_date(start) else {
                return Box::new(std::iter::empty());
            };
            let days = (0..MAX_SPAN_DAYS)
                .map(move |ahead| first.plus_days(i64::try_from(ahead).unwrap_or(i64::MAX)))
                .filter(move |date| falls_on(rule, *date));
            match end {
                None => Box::new(days),
                Some(SeriesEnd::On(last)) => match parse_date(last) {
                    Some(last) => Box::new(days.take_while(move |date| *date <= last)),
                    None => Box::new(std::iter::empty()),
                },
                Some(SeriesEnd::After(count)) => {
                    Box::new(days.take(usize::try_from(*count).unwrap_or(usize::MAX)))
                }
            }
        }
    }
}

/// How many dates the series has, when it has an end. An end date so far away that the series
/// would have more than `MAX_SERIES_COUNT` dates counts as no end (the list shows a repeat mark).
pub fn total(rule: &SeriesRule) -> Option<u32> {
    match rule {
        SeriesRule::Dates { dates } => u32::try_from(dates.len()).ok(),
        SeriesRule::Weekly { end, .. } | SeriesRule::Monthly { end, .. } => match end {
            None => None,
            Some(SeriesEnd::After(count)) => Some(*count),
            Some(SeriesEnd::On(_)) => {
                let limit = usize::try_from(MAX_SERIES_COUNT).unwrap_or(usize::MAX);
                let count = dates(rule).take(limit + 1).count();
                (count <= limit).then(|| u32::try_from(count).unwrap_or(MAX_SERIES_COUNT))
            }
        },
    }
}

/// The next date of the series: after `after` (the date of the occurrence just done or skipped,
/// if any) and not before `today`. Dates that passed while Pewit was closed are not made up: the
/// next one is the first still to come. `None` when the series has no date left.
pub fn next(rule: &SeriesRule, after: Option<Date>, today: Date) -> Option<Occurrence> {
    let (position, date) = dates(rule)
        .enumerate()
        .find(|(_, date)| after.is_none_or(|after| *date > after) && *date >= today)?;
    Some(Occurrence {
        date,
        index: u32::try_from(position + 1).ok()?,
        total: total(rule),
    })
}

/// Where `date` stands in the series; `None` when the series does not fall on it (a date moved
/// by hand, for one).
pub fn locate(rule: &SeriesRule, date: Date) -> Option<Occurrence> {
    let (position, found) = dates(rule)
        .take_while(|candidate| *candidate <= date)
        .enumerate()
        .last()?;
    (found == date).then(|| Occurrence {
        date,
        index: u32::try_from(position + 1).unwrap_or(u32::MAX),
        total: total(rule),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{date, format_date};

    fn day(y: i32, m: u32, d: u32) -> Date {
        date(y, m, d).unwrap()
    }

    fn chosen(dates: &[&str]) -> SeriesRule {
        SeriesRule::Dates {
            dates: dates.iter().map(|d| (*d).to_owned()).collect(),
        }
    }

    fn weekly(days: u8, start: &str, end: Option<SeriesEnd>) -> SeriesRule {
        SeriesRule::Weekly {
            days,
            start: start.into(),
            end,
        }
    }

    fn monthly(days: &[u8], start: &str, end: Option<SeriesEnd>) -> SeriesRule {
        SeriesRule::Monthly {
            days: days.to_vec(),
            start: start.into(),
            end,
        }
    }

    fn next_text(rule: &SeriesRule, after: Option<Date>, today: Date) -> Option<(String, u32)> {
        next(rule, after, today).map(|o| (format_date(o.date), o.index))
    }

    const MONDAY: u8 = 1;
    const THURSDAY: u8 = 1 << 3;

    #[test]
    fn the_one_four_eight_example_from_the_feedback() {
        let rule = chosen(&["2027-01-01", "2027-01-04", "2027-01-08"]);
        let today = day(2026, 12, 28);
        let first = next(&rule, None, today).unwrap();
        assert_eq!(
            (first.date, first.index, first.total),
            (day(2027, 1, 1), 1, Some(3))
        );
        // Done on time, or early: the next is the 4th.
        assert_eq!(
            next_text(&rule, Some(first.date), day(2027, 1, 1)),
            Some(("2027-01-04".into(), 2))
        );
        assert_eq!(
            next_text(&rule, Some(first.date), today),
            Some(("2027-01-04".into(), 2))
        );
        // The last one done: the series is over.
        assert_eq!(next(&rule, Some(day(2027, 1, 8)), day(2027, 1, 8)), None);
    }

    #[test]
    fn dates_missed_while_closed_are_skipped_not_made_up() {
        let rule = chosen(&["2027-01-01", "2027-01-04", "2027-01-08"]);
        // Done on the 1st, Pewit opened again on the 6th: the 4th is gone, the 8th is next.
        assert_eq!(
            next_text(&rule, Some(day(2027, 1, 1)), day(2027, 1, 6)),
            Some(("2027-01-08".into(), 3))
        );
        // Today itself still counts.
        assert_eq!(
            next_text(&rule, Some(day(2027, 1, 1)), day(2027, 1, 8)),
            Some(("2027-01-08".into(), 3))
        );
        let weekly = weekly(MONDAY, "2027-01-04", None);
        assert_eq!(
            next_text(&weekly, Some(day(2027, 1, 4)), day(2027, 1, 20)),
            Some(("2027-01-25".into(), 4))
        );
    }

    #[test]
    fn weekly_on_chosen_days_across_a_year_end() {
        let rule = weekly(MONDAY | THURSDAY, "2026-12-28", None);
        // 2026-12-28 is a Monday, 2026-12-31 a Thursday, 2027-01-04 a Monday.
        assert_eq!(
            next_text(&rule, None, day(2026, 12, 28)),
            Some(("2026-12-28".into(), 1))
        );
        assert_eq!(
            next_text(&rule, Some(day(2026, 12, 28)), day(2026, 12, 28)),
            Some(("2026-12-31".into(), 2))
        );
        assert_eq!(
            next_text(&rule, Some(day(2026, 12, 31)), day(2026, 12, 31)),
            Some(("2027-01-04".into(), 3))
        );
        assert_eq!(total(&rule), None);
    }

    #[test]
    fn monthly_month_ends_fall_on_the_last_day() {
        let rule = monthly(&[31], "2027-01-01", None);
        let mut after = None;
        let mut seen = Vec::new();
        for _ in 0..4 {
            let occurrence = next(&rule, after, day(2027, 1, 1)).unwrap();
            seen.push(format_date(occurrence.date));
            after = Some(occurrence.date);
        }
        assert_eq!(
            seen,
            ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]
        );
        // In a leap year February has its 29th; the 30th and 31st land there once, not twice.
        let leap = monthly(&[30, 31], "2028-02-01", None);
        assert_eq!(
            next_text(&leap, None, day(2028, 2, 1)),
            Some(("2028-02-29".into(), 1))
        );
        assert_eq!(
            next_text(&leap, Some(day(2028, 2, 29)), day(2028, 2, 29)),
            Some(("2028-03-30".into(), 2))
        );
    }

    #[test]
    fn an_end_after_a_count_or_on_a_date() {
        let three = weekly(MONDAY, "2027-01-04", Some(SeriesEnd::After(3)));
        assert_eq!(total(&three), Some(3));
        assert_eq!(
            next_text(&three, Some(day(2027, 1, 11)), day(2027, 1, 11)),
            Some(("2027-01-18".into(), 3))
        );
        assert_eq!(next(&three, Some(day(2027, 1, 18)), day(2027, 1, 18)), None);
        // Skipped dates still count: the series ends on the same day.
        assert_eq!(next(&three, None, day(2027, 1, 19)), None);

        let until = monthly(
            &[1, 15],
            "2027-01-01",
            Some(SeriesEnd::On("2027-03-01".into())),
        );
        assert_eq!(total(&until), Some(5));
        assert_eq!(next(&until, Some(day(2027, 3, 1)), day(2027, 3, 1)), None);
        // An end so far away that it is a series without an end, for the badge.
        let far = weekly(127, "2027-01-01", Some(SeriesEnd::On("2040-01-01".into())));
        assert_eq!(total(&far), None);
    }

    #[test]
    fn a_date_knows_its_place_in_the_series() {
        let rule = chosen(&["2027-01-01", "2027-01-04", "2027-01-08"]);
        let second = locate(&rule, day(2027, 1, 4)).unwrap();
        assert_eq!((second.index, second.total), (2, Some(3)));
        assert_eq!(locate(&rule, day(2027, 1, 5)), None);
        assert_eq!(locate(&rule, day(2026, 12, 1)), None);
        let monday = weekly(MONDAY, "2027-01-04", None);
        assert_eq!(locate(&monday, day(2027, 1, 18)).map(|o| o.index), Some(3));
    }

    #[test]
    fn bad_dates_in_a_rule_are_skipped_not_trusted() {
        let rule = chosen(&["someday", "2027-01-04"]);
        assert_eq!(
            next_text(&rule, None, day(2027, 1, 1)),
            Some(("2027-01-04".into(), 1))
        );
        assert_eq!(
            next(&weekly(MONDAY, "soon", None), None, day(2027, 1, 1)),
            None
        );
    }
}
