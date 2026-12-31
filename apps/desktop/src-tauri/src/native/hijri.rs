//! When Ramadan is by the calendar of macOS (Umm al-Qura): worked out on this Mac, with no request and no permission. Indonesia
//! may begin a day later or earlier, so it is only what Pewit asks about (D-205).

use objc2::rc::{Retained, autoreleasepool};
use objc2_foundation::{
    NSCalendar, NSCalendarIdentifierIslamicUmmAlQura, NSCalendarUnit, NSDate, NSDateComponents,
    NSTimeZone,
};

use crate::domain::civil::{Date, from_utc_millis, utc_millis};
use crate::domain::prayer::ramadan::Ramadan;
use crate::services::RamadanSource;

/// The ninth month of the year.
const RAMADAN: isize = 9;
const DAY_MS: i64 = 86_400_000;

pub struct UmmAlQura;

#[allow(unsafe_code)] // The name of a calendar is an Objective-C constant.
fn calendar() -> Option<Retained<NSCalendar>> {
    // SAFETY: a constant string of Foundation, there on every macOS Pewit runs on.
    let name = unsafe { NSCalendarIdentifierIslamicUmmAlQura };
    let calendar = NSCalendar::calendarWithIdentifier(name)?;
    calendar.setTimeZone(&NSTimeZone::timeZoneForSecondsFromGMT(0));
    Some(calendar)
}

/// The first day of a month of the Hijri year, in ms since 1970.
fn first_of(calendar: &NSCalendar, year: isize, month: isize) -> Option<i64> {
    let parts = NSDateComponents::new();
    parts.setYear(year);
    parts.setMonth(month);
    parts.setDay(1);
    let date = calendar.dateFromComponents(&parts)?;
    Some((date.timeIntervalSince1970() * 1000.0).round() as i64)
}

fn ramadan_of(calendar: &NSCalendar, year: isize) -> Option<Ramadan> {
    let first = first_of(calendar, year, RAMADAN)?;
    let next = first_of(calendar, year, RAMADAN + 1)?;
    Some(Ramadan {
        first: from_utc_millis(first)?.date(),
        days: u8::try_from((next - first) / DAY_MS).ok()?,
    })
}

impl RamadanSource for UmmAlQura {
    fn ramadan(&self, from: Date) -> Option<Ramadan> {
        // The scheduler's thread asks this for weeks and has no pool of its own.
        autoreleasepool(|_| {
            let calendar = calendar()?;
            let noon = from.at(12, 0, 0, 0);
            let date = NSDate::dateWithTimeIntervalSince1970(utc_millis(noon) as f64 / 1000.0);
            let year = calendar.component_fromDate(NSCalendarUnit::Year, &date);
            [year, year + 1]
                .into_iter()
                .filter_map(|year| ramadan_of(&calendar, year))
                .find(|ramadan| ramadan.last() >= from)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{Shift, date};

    #[test]
    fn macos_knows_the_next_ramadan_from_any_day() {
        let next = |year, month, day| UmmAlQura.ramadan(date(year, month, day).unwrap());
        let known = |year, month, day, days| {
            Some(Ramadan {
                first: date(year, month, day).unwrap(),
                days,
            })
        };
        let of_2027 = known(2027, 2, 8, 29);
        assert_eq!(next(2026, 3, 19), known(2026, 2, 18, 30), "its last day");
        assert_eq!(next(2026, 3, 20), of_2027);
        assert_eq!(next(2027, 1, 1), of_2027);
        assert_eq!(next(2027, 3, 8), of_2027);
        assert_eq!(next(2027, 3, 9), known(2028, 1, 28, 29));
        // Two in one year.
        assert_eq!(next(2030, 1, 1), known(2030, 1, 5, 30));
        assert_eq!(next(2030, 12, 1), known(2030, 12, 26, 29));
    }

    #[test]
    fn every_month_has_29_or_30_days_for_years_to_come() {
        let mut from = date(2026, 1, 1).unwrap();
        for _ in 0..30 {
            let ramadan = UmmAlQura.ramadan(from).unwrap();
            assert!([29, 30].contains(&ramadan.days), "{ramadan:?}");
            from = ramadan.last().plus_days(1);
        }
    }
}
