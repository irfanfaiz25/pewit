//! The places a person can pick, and their clocks. The list ships with the app, so choosing one sends nothing;
//! `scripts/make-prayer-places.mjs` makes it.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::Serialize;
use ts_rs::TS;

use crate::domain::civil::{self, DateTime};

const LIST: &str = include_str!("places.json");

/// The three clocks of Indonesia. They have no summer time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "UPPERCASE")]
#[ts(export)]
pub enum PrayerZone {
    Wib,
    Wita,
    Wit,
}

impl PrayerZone {
    pub const fn text(self) -> &'static str {
        match self {
            Self::Wib => "WIB",
            Self::Wita => "WITA",
            Self::Wit => "WIT",
        }
    }

    /// Whether a clock that shows `local` at the instant `ms` is another one than this.
    pub fn differs(self, local: DateTime, ms: i64) -> bool {
        // To the nearest quarter of an hour: the two may be read a moment apart.
        const QUARTER: i64 = 15 * 60_000;
        let offset = civil::utc_millis(local).saturating_sub(ms);
        (offset + QUARTER / 2).div_euclid(QUARTER) * QUARTER != self.offset_ms()
    }

    const fn offset_ms(self) -> i64 {
        let hours = match self {
            Self::Wib => 7,
            Self::Wita => 8,
            Self::Wit => 9,
        };
        hours * 3_600_000
    }

    /// The clock of the place at an instant.
    pub fn local_of(self, ms: i64) -> DateTime {
        civil::from_utc_millis(ms.saturating_add(self.offset_ms())).unwrap_or(DateTime::MIN)
    }

    /// The instant at which the clock of the place shows this.
    pub fn instant_of(self, local: DateTime) -> i64 {
        civil::utc_millis(local) - self.offset_ms()
    }

    /// The clock of a province, by its name in the list.
    fn of_province(province: &str) -> Option<Self> {
        Some(match province {
            "Aceh"
            | "Sumatera Utara"
            | "Sumatera Barat"
            | "Riau"
            | "Kepulauan Riau"
            | "Jambi"
            | "Sumatera Selatan"
            | "Kepulauan Bangka Belitung"
            | "Bengkulu"
            | "Lampung"
            | "DKI Jakarta"
            | "Jawa Barat"
            | "Banten"
            | "Jawa Tengah"
            | "D.I. Yogyakarta"
            | "Jawa Timur"
            | "Kalimantan Barat"
            | "Kalimantan Tengah" => Self::Wib,
            "Bali"
            | "Nusa Tenggara Barat"
            | "Nusa Tenggara Timur"
            | "Kalimantan Selatan"
            | "Kalimantan Timur"
            | "Kalimantan Utara"
            | "Sulawesi Utara"
            | "Gorontalo"
            | "Sulawesi Tengah"
            | "Sulawesi Barat"
            | "Sulawesi Selatan"
            | "Sulawesi Tenggara" => Self::Wita,
            "Maluku" | "Maluku Utara" | "Papua" | "Papua Barat" => Self::Wit,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerPlace {
    /// The id myQuran gives it.
    pub id: String,
    pub name: String,
    pub province: String,
    pub zone: PrayerZone,
}

fn read(list: &str) -> Vec<PrayerPlace> {
    let provinces: BTreeMap<String, Vec<(String, String)>> = match serde_json::from_str(list) {
        Ok(provinces) => provinces,
        Err(error) => {
            eprintln!("the list of places for prayer times cannot be read: {error}");
            return Vec::new();
        }
    };
    provinces
        .into_iter()
        .filter_map(|(province, places)| {
            // A place without a known clock would show wrong countdowns, so it is not offered.
            let zone = PrayerZone::of_province(&province)?;
            Some(places.into_iter().map(move |(id, name)| PrayerPlace {
                id,
                name,
                province: province.clone(),
                zone,
            }))
        })
        .flatten()
        .collect()
}

/// Every place, by province and name. Read on first use.
pub fn all() -> &'static [PrayerPlace] {
    static PLACES: OnceLock<Vec<PrayerPlace>> = OnceLock::new();
    PLACES.get_or_init(|| read(LIST))
}

pub fn find(id: &str) -> Option<&'static PrayerPlace> {
    all().iter().find(|place| place.id == id)
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::domain::civil::at;

    #[test]
    fn every_place_of_the_list_is_there_once_with_a_clock() {
        let listed: BTreeMap<String, Vec<(String, String)>> = serde_json::from_str(LIST).unwrap();
        for province in listed.keys() {
            assert!(
                PrayerZone::of_province(province).is_some(),
                "{province} has no clock"
            );
        }
        let count: usize = listed.values().map(Vec::len).sum();
        assert_eq!(all().len(), count);
        assert_eq!(count, 517);
        let ids: HashSet<_> = all().iter().map(|place| &place.id).collect();
        assert_eq!(ids.len(), count);
        for place in all() {
            // The id goes into an address.
            assert!(
                place.id.len() == 32 && place.id.bytes().all(|b| b.is_ascii_hexdigit()),
                "{place:?}"
            );
            assert_eq!(place.name.trim(), place.name);
            assert!(!place.name.is_empty());
        }
    }

    #[test]
    fn places_have_the_clock_of_their_province() {
        let zone = |name: &str| {
            all()
                .iter()
                .find(|place| place.name == name)
                .unwrap_or_else(|| panic!("{name}"))
                .zone
        };
        assert_eq!(zone("Kota Bandung"), PrayerZone::Wib);
        assert_eq!(zone("Kota Pontianak"), PrayerZone::Wib);
        assert_eq!(zone("Kota Makassar"), PrayerZone::Wita);
        assert_eq!(zone("Kota Denpasar"), PrayerZone::Wita);
        assert_eq!(zone("Kota Jayapura"), PrayerZone::Wit);
        assert_eq!(zone("Kota Ambon"), PrayerZone::Wit);
    }

    #[test]
    fn a_clock_goes_both_ways() {
        // 16 December 2026, 23:30 UTC is the next morning in Indonesia.
        let utc = civil::utc_millis(at(2026, 12, 16, 23, 30));
        for (zone, hour) in [
            (PrayerZone::Wib, 6),
            (PrayerZone::Wita, 7),
            (PrayerZone::Wit, 8),
        ] {
            assert_eq!(zone.local_of(utc), at(2026, 12, 17, hour, 30));
            assert_eq!(zone.instant_of(zone.local_of(utc)), utc);
        }
    }

    #[test]
    fn a_broken_list_offers_nothing() {
        assert!(read("not json").is_empty());
        assert!(read(r#"{"Atlantis": [["a", "Kota Atlantis"]]}"#).is_empty());
    }
}
