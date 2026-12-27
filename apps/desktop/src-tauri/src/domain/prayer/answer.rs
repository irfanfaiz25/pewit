//! Is what the source answered right? A month is taken whole or not at all, so a wrong answer never replaces a right one.

use std::collections::BTreeMap;

use super::day::same_day_before;
use super::month::Month;
use super::place::PrayerPlace;
use super::{Minute, PrayerTimes};
use crate::domain::civil::{Date, Shift, format_date};

/// A month as the source sent it, nothing checked yet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub place_id: String,
    pub name: String,
    pub province: String,
    pub days: Vec<AnswerDay>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnswerDay {
    /// `YYYY-MM-DD`.
    pub date: String,
    /// `HH:MM`, from Imsak to Isya.
    pub times: [String; 8],
}

/// Days and their times, checked.
pub type Days = BTreeMap<Date, PrayerTimes>;

/// Why an answer was not taken (for the log and the tests; the person only hears that it was wrong).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wrong {
    /// It is about another place.
    Place,
    /// A day is missing, there twice, or not of this month.
    Days,
    /// A time is not `HH:MM`.
    Time,
    /// The times of a day are not in order, or Imsak is not shortly before Subuh.
    Order,
    /// A time is too far from the day before or after.
    Jump,
    /// A time is too far from the same date a year earlier.
    Year,
}

/// How far a time may move from one day to the next, or from one year to the next. Measured: 2 and 1.
const MOST: Minute = 3;
const IMSAK_BEFORE_SUBUH: std::ops::RangeInclusive<Minute> = 5..=15;

