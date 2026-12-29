//! A meeting that falls over a prayer (21K, D-178, D-192): when the calendar is read for it, and what was announced.
//!
//! The scheduler asks on every tick, but the calendar is read only when there is a reason: at start, after a wake, when macOS
//! says it changed, when something was chosen or downloaded, right before a message, and when the hours that were read run out.
//! No event is kept between two reads, only when to read next; stored is the id of one that was announced.

use rusqlite::Connection;

use super::{PRAYER_MEETINGS, Services, Shown, prefs_of, settings};
use crate::domain::calendar::{self, CalendarEvent, HORIZON_MS, RawEvent};
use crate::domain::civil::format_hm;
use crate::domain::error::AppError;
use crate::domain::prayer::Prayer;
use crate::domain::prayer::meeting::{
    IslandMeeting, MeetingPrayer, Notice, Told, next_look, over, take_due, words,
};
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::services::calendar::calendar_on;

/// The hours that were read are read again a little before they run out: a message comes ten minutes before a start.
const AGAIN_MS: i64 = HORIZON_MS - 60 * 60 * 1000;
/// A calendar that keeps changing (a first sync) is read at most this often.
const APART_MS: i64 = 10_000;

/// When the calendar was read, and when to read it next.
#[derive(Debug, Clone, Copy)]
pub struct Look {
    at: i64,
    next: i64,
}

/// A meeting to announce.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrayerMeeting {
    notice: Notice,
    /// When it starts and ends on the clock of this Mac.
    from: String,
    to: String,
    /// The clock of the place, when this Mac shows another one.
    zone: Option<&'static str>,
}

impl PrayerMeeting {
    pub fn words(&self, language: &str) -> (String, String) {
        words(language, &self.notice, &self.from, &self.to, self.zone)
    }

    pub fn about(&self) -> IslandMeeting {
        IslandMeeting {
            id: self.notice.event.id.clone(),
            starts_at: self.notice.event.start_ms,
            last_at: self
                .notice
                .prayers
                .iter()
                .map(|slot| slot.at)
                .max()
                .unwrap_or(self.notice.event.start_ms),
        }
    }
}

/// The choice, while there is anything to look for.
fn wanted(conn: &Connection) -> Result<Option<PrayerPrefs>, AppError> {
    let prefs = prefs_of(conn)?;
    let on = prefs.wanted().is_some() && !prefs.meetings.is_empty() && calendar_on(conn)?;
    Ok(on.then_some(prefs))
}

fn told_of(conn: &Connection) -> Result<Told, AppError> {
    Ok(Told::parse(
        settings::get(conn, PRAYER_MEETINGS)?.as_deref(),
    ))
}

fn keep(conn: &Connection, told: &Told) -> Result<(), AppError> {
    if told.is_empty() {
        return forget_meetings(conn);
    }
    let text = serde_json::to_string(told).map_err(AppError::storage)?;
    Ok(settings::set(conn, PRAYER_MEETINGS, &text)?)
}

/// Nothing is said about meetings any more: nothing is remembered either.
pub(in crate::services) fn forget_meetings(conn: &Connection) -> Result<(), AppError> {
    Ok(settings::remove(conn, PRAYER_MEETINGS)?)
}

impl Services {
    fn look(&self) -> std::sync::MutexGuard<'_, Option<Look>> {
        self.meeting_look
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Something else is chosen or known: the next tick reads the calendar.
    pub(in crate::services) fn meetings_afresh(&self) {
        *self.look() = None;
    }

    /// macOS says that the calendar changed: it is read again, soon.
    pub fn calendar_changed(&self) {
        if let Some(look) = self.look().as_mut() {
            look.next = look.next.min(look.at.saturating_add(APART_MS));
        }
    }

    /// The meetings to announce now, each once; the scheduler does so. Reads the calendar only when it is time to.
    pub fn prayer_meetings_due(&self) -> Result<Vec<PrayerMeeting>, AppError> {
        if self.read(|conn, _| wanted(conn))?.is_none() {
            self.meetings_afresh();
            return Ok(Vec::new());
        }
        let now = self.clock.now_ms();
        {
            let mut look = self.look();
            // A clock that was set back makes it look again.
            if look.is_some_and(|look| (look.at..look.next).contains(&now)) {
                return Ok(Vec::new());
            }
            // Before the read, so a change that comes during it counts.
            *look = Some(Look {
                at: now,
                next: now.saturating_add(AGAIN_MS),
            });
        }
        // Not inside a transaction: macOS may take its time.
        let events = self.calendar.events(now, now.saturating_add(HORIZON_MS));
        let done = self.meetings_take(&events);
        match &done {
            Ok((_, next)) => {
                if let (Some(look), Some(next)) = (self.look().as_mut(), next) {
                    look.next = look.next.min(*next);
                }
            }
            Err(_) => self.meetings_afresh(),
        }
        Ok(done?.0)
    }

    /// What there is to say about these events, remembered, and when there is more.
    fn meetings_take(
        &self,
        events: &[RawEvent],
    ) -> Result<(Vec<PrayerMeeting>, Option<i64>), AppError> {
        self.write(|tx, moment, _| {
            let Some(prefs) = wanted(tx)? else {
                return Ok((Vec::new(), None));
            };
            let Some(shown) = Shown::read(tx, &prefs, moment.now_ms)? else {
                return Ok((Vec::new(), None));
            };
            let slots = shown.slots();
            let mut told = told_of(tx)?;
            let forgot = told.forget(moment.now_ms);
            let due = take_due(events, &slots, &prefs.meetings, moment.now_ms, &mut told);
            if forgot || !due.is_empty() {
                keep(tx, &told)?;
            }
            let next = next_look(events, &slots, &prefs.meetings, moment.now_ms, &told);
            let clock = |ms| format_hm(self.clock.zone().local_of(ms).time());
            let zone = shown.zone_text(moment);
            let said = due
                .into_iter()
                .map(|notice| PrayerMeeting {
                    from: clock(notice.event.start_ms),
                    to: clock(notice.event.end_ms),
                    notice,
                    zone,
                })
                .collect();
            Ok((said, next))
        })
    }

    /// When the scheduler has to look next for a meeting; none while there is nothing to look for.
    pub fn prayer_meetings_next(&self) -> Option<i64> {
        self.look().map(|look| look.next)
    }

    /// The events Home shows, each with the prayers that fall in it: only chosen ones, and only when Home shows prayers.
    pub fn calendar_shown(
        &self,
        events: &[RawEvent],
        now_ms: i64,
    ) -> Result<Vec<CalendarEvent>, AppError> {
        self.read(|conn, moment| {
            let prefs = wanted(conn)?.filter(|prefs| prefs.on_home);
            let shown = match &prefs {
                Some(prefs) => Shown::read(conn, prefs, moment.now_ms)?,
                None => None,
            };
            let (slots, zone) = shown.map_or((Vec::new(), None), |shown| {
                (shown.slots(), shown.zone_text(moment))
            });
            let chosen: &[Prayer] = prefs.as_ref().map_or(&[], |prefs| &prefs.meetings);
            Ok(calendar::next_up(events, now_ms, |event| {
                over(event, &slots, chosen)
                    .iter()
                    .map(|slot| MeetingPrayer::of(slot, zone))
                    .collect()
            }))
        })
    }
}
