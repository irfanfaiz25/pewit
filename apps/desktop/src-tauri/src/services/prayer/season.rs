//! Ramadan (22I, D-205, D-213): the one question about when it begins, its answer, and what the windows are told. The answer is
//! one setting about one Ramadan. Nothing is asked of a server: the day comes from the calendar of macOS.

use rusqlite::Connection;

use super::{PRAYER_RAMADAN, Services, Shown, kept_of, pass_over_begun, prefs_of, settings};
use crate::domain::civil::{Date, Shift};
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::domain::prayer::ramadan::{
    self, Kept, PrayerRamadan, Ramadan, SLACK_DAYS, asks_at, asks_now,
};

/// Which day a calendar gives: that of macOS in the app, a fixed one in tests.
pub trait RamadanSource: Send + Sync {
    /// The first Ramadan that ends on this day or later.
    fn ramadan(&self, from: Date) -> Option<Ramadan>;
}

/// The source until the app connects one.
pub struct NoRamadan;

impl RamadanSource for NoRamadan {
    fn ramadan(&self, _: Date) -> Option<Ramadan> {
        None
    }
}

fn keep(conn: &Connection, kept: &Kept) -> Result<(), AppError> {
    let text = serde_json::to_string(kept).map_err(AppError::storage)?;
    Ok(settings::set(conn, PRAYER_RAMADAN, &text)?)
}

impl Services {
    /// The Ramadan that is near this day, by the calendar.
    fn ramadan_near(&self, today: Date) -> Option<Ramadan> {
        self.ramadan.ramadan(today.plus_days(-SLACK_DAYS))
    }

    pub(super) fn ramadan_view(
        &self,
        conn: &Connection,
        prefs: &PrayerPrefs,
        today: Date,
    ) -> Result<Option<PrayerRamadan>, AppError> {
        let Some(calendar) = self.ramadan_near(today).filter(|_| prefs.ramadan) else {
            return Ok(None);
        };
        Ok(ramadan::view(calendar, &kept_of(conn)?, today))
    }

    /// What a message about Ramadan would be about, and what was asked and answered.
    fn ramadan_facts(
        &self,
        conn: &Connection,
        now_ms: i64,
    ) -> Result<Option<(Shown, Ramadan, Kept)>, AppError> {
        let prefs = prefs_of(conn)?;
        if !prefs.ramadan {
            return Ok(None);
        }
        let Some(shown) = Shown::read(conn, &prefs, now_ms)? else {
            return Ok(None);
        };
        let Some(calendar) = self.ramadan_near(shown.local.date()) else {
            return Ok(None);
        };
        Ok(Some((shown, calendar, kept_of(conn)?)))
    }

    /// The first day by the calendar when it is time to ask about it, once a year; the scheduler announces it.
    pub fn ramadan_ask_due(&self) -> Result<Option<Date>, AppError> {
        // Look first without a write: this runs on every tick.
        let due = |facts: Option<(Shown, Ramadan, Kept)>| {
            facts.filter(|(shown, calendar, kept)| asks_now(*calendar, kept, shown.local))
        };
        if self.read(|conn, moment| Ok(due(self.ramadan_facts(conn, moment.now_ms)?).is_none()))? {
            return Ok(None);
        }
        self.write(|tx, moment, _| {
            let Some((_, calendar, mut kept)) = due(self.ramadan_facts(tx, moment.now_ms)?) else {
                return Ok(None);
            };
            kept.told(calendar);
            keep(tx, &kept)?;
            Ok(Some(calendar.first))
        })
    }

    /// When the scheduler has to look for the question, when that is later today.
    pub fn ramadan_ask_next(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, moment| {
            Ok(self
                .ramadan_facts(conn, moment.now_ms)?
                .and_then(|(shown, calendar, kept)| {
                    let at = asks_at(calendar, &kept, shown.local)?;
                    Some(shown.place.zone.instant_of(at))
                }))
        })
    }

    /// The person says when Ramadan begins, and how many days it has when that is known: 29 or 30.
    pub fn ramadan_set(&self, first: &str, days: Option<u8>) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            let refused = || AppError::invalid(Field::Ramadan, Reason::Invalid);
            let (_, calendar, mut kept) =
                self.ramadan_facts(tx, moment.now_ms)?.ok_or_else(refused)?;
            if !kept.answer(calendar, first, days) {
                return Err(refused());
            }
            keep(tx, &kept)?;
            // Said yes a minute after Maghrib: that it has begun is not news.
            pass_over_begun(tx, moment.now_ms)
        })
    }
}