/// A name without what the service writes differently in its list and in its answers: capitals, spaces, dots, and the
/// "Administrasi" of Kepulauan Seribu.
fn letters(text: &str) -> String {
    text.to_lowercase()
        .replace("administrasi", "")
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

/// `HH:MM` and nothing else.
fn minute(text: &str) -> Option<Minute> {
    let &[h1, h2, b':', m1, m2] = text.as_bytes() else {
        return None;
    };
    let number = |tens: u8, ones: u8| {
        (tens.is_ascii_digit() && ones.is_ascii_digit())
            .then(|| Minute::from(tens - b'0') * 10 + Minute::from(ones - b'0'))
    };
    let (hour, minute) = (number(h1, h2)?, number(m1, m2)?);
    (hour < 24 && minute < 60).then_some(hour * 60 + minute)
}

fn near(a: PrayerTimes, b: PrayerTimes) -> bool {
    a.to_array()
        .iter()
        .zip(b.to_array())
        .all(|(a, b)| a.abs_diff(b) <= MOST)
}

/// The days of `month`, when every rule holds. `known` has the times stored around it: the days next to the month and the same
/// month of the year before. A day that is not in `known` is not compared.
pub fn check(
    place: &PrayerPlace,
    month: Month,
    answer: &Answer,
    known: &Days,
) -> Result<Days, Wrong> {
    // The name too: should the service ever number its places anew, the id alone would be of another city.
    if answer.place_id != place.id
        || letters(&answer.name) != letters(&place.name)
        || letters(&answer.province) != letters(&place.province)
    {
        return Err(Wrong::Place);
    }

    let mut texts = BTreeMap::new();
    for day in &answer.days {
        if texts.insert(day.date.as_str(), &day.times).is_some() {
            return Err(Wrong::Days);
        }
    }
    let mut days = Days::new();
    for date in month.dates() {
        let text = texts
            .remove(format_date(date).as_str())
            .ok_or(Wrong::Days)?;
        let mut times = [0; 8];
        for (time, text) in times.iter_mut().zip(text) {
            *time = minute(text).ok_or(Wrong::Time)?;
        }
        let in_order = times.windows(2).all(|pair| pair[0] < pair[1]);
        let times = PrayerTimes::from_array(times);
        if !in_order || !IMSAK_BEFORE_SUBUH.contains(&(times.subuh - times.imsak)) {
            return Err(Wrong::Order);
        }
        days.insert(date, times);
    }
    if !texts.is_empty() {
        return Err(Wrong::Days);
    }

    for (&date, &times) in &days {
        let beside = |other: Date| days.get(&other).or_else(|| known.get(&other));
        if [date.plus_days(-1), date.plus_days(1)]
            .into_iter()
            .filter_map(beside)
            .any(|&other| !near(times, other))
        {
            return Err(Wrong::Jump);
        }
        if known
            .get(&same_day_before(date))
            .is_some_and(|&last| !near(times, last))
        {
            return Err(Wrong::Year);
        }
    }
    Ok(days)
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use crate::domain::prayer::testing::times_of;

    fn text(minute: Minute) -> String {
        format!("{:02}:{:02}", minute / 60, minute % 60)
    }

    /// A right answer for any place and month, as myQuran writes it (names in capitals).
    pub fn right(place: &PrayerPlace, month: Month) -> Answer {
        Answer {
            place_id: place.id.clone(),
            name: place.name.to_uppercase(),
            province: place.province.to_uppercase(),
            days: month
                .dates()
                .map(|date| AnswerDay {
                    date: format_date(date),
                    times: times_of(date).to_array().map(text),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testing::right;
    use super::*;
    use crate::domain::civil::date;
    use crate::domain::prayer::place;
    use crate::domain::prayer::testing::times_of;

    fn bandung() -> &'static PrayerPlace {
        place::all()
            .iter()
            .find(|place| place.name == "Kota Bandung")
            .unwrap()
    }

    fn month(text: &str) -> Month {
        Month::parse(text).unwrap()
    }

    fn checked(change: impl FnOnce(&mut Answer)) -> Result<Days, Wrong> {
        let mut answer = right(bandung(), month("2027-01"));
        change(&mut answer);
        check(bandung(), month("2027-01"), &answer, &Days::new())
    }

    #[test]
    fn a_right_answer_is_taken_whole() {
        let days = checked(|_| ()).unwrap();
        assert_eq!(days.len(), 31);
        let first = date(2027, 1, 1).unwrap();
        assert_eq!(days[&first], times_of(first));
    }

    #[test]
    fn every_month_of_every_year_can_be_right() {
        for year in 2026..=2029 {
            for month in Month::all_of(year) {
                check(bandung(), month, &right(bandung(), month), &Days::new()).unwrap();
            }
        }
    }

    #[test]
    fn an_answer_about_another_place_is_refused() {
        assert_eq!(checked(|a| a.place_id = "x".into()), Err(Wrong::Place));
        assert_eq!(
            checked(|a| a.name = "KOTA MEDAN".into()),
            Err(Wrong::Place),
            "the same id with another name"
        );
        assert_eq!(checked(|a| a.province = "BANTEN".into()), Err(Wrong::Place));
        // Another way to write the same name is not another place.
        assert!(checked(|a| a.name = "KOTA  BANDUNG.".into()).is_ok());
        assert!(checked(|a| a.name = "KOTA ADMINISTRASI BANDUNG".into()).is_ok());
    }

    #[test]
    fn every_day_must_be_there_exactly_once() {
        assert_eq!(checked(|a| a.days.truncate(30)), Err(Wrong::Days));
        assert_eq!(checked(|a| a.days.clear()), Err(Wrong::Days));
        assert_eq!(
            checked(|a| a.days.push(a.days[3].clone())),
            Err(Wrong::Days)
        );
        assert_eq!(
            checked(|a| a.days[4].date = "2027-02-05".into()),
            Err(Wrong::Days)
        );
        assert_eq!(
            checked(|a| {
                let mut more = a.days[0].clone();
                more.date = "2027-02-01".into();
                a.days.push(more);
            }),
            Err(Wrong::Days)
        );
    }

    #[test]
    fn a_time_is_two_digits_a_colon_and_two_digits() {
        for bad in [
            "",
            "-",
            "4:19",
            "04.19",
            "24:00",
            "04:60",
            "04:19 ",
            "+4:19",
            "٠٤:١٩",
        ] {
            assert_eq!(
                checked(|a| a.days[9].times[1] = bad.into()),
                Err(Wrong::Time),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn the_times_of_a_day_are_in_order() {
        assert_eq!(checked(|a| a.days[9].times.swap(4, 5)), Err(Wrong::Order));
        // Two at the same minute, and Imsak too close to Subuh or too far from it.
        let subuh = |a: &Answer| minute(&a.days[9].times[1]).unwrap();
        for before in [0, 4, 16] {
            assert_eq!(
                checked(|a| {
                    let at = subuh(a) - before;
                    a.days[9].times[0] = format!("{:02}:{:02}", at / 60, at % 60);
                }),
                Err(Wrong::Order),
                "{before}"
            );
        }
    }

    #[test]
    fn a_time_does_not_jump_within_the_month() {
        assert_eq!(
            checked(|a| {
                let at = minute(&a.days[9].times[6]).unwrap() + 5;
                a.days[9].times[6] = format!("{:02}:{:02}", at / 60, at % 60);
            }),
            Err(Wrong::Jump)
        );
    }

    #[test]
    fn a_time_does_not_jump_over_the_edge_of_the_month_or_the_year() {
        let january = month("2027-01");
        let answer = right(bandung(), january);
        for beside in [date(2026, 12, 31).unwrap(), date(2027, 2, 1).unwrap()] {
            let mut times = times_of(beside);
            assert!(check(bandung(), january, &answer, &Days::from([(beside, times)])).is_ok());
            times.maghrib += 5;
            assert_eq!(
                check(bandung(), january, &answer, &Days::from([(beside, times)])),
                Err(Wrong::Jump)
            );
        }
    }

    #[test]
    fn a_time_stays_near_the_one_of_last_year() {
        let january = month("2027-01");
        let answer = right(bandung(), january);
        let last = date(2026, 1, 20).unwrap();
        let mut times = times_of(last);
        assert!(check(bandung(), january, &answer, &Days::from([(last, times)])).is_ok());
        times.ashar -= 5;
        assert_eq!(
            check(bandung(), january, &answer, &Days::from([(last, times)])),
            Err(Wrong::Year)
        );
    }
}
