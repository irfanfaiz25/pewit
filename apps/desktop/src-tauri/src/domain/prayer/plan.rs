//! What to download next, and how long to wait after an answer that did not help.

use std::collections::HashSet;
use std::time::Duration;

use super::month::Month;
use crate::domain::civil::Date;

/// Months in the order they are useful: this one and the next, the rest of this year, its past months (they are next year's
/// estimates), then the next year.
fn order(today: Date) -> impl Iterator<Item = Month> {
    let this = Month::of(today);
    let next = this.next();
    [this, next]
        .into_iter()
        .chain(Month::all_of(this.year).filter(move |month| *month > next))
        .chain(Month::all_of(this.year).filter(move |month| *month < this))
        .chain(Month::all_of(this.year.saturating_add(1)).filter(move |month| *month != next))
}

/// The next month to ask for. `skip` holds the ones not to ask for again now.
pub fn next_month(
    today: Date,
    stored: &HashSet<Month>,
    skip: impl Fn(Month) -> bool,
) -> Option<Month> {
    order(today).find(|month| !stored.contains(month) && !skip(*month))
}

/// Whether a place has enough to take over from the one before: this month and the next. A next month the source does not have
/// yet (in December) does not hold it up.
pub fn usable(today: Date, stored: &HashSet<Month>, missing: impl Fn(Month) -> bool) -> bool {
    let this = Month::of(today);
    stored.contains(&this) && (stored.contains(&this.next()) || missing(this.next()))
}

/// The last day known without a gap from today on.
pub fn stored_until(today: Date, stored: &HashSet<Month>) -> Option<Date> {
    let mut month = Month::of(today);
    let mut last = None;
    while stored.contains(&month) {
        last = month.dates().last();
        month = month.next();
    }
    last
}

/// The first year still of use: last year, for estimates and to compare with.
pub fn oldest_year(today: Date) -> i16 {
    today.year().saturating_sub(1)
}

/// The wait after this many failures in a row, or `None` to stop until the next start, wake or look.
pub fn retry_after(failures: u32) -> Option<Duration> {
    let minutes = match failures {
        0 | 1 => 1,
        2 => 5,
        3 => 30,
        _ => return None,
    };
    Some(Duration::from_secs(minutes * 60))
}

/// How long to leave the source alone when it says "too many": what it asks for, within reason.
pub fn hold(asked: Option<Duration>) -> Duration {
    const LEAST: Duration = Duration::from_secs(5);
    const MOST: Duration = Duration::from_secs(120);
    asked.unwrap_or(Duration::from_secs(60)).clamp(LEAST, MOST)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::date;

    fn all(today: Date) -> Vec<String> {
        order(today).map(Month::text).collect()
    }

    fn months(texts: &[&str]) -> HashSet<Month> {
        texts
            .iter()
            .map(|text| Month::parse(text).unwrap())
            .collect()
    }

    #[test]
    fn this_month_and_the_next_come_first_and_each_month_once() {
        let october = all(date(2026, 10, 5).unwrap());
        assert_eq!(
            october[..5],
            ["2026-10", "2026-11", "2026-12", "2026-01", "2026-02"]
        );
        assert_eq!(october[12], "2027-01");
        let december = all(date(2026, 12, 31).unwrap());
        assert_eq!(december[..3], ["2026-12", "2027-01", "2026-01"]);
        assert_eq!(december[13], "2027-02");
        let january = all(date(2027, 1, 1).unwrap());
        assert_eq!(january[..3], ["2027-01", "2027-02", "2027-03"]);
        for order in [october, december, january] {
            assert_eq!(order.len(), 24);
            assert_eq!(order.iter().collect::<HashSet<_>>().len(), 24);
        }
    }

    #[test]
    fn it_goes_on_where_it_stopped() {
        let today = date(2026, 12, 27).unwrap();
        let mut stored = HashSet::new();
        let mut asked = Vec::new();
        while let Some(month) = next_month(today, &stored, |_| false) {
            asked.push(month.text());
            stored.insert(month);
        }
        assert_eq!(asked, all(today));
        // The next year brings twelve more.
        let next_year = date(2027, 1, 1).unwrap();
        let mut count = 0;
        while let Some(month) = next_month(next_year, &stored, |_| false) {
            stored.insert(month);
            count += 1;
        }
        assert_eq!(count, 12);
    }

    #[test]
    fn a_month_to_skip_does_not_hold_up_the_others() {
        let today = date(2026, 12, 27).unwrap();
        let bad = Month::parse("2026-12").unwrap();
        assert_eq!(
            next_month(today, &HashSet::new(), |month| month == bad),
            Month::parse("2027-01")
        );
        assert_eq!(next_month(today, &HashSet::new(), |_| true), None);
    }

    #[test]
    fn a_place_is_usable_with_two_months() {
        let today = date(2026, 12, 27).unwrap();
        assert!(!usable(today, &months(&["2026-12"]), |_| false));
        assert!(!usable(today, &months(&["2027-01"]), |_| true));
        assert!(usable(today, &months(&["2026-12", "2027-01"]), |_| false));
        // January is not published yet.
        assert!(usable(today, &months(&["2026-12"]), |_| true));
    }

    #[test]
    fn it_says_how_far_the_times_reach() {
        let today = date(2026, 12, 27).unwrap();
        assert_eq!(stored_until(today, &HashSet::new()), None);
        assert_eq!(
            stored_until(today, &months(&["2026-12", "2027-01", "2027-03"])),
            date(2027, 1, 31)
        );
    }

    #[test]
    fn the_waits_grow_and_then_it_stops() {
        let minutes = |failures| retry_after(failures).map(|wait| wait.as_secs() / 60);
        assert_eq!(
            [1, 2, 3, 4, 99].map(minutes),
            [Some(1), Some(5), Some(30), None, None]
        );
    }

    #[test]
    fn the_source_is_left_alone_as_long_as_it_asks_within_reason() {
        let seconds = |asked: Option<u64>| hold(asked.map(Duration::from_secs)).as_secs();
        assert_eq!(seconds(Some(42)), 42);
        assert_eq!(seconds(Some(0)), 5);
        assert_eq!(seconds(Some(86_400)), 120);
        assert_eq!(seconds(None), 60);
    }
}
