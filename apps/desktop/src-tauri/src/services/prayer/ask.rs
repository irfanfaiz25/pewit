//! The question before the time of a prayer ends (21J, D-177, D-191): when it is due, its answers, and the pause. What was asked
//! and marked is one setting about one day; it goes when the next Subuh begins, and is neither exported nor told to agents.

use rusqlite::Connection;

use super::{
    Moment, PRAYER_ASKED, PRAYER_PAUSE, PRAYER_TOLD, Services, Shown, prefs_of, remind, settings,
};
use crate::domain::civil::{Date, Shift, format_date, parse_date};
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::now::NowPrayer;
use crate::domain::prayer::Prayer;
use crate::domain::prayer::ask::{
    Asked, PrayerAsk, Rules, Window, can_pause, pause_of, prayer_day, windows,
};
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::domain::prayer::remind::Told;

/// Something to ask about a prayer, and what its message needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrayerQuestion {
    pub ask: PrayerAsk,
    pub minutes: i64,
    /// Whether "Later" would ask again.
    pub later: bool,
}

/// Everything the rules look at, read at one moment.
struct Asking {
    prefs: PrayerPrefs,
    /// Yesterday, today and tomorrow, as far as they are known.
    windows: Vec<Window>,
    reminders: Vec<i64>,
    last_reminder: Option<i64>,
    paused_until: Option<Date>,
    asked: Asked,
    /// The day that began with the last Subuh.
    day: Date,
    /// The clock of the place, when this Mac shows another one.
    zone: Option<&'static str>,
    now_ms: i64,
}

impl Asking {
    /// None while nothing is asked: nothing chosen, off, or no city.
    fn read(conn: &Connection, moment: &Moment) -> Result<Option<Self>, AppError> {
        let prefs = prefs_of(conn)?;
        if prefs.ask.is_empty() {
            return Ok(None);
        }
        let Some(shown) = Shown::read(conn, &prefs, moment.now_ms)? else {
            return Ok(None);
        };
        Self::of(conn, prefs, &shown, moment).map(Some)
    }

    fn of(
        conn: &Connection,
        prefs: PrayerPrefs,
        shown: &Shown,
        moment: &Moment,
    ) -> Result<Self, AppError> {
        let today = shown.local.date();
        let windows: Vec<Window> = [
            (today.plus_days(-1), shown.yesterday),
            (today, shown.today),
            (today.plus_days(1), shown.tomorrow),
        ]
        .into_iter()
        .filter_map(|(date, day)| {
            Some(windows(
                date,
                day?,
                shown.place.zone,
                prefs.isya_until,
                prefs.jumat,
            ))
        })
        .flatten()
        .collect();
        let day = prayer_day(today, &windows, moment.now_ms);
        let mut asked = Asked::parse(settings::get(conn, PRAYER_ASKED)?.as_deref());
        asked.forget(day);
        let told = Told::parse(settings::get(conn, PRAYER_TOLD)?.as_deref());
        Ok(Self {
            reminders: remind::planned(&shown.calls(&prefs)),
            last_reminder: told.last(),
            paused_until: pause_of(settings::get(conn, PRAYER_PAUSE)?.as_deref(), day),
            zone: shown.zone_text(moment),
            now_ms: moment.now_ms,
            prefs,
            windows,
            asked,
            day,
        })
    }

    fn rules(&self) -> Rules<'_> {
        Rules {
            prefs: &self.prefs,
            paused_until: self.paused_until,
            reminders: &self.reminders,
            last_reminder: self.last_reminder,
            asked: &self.asked,
        }
    }

    /// This prayer, while it is on.
    fn on(&self, prayer: Prayer) -> Option<Window> {
        self.rules()
            .on(&self.windows, self.now_ms)
            .filter(|window| window.prayer == prayer)
    }

    fn describe(&self, window: &Window) -> PrayerAsk {
        PrayerAsk::of(window, self.zone)
    }
}

/// What the windows are told about it.
#[derive(Default)]
pub(super) struct AskView {
    pub ask: Option<PrayerAsk>,
    pub prayed: bool,
    pub paused_until: Option<String>,
}

impl AskView {
    pub fn read(
        conn: &Connection,
        prefs: &PrayerPrefs,
        shown: &Shown,
        moment: &Moment,
    ) -> Result<Self, AppError> {
        if prefs.ask.is_empty() {
            return Ok(Self::default());
        }
        let asking = Asking::of(conn, prefs.clone(), shown, moment)?;
        let on = asking.rules().on(&asking.windows, moment.now_ms);
        Ok(Self {
            prayed: on.is_some_and(|window| asking.asked.is_done(&window)),
            ask: on.map(|window| asking.describe(&window)),
            paused_until: asking.paused_until.map(format_date),
        })
    }
}

