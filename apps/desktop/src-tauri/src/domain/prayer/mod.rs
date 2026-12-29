//! Prayer times (Phase 20, D-168, D-169): the official times of the person's city, checked before they are kept. Pure: the
//! source, the database and the clock are outside. What it promises is in `docs/PRAYER_TIMES.md`.

pub mod answer;
pub mod ask;
pub mod day;
pub mod meeting;
pub mod month;
pub mod place;
pub mod plan;
pub mod prefs;
pub mod remind;
pub mod view;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Minutes from midnight on the clock of the place.
pub type Minute = u16;

/// The five prayers, in the order of the day. Imsak, sunrise and Dhuha are times of the day, not prayers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Prayer {
    Subuh,
    Dzuhur,
    Ashar,
    Maghrib,
    Isya,
}

impl Prayer {
    /// How the page names it.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Subuh => "subuh",
            Self::Dzuhur => "dzuhur",
            Self::Ashar => "ashar",
            Self::Maghrib => "maghrib",
            Self::Isya => "isya",
        }
    }
}

/// The times of one day, named as Kemenag names them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerTimes {
    pub imsak: Minute,
    pub subuh: Minute,
    /// Sunrise: the end of Subuh.
    pub terbit: Minute,
    pub dhuha: Minute,
    pub dzuhur: Minute,
    pub ashar: Minute,
    pub maghrib: Minute,
    pub isya: Minute,
}

impl PrayerTimes {
    /// From the eight times in the order of the day.
    pub const fn from_array(times: [Minute; 8]) -> Self {
        let [imsak, subuh, terbit, dhuha, dzuhur, ashar, maghrib, isya] = times;
        Self {
            imsak,
            subuh,
            terbit,
            dhuha,
            dzuhur,
            ashar,
            maghrib,
            isya,
        }
    }

    pub const fn to_array(self) -> [Minute; 8] {
        [
            self.imsak,
            self.subuh,
            self.terbit,
            self.dhuha,
            self.dzuhur,
            self.ashar,
            self.maghrib,
            self.isya,
        ]
    }

    pub const fn prayers(self) -> [(Prayer, Minute); 5] {
        [
            (Prayer::Subuh, self.subuh),
            (Prayer::Dzuhur, self.dzuhur),
            (Prayer::Ashar, self.ashar),
            (Prayer::Maghrib, self.maghrib),
            (Prayer::Isya, self.isya),
        ]
    }

    /// The same times as an estimate for another year: a minute to the careful side. A prayer is never said to begin early,
    /// and the time to stop eating and the end of Subuh are never said late.
    pub const fn careful(self) -> Self {
        Self {
            imsak: self.imsak.saturating_sub(1),
            subuh: self.subuh + 1,
            terbit: self.terbit.saturating_sub(1),
            dhuha: self.dhuha + 1,
            dzuhur: self.dzuhur + 1,
            ashar: self.ashar + 1,
            maghrib: self.maghrib + 1,
            isya: self.isya + 1,
        }
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use crate::domain::civil::Date;

    /// Plausible times for any day: they drift by a minute every few days, and are the same each year but for a minute.
    pub fn times_of(date: Date) -> PrayerTimes {
        let day = i32::from(date.day_of_year());
        // Up for half a year and down again, so December ends where January starts.
        let drift = u16::try_from((183 - day).abs() / 6).unwrap();
        let base = [250, 260, 340, 368, 710, 912, 1070, 1145].map(|time: u16| time + drift);
        PrayerTimes::from_array(base)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_times_keep_their_order_as_an_array() {
        let times = [249, 259, 338, 367, 719, 925, 1093, 1169];
        assert_eq!(PrayerTimes::from_array(times).to_array(), times);
        assert_eq!(
            PrayerTimes::from_array(times).prayers().map(|(_, at)| at),
            [259, 719, 925, 1093, 1169]
        );
    }

    #[test]
    fn an_estimate_is_never_early_for_a_prayer_nor_late_for_imsak_and_sunrise() {
        let times = PrayerTimes::from_array([249, 259, 338, 367, 719, 925, 1093, 1169]);
        assert_eq!(
            times.careful().to_array(),
            [248, 260, 337, 368, 720, 926, 1094, 1170]
        );
    }
}