/// Whether something is stored about a day that is over.
fn is_stale(conn: &Connection, day: Date) -> Result<bool, AppError> {
    let asked = Asked::parse(settings::get(conn, PRAYER_ASKED)?.as_deref());
    let pause = settings::get(conn, PRAYER_PAUSE)?;
    Ok(asked.is_stale(day) || (pause.is_some() && pause_of(pause.as_deref(), day).is_none()))
}

fn keep(conn: &Connection, asking: &Asking) -> Result<(), AppError> {
    if asking.asked.is_empty() {
        settings::remove(conn, PRAYER_ASKED)?;
    } else {
        let text = serde_json::to_string(&asking.asked).map_err(AppError::storage)?;
        settings::set(conn, PRAYER_ASKED, &text)?;
    }
    if asking.paused_until.is_none() {
        settings::remove(conn, PRAYER_PAUSE)?;
    }
    Ok(())
}

/// Nothing is asked about any more: nothing is remembered either.
pub(super) fn forget_all(conn: &Connection) -> Result<(), AppError> {
    settings::remove(conn, PRAYER_ASKED)?;
    Ok(settings::remove(conn, PRAYER_PAUSE)?)
}

impl Services {
    /// What to ask now, once; the scheduler announces it. It also forgets a day that is over.
    pub fn prayer_ask_due(&self) -> Result<Option<PrayerQuestion>, AppError> {
        // Look first without a write: this runs on every tick.
        let idle = self.read(|conn, moment| {
            let Some(asking) = Asking::read(conn, moment)? else {
                return Ok(true);
            };
            let due = asking.rules().due(&asking.windows, asking.now_ms);
            Ok(due.is_none() && !is_stale(conn, asking.day)?)
        })?;
        if idle {
            return Ok(None);
        }
        self.write(|tx, moment, _| {
            let Some(mut asking) = Asking::read(tx, moment)? else {
                return Ok(None);
            };
            let due = asking.rules().due(&asking.windows, asking.now_ms);
            if let Some(question) = &due {
                asking.asked.told(&question.window);
            }
            keep(tx, &asking)?;
            Ok(due.map(|question| PrayerQuestion {
                ask: asking.describe(&question.window),
                minutes: question.minutes,
                later: question.later,
            }))
        })
    }

    /// When the scheduler has to look next for a question, or for something to forget.
    pub fn prayer_ask_next(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, moment| {
            Ok(Asking::read(conn, moment)?
                .and_then(|asking| asking.rules().next_look(&asking.windows, asking.now_ms)))
        })
    }

    /// The question that waits on Home, and when the time of its prayer ends.
    pub(in crate::services) fn prayer_open(&self) -> Result<Option<NowPrayer>, AppError> {
        self.read(|conn, moment| {
            let Some(asking) = Asking::read(conn, moment)?.filter(|asking| asking.prefs.on_home)
            else {
                return Ok(None);
            };
            let open = asking.rules().open(&asking.windows, asking.now_ms);
            Ok(open.map(|window| {
                let ask = asking.describe(&window);
                NowPrayer {
                    id: ask.prayer.id().to_owned(),
                    name: ask.name.id().to_owned(),
                    time: ask.time,
                }
            }))
        })
    }

    /// Marks a prayer as prayed, or takes that back. Does nothing once its time is over: a late click is not about the next.
    pub fn prayer_mark(&self, prayer: Prayer, done: bool) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            let Some(mut asking) = Asking::read(tx, moment)? else {
                return Ok(());
            };
            if let Some(window) = asking.on(prayer) {
                asking.asked.mark(&window, done);
                keep(tx, &asking)?;
            }
            Ok(())
        })
    }

    /// "Later": asks again, when there is still time for it.
    pub fn prayer_later(&self, prayer: Prayer) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            let Some(mut asking) = Asking::read(tx, moment)? else {
                return Ok(());
            };
            if let Some(window) = asking.on(prayer)
                && asking.asked.later(&window, moment.now_ms)
            {
                keep(tx, &asking)?;
            }
            Ok(())
        })
    }

    /// Rests the questions until a day, or goes on now with none. No reason is asked for or kept.
    pub fn prayer_pause(&self, until: Option<&str>) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            let Some(until) = until else {
                return Ok(settings::remove(tx, PRAYER_PAUSE)?);
            };
            let refused = || AppError::invalid(Field::Pause, Reason::Invalid);
            let place = prefs_of(tx)?.wanted().ok_or_else(refused)?;
            let today = place.zone.local_of(moment.now_ms).date();
            let until = parse_date(until)
                .filter(|until| can_pause(*until, today))
                .ok_or_else(refused)?;
            Ok(settings::set(tx, PRAYER_PAUSE, &format_date(until))?)
        })
    }
}
