//! Prayer times (Phase 20C, D-168, D-169): what the person chose, the times to show now, and their download.
//!
//! The download goes in steps of at most one request (`prayer_step`), run by one thread (`commands/prayer.rs`). What is still
//! to do is worked out from what is stored each time, so it goes on after any stop. The database is never held while waiting
//! for an answer, and what the person chose meanwhile counts: an answer for a city that is no longer wanted is dropped.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{MutexGuard, PoisonError};
use std::time::Duration;

use rusqlite::Connection;

use super::{Moment, Services};
use crate::domain::civil::{Date, DateTime, Shift, format_date};
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::now::NowPrayer;
use crate::domain::prayer::Prayer;
use crate::domain::prayer::TimeName;
use crate::domain::prayer::answer::{self, Answer, Days, Wrong};
use crate::domain::prayer::day::{self, PrayerDay};
use crate::domain::prayer::month::Month;
use crate::domain::prayer::place::{self, PrayerPlace};
use crate::domain::prayer::plan;
use crate::domain::prayer::prefs::PrayerPrefs;
use crate::domain::prayer::ramadan::{self, Kept, Ramadan};
use crate::domain::prayer::remind::{self, Call, Notice, Slot, Stage, Told};
use crate::domain::prayer::view::{NextPrayer, PrayerProblem, PrayerState};
use crate::store::{prayer as store, settings};

mod ask;
mod meeting;
mod season;

pub use ask::PrayerQuestion;
pub(super) use meeting::forget_meetings;
pub use meeting::{Look, PrayerMeeting};
pub use season::{NoRamadan, RamadanSource};

/// What the person chose, as JSON.
pub(super) const PRAYER: &str = "prayer";
/// What was already said about the prayers of the last days, as JSON.
const PRAYER_TOLD: &str = "prayer_told";
/// What was asked and marked since the last Subuh, as JSON (D-177). Not exported.
const PRAYER_ASKED: &str = "prayer_asked";
/// The first day with questions again, `YYYY-MM-DD`. Not exported.
const PRAYER_PAUSE: &str = "prayer_pause";
/// The meetings that were announced, as ids and starts (D-178). Not exported.
const PRAYER_MEETINGS: &str = "prayer_meetings";
/// Which Ramadan was asked about, and what the person said, as JSON (D-213). Not exported: it is about one year.
const PRAYER_RAMADAN: &str = "prayer_ramadan";
/// The place whose times are shown: the wanted one, or the one before it until the new one can take over.
const PRAYER_SHOWN: &str = "prayer_shown";

/// The pause between two requests, to be a polite guest.
const PAUSE: Duration = Duration::from_millis(250);
/// How often it looks whether something is due when nothing happens: a new month, a year that was published.
const LOOK: Duration = Duration::from_secs(6 * 60 * 60);
/// How long a month that was not there, or not right, is not asked for again.
const SKIP_MS: i64 = 24 * 60 * 60 * 1000;
/// The first time it cannot be reached is tried again this soon, before anything is said: a slow line, a Wi-Fi that changes.
const AGAIN_SOON: Duration = Duration::from_secs(5);
/// This many "too many requests" in a row are a failure like any other.
const MOST_LIMITED: u32 = 10;

/// Where the times come from. Another service is another implementation.
pub trait PrayerSource: Send + Sync {
    /// Stored with each year.
    fn name(&self) -> &'static str;
    /// One month as the service sends it. Nothing in it is checked yet.
    fn month(&self, place: &PrayerPlace, month: Month) -> Result<Answer, SourceError>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceError {
    /// It could not be reached.
    Offline,
    /// Too many requests; it may say how long to wait.
    Limited(Option<Duration>),
    /// It has nothing for this month (yet).
    Missing,
    /// It failed, or something else answered.
    Refused,
}

/// The source until the app connects one.
pub struct Unreachable;

impl PrayerSource for Unreachable {
    fn name(&self) -> &'static str {
        "none"
    }

    fn month(&self, _: &PrayerPlace, _: Month) -> Result<Answer, SourceError> {
        Err(SourceError::Offline)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Skip {
    Missing,
    Wrong,
}

/// How the download is doing. Kept in memory: after a restart it starts over with what is not stored.
#[derive(Debug, Default)]
pub struct Run {
    /// The place all of this is about.
    place: Option<String>,
    /// Months not to ask for again now, since `skipped_at`.
    skip: HashMap<Month, Skip>,
    skipped_at: i64,
    failures: u32,
    /// It could not be reached once, which was not counted.
    missed: bool,
    limited: u32,
    /// The last failure, until an answer comes again.
    problem: Option<PrayerProblem>,
    /// Whether "Update times" got times that cannot be right.
    update_refused: bool,
    /// Before this instant the service wants no request.
    hold_until: Option<i64>,
    /// "Update times": the years to ask for again.
    updates: VecDeque<Update>,
}

/// A year asked for again. It replaces the stored one only when it is whole.
#[derive(Debug)]
struct Update {
    year: i16,
    days: Days,
}

impl Update {
    fn next(&self) -> Option<Month> {
        Month::all_of(self.year).find(|month| {
            month
                .dates()
                .next()
                .is_some_and(|first| !self.days.contains_key(&first))
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Task {
    /// A month that is not stored.
    Fill(Month),
    /// A month of a year to replace.
    Update(Month),
}

impl Run {
    /// Forgets everything when the place is another one. The hold stays: it is about this Mac, not about the place.
    fn about(&mut self, place: &str) {
        if self.place.as_deref() != Some(place) {
            *self = Self {
                place: Some(place.to_owned()),
                hold_until: self.hold_until,
                ..Self::default()
            };
        }
    }

    /// The person or a wake asks for another try now.
    fn afresh(&mut self) {
        self.failures = 0;
        self.missed = false;
        self.limited = 0;
    }

    /// How long the service still wants no request. A clock that was set back does not make it longer.
    fn held(&self, now_ms: i64) -> Option<Duration> {
        let rest = self.hold_until? - now_ms;
        let rest = u64::try_from(rest).ok().filter(|rest| *rest > 0)?;
        Some(plan::hold(Some(Duration::from_millis(rest))))
    }

    fn missing(&self, month: Month) -> bool {
        self.skip.get(&month) == Some(&Skip::Missing)
    }

    fn task(&self, today: Date, stored: &HashSet<Month>) -> Option<Task> {
        plan::next_month(today, stored, |month| self.skip.contains_key(&month))
            .map(Task::Fill)
            .or_else(|| self.updates.iter().find_map(Update::next).map(Task::Update))
    }

    fn put_off(&mut self, month: Month, why: Skip, now_ms: i64) {
        if self.skip.is_empty() {
            self.skipped_at = now_ms;
        }
        self.skip.insert(month, why);
        if why == Skip::Missing {
            // A table that ends here has no later month of this year either.
            for later in Month::all_of(month.year).filter(|later| *later > month) {
                self.skip.entry(later).or_insert(Skip::Missing);
            }
        }
    }

    /// Counts a failure and says how long to wait.
    fn failed(&mut self, problem: PrayerProblem) -> Duration {
        self.limited = 0;
        if problem == PrayerProblem::Offline && self.failures == 0 && !self.missed {
            self.missed = true;
            return AGAIN_SOON;
        }
        self.failures = self.failures.saturating_add(1);
        self.problem = Some(problem);
        plan::retry_after(self.failures).unwrap_or(LOOK)
    }

    fn answered(&mut self) {
        self.failures = 0;
        self.missed = false;
        self.limited = 0;
        self.problem = None;
    }

    fn problem(&self) -> Option<PrayerProblem> {
        self.problem.or_else(|| {
            (self.update_refused || self.skip.values().any(|skip| *skip == Skip::Wrong))
                .then_some(PrayerProblem::Wrong)
        })
    }
}

/// What a step did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Step {
    /// Something a window shows is different.
    pub changed: bool,
    /// When to run the next one; none while there is nothing to wait for.
    pub next: Option<Duration>,
}

impl Step {
    fn new(changed: bool, next: Duration) -> Self {
        Self {
            changed,
            next: Some(next),
        }
    }
}

fn prefs_of(conn: &Connection) -> Result<PrayerPrefs, AppError> {
    Ok(PrayerPrefs::parse(settings::get(conn, PRAYER)?.as_deref()))
}

fn kept_of(conn: &Connection) -> Result<Kept, AppError> {
    Ok(Kept::parse(settings::get(conn, PRAYER_RAMADAN)?.as_deref()))
}

fn shown_of(conn: &Connection) -> Result<Option<&'static PrayerPlace>, AppError> {
    Ok(settings::get(conn, PRAYER_SHOWN)?
        .as_deref()
        .and_then(place::find))
}

fn day_of(
    conn: &Connection,
    place: &PrayerPlace,
    date: Date,
) -> Result<Option<PrayerDay>, AppError> {
    let official = store::day(conn, &place.id, date)?;
    let earlier = if official.is_none() {
        store::earlier(conn, &place.id, date)?
    } else {
        None
    };
    Ok(day::day_of(official, earlier))
}

/// The state while it is off or without a city.
fn off(prefs: PrayerPrefs) -> PrayerState {
    PrayerState {
        prefs,
        place: None,
        pending: None,
        date: None,
        today: None,
        next: None,
        jumat: false,
        fast: None,
        ramadan: None,
        ask: None,
        prayed: false,
        paused_until: None,
        stored_until: None,
        updated_at: None,
        downloading: false,
        problem: None,
    }
}

/// The place whose times count now, its clock, and the days around now. None while it is off or without a city.
struct Shown {
    place: &'static PrayerPlace,
    local: DateTime,
    /// For Isya, which is still on after midnight.
    yesterday: Option<PrayerDay>,
    today: Option<PrayerDay>,
    tomorrow: Option<PrayerDay>,
    /// Whether Dzuhur is called Jumat on a Friday.
    jumat: bool,
    /// The days of fasting, once the person said when they are.
    ramadan: Option<Ramadan>,
}

impl Shown {
    fn read(conn: &Connection, prefs: &PrayerPrefs, now_ms: i64) -> Result<Option<Self>, AppError> {
        let Some(wanted) = prefs.wanted() else {
            return Ok(None);
        };
        let place = shown_of(conn)?.unwrap_or(wanted);
        let local = place.zone.local_of(now_ms);
        Ok(Some(Self {
            place,
            local,
            yesterday: day_of(conn, place, local.date().plus_days(-1))?,
            today: day_of(conn, place, local.date())?,
            tomorrow: day_of(conn, place, local.date().plus_days(1))?,
            jumat: prefs.jumat,
            ramadan: if prefs.ramadan {
                kept_of(conn)?.chosen()
            } else {
                None
            },
        }))
    }

    /// The clock of the place, when this Mac shows another one.
    fn zone_text(&self, moment: &Moment) -> Option<&'static str> {
        self.place
            .zone
            .differs(moment.local, moment.now_ms)
            .then(|| self.place.zone.text())
    }

    /// Today and tomorrow, as far as they are known.
    fn days(&self) -> impl Iterator<Item = (Date, PrayerDay)> {
        let date = self.local.date();
        [(date, self.today), (date.plus_days(1), self.tomorrow)]
            .into_iter()
            .filter_map(|(date, day)| Some((date, day?)))
    }

    /// The prayers of those days.
    fn slots(&self) -> Vec<Slot> {
        self.days()
            .flat_map(|(date, day)| day::slots(date, day, self.place.zone, self.jumat))
            .collect()
    }

    /// The times with messages in those days: the prayers that remind, and what was chosen about fasting.
    fn calls(&self, prefs: &PrayerPrefs) -> Vec<Call> {
        let mut calls = remind::prayers(&self.slots(), prefs);
        for (date, day) in self.days() {
            if self.ramadan.is_some_and(|ramadan| ramadan.has(date)) {
                remind::add_fast(&mut calls, date, day, self.place.zone, prefs);
            }
        }
        calls
    }
}

/// What there is to say now, and where it is about.
fn due(conn: &Connection, now_ms: i64) -> Result<Option<(Shown, Vec<Notice>, Told)>, AppError> {
    let prefs = prefs_of(conn)?;
    if !prefs.reminds() {
        return Ok(None);
    }
    let Some(shown) = Shown::read(conn, &prefs, now_ms)? else {
        return Ok(None);
    };
    let told = Told::parse(settings::get(conn, PRAYER_TOLD)?.as_deref());
    let notices = remind::due(&shown.calls(&prefs), now_ms, &told);
    Ok((!notices.is_empty()).then_some((shown, notices, told)))
}

fn remember<'a>(
    conn: &Connection,
    mut told: Told,
    notices: impl Iterator<Item = &'a Notice>,
    said_at: Option<i64>,
) -> Result<(), AppError> {
    notices.for_each(|notice| told.add(notice, said_at));
    let text = serde_json::to_string(&told).map_err(AppError::storage)?;
    Ok(settings::set(conn, PRAYER_TOLD, &text)?)
}

/// After another choice or another city: a prayer that has already begun is not news.
fn pass_over_begun(conn: &Connection, now_ms: i64) -> Result<(), AppError> {
    let Some((_, notices, told)) = due(conn, now_ms)? else {
        return Ok(());
    };
    let begun = notices.iter().filter(|notice| notice.stage == Stage::Begun);
    remember(conn, told, begun, None)
}

/// Something to say about a prayer, and what its words need.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrayerNotice {
    pub notice: Notice,
    pub place: String,
    /// The clock of the place, when this Mac shows another one.
    pub zone: Option<&'static str>,
}

/// Lets the wanted place take over once it can, and forgets what is of no more use.
fn settle(
    conn: &Connection,
    place: &PrayerPlace,
    today: Date,
    missing: &HashSet<Month>,
    now_ms: i64,
) -> Result<(), AppError> {
    let new = shown_of(conn)?.is_none_or(|shown| shown.id != place.id);
    let stored = store::months(conn, &place.id)?;
    if plan::usable(today, &stored, |month| missing.contains(&month)) {
        settings::set(conn, PRAYER_SHOWN, &place.id)?;
        store::keep_only(conn, &place.id)?;
    }
    // Only with this year at hand: a clock that is years ahead must not cost the times that are here.
    if store::years(conn, &place.id)?.contains_key(&today.year()) {
        store::drop_before(conn, &place.id, plan::oldest_year(today))?;
    }
    // What began before this place counted is not news. While the one before still counts, its prayers are.
    if new && shown_of(conn)?.is_none_or(|shown| shown.id == place.id) {
        pass_over_begun(conn, now_ms)?;
    }
    Ok(())
}

impl Services {
    fn run(&self) -> MutexGuard<'_, Run> {
        self.prayer_run
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// The state of the download, unless it is about another place by now: the person chose while a request was on its way.
    fn run_of(&self, place: &PrayerPlace) -> Option<MutexGuard<'_, Run>> {
        Some(self.run()).filter(|run| run.place.as_deref() == Some(&place.id))
    }

    #[cfg(test)]
    pub fn prayer_prefs_get(&self) -> Result<PrayerPrefs, AppError> {
        self.read(|conn, _| prefs_of(conn))
    }

    /// Saves the choice. Says whether the download has something to look at (another place, on or off).
    pub fn prayer_prefs_set(&self, prefs: PrayerPrefs) -> Result<bool, AppError> {
        if prefs
            .place_id
            .as_deref()
            .is_some_and(|id| place::find(id).is_none())
        {
            return Err(AppError::invalid(Field::Place, Reason::Invalid));
        }
        let prefs = prefs.cleaned();
        let json = serde_json::to_string(&prefs).map_err(AppError::storage)?;
        let look = self.write(|tx, moment, _| {
            let before = prefs_of(tx)?;
            settings::set(tx, PRAYER, &json)?;
            if prefs.wanted().is_none() || prefs.ask.is_empty() {
                ask::forget_all(tx)?;
            }
            if prefs.wanted().is_none() || prefs.meetings.is_empty() {
                forget_meetings(tx)?;
            }
            pass_over_begun(tx, moment.now_ms)?;
            Ok(before.wanted() != prefs.wanted())
        })?;
        self.meetings_afresh();
        Ok(look)
    }

    /// What to show now.
    pub fn prayer_state(&self) -> Result<PrayerState, AppError> {
        self.read(|conn, moment| {
            let prefs = prefs_of(conn)?;
            let Some(wanted) = prefs.wanted() else {
                return Ok(off(prefs));
            };
            let Some(shown) = Shown::read(conn, &prefs, moment.now_ms)? else {
                return Ok(off(prefs));
            };
            let asking = ask::AskView::read(conn, &prefs, &shown, moment)?;
            let ramadan = self.ramadan_view(conn, &prefs, shown.local.date())?;
            let fast = shown.ramadan.and_then(|ramadan| {
                let zone = shown.place.zone;
                ramadan::goal(ramadan, shown.local, shown.today, shown.tomorrow, zone)
            });
            let Shown {
                place,
                local,
                today,
                tomorrow,
                jumat,
                ..
            } = shown;
            let date = local.date();
            let next = day::next(local, today, tomorrow);

            let coming = store::months(conn, &wanted.id)?;
            let (downloading, problem) = {
                let mut run = self.run();
                run.about(&wanted.id);
                let there = wanted.zone.local_of(moment.now_ms).date();
                (
                    run.failures == 0 && run.task(there, &coming).is_some(),
                    run.problem(),
                )
            };
            let stored = if place.id == wanted.id {
                coming
            } else {
                store::months(conn, &place.id)?
            };
            Ok(PrayerState {
                prefs,
                place: Some(place.clone()),
                pending: (place.id != wanted.id).then(|| wanted.clone()),
                date: Some(format_date(date)),
                today,
                next: next.map(|next| NextPrayer {
                    name: TimeName::of(next.prayer, next.at.date(), jumat),
                    at: place.zone.instant_of(next.at),
                    estimate: next.estimate,
                }),
                jumat: TimeName::of(Prayer::Dzuhur, date, jumat) == TimeName::Jumat,
                fast,
                ramadan,
                ask: asking.ask,
                prayed: asking.prayed,
                paused_until: asking.paused_until,
                stored_until: plan::stored_until(date, &stored).map(format_date),
                updated_at: store::years(conn, &place.id)?.get(&date.year()).copied(),
                downloading,
                problem,
            })
        })
    }

    /// What to say now about a prayer that is near or has begun, once; the scheduler announces it.
    pub fn prayer_fire_due(&self) -> Result<Vec<PrayerNotice>, AppError> {
        // Look first without a write: this runs on every tick.
        if self.read(|conn, moment| Ok(due(conn, moment.now_ms)?.is_none()))? {
            return Ok(Vec::new());
        }
        self.write(|tx, moment, _| {
            let Some((shown, notices, told)) = due(tx, moment.now_ms)? else {
                return Ok(Vec::new());
            };
            remember(tx, told, notices.iter(), Some(moment.now_ms))?;
            let zone = shown.zone_text(moment);
            let place = shown.place;
            Ok(notices
                .into_iter()
                .map(|notice| PrayerNotice {
                    notice,
                    place: place.name.clone(),
                    zone,
                })
                .collect())
        })
    }

    /// When the scheduler has to look next for a prayer; none while none reminds.
    pub fn prayer_next_due(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, moment| {
            let prefs = prefs_of(conn)?;
            if !prefs.reminds() {
                return Ok(None);
            }
            let Some(shown) = Shown::read(conn, &prefs, moment.now_ms)? else {
                return Ok(None);
            };
            let told = Told::parse(settings::get(conn, PRAYER_TOLD)?.as_deref());
            Ok(remind::next_look(
                &shown.calls(&prefs),
                moment.now_ms,
                &told,
            ))
        })
    }

    /// The prayer that leads Home now.
    pub(super) fn prayer_near(&self) -> Result<Option<NowPrayer>, AppError> {
        self.read(|conn, moment| {
            let prefs = prefs_of(conn)?;
            if !prefs.on_home || prefs.remind.is_empty() {
                return Ok(None);
            }
            let Some(shown) = Shown::read(conn, &prefs, moment.now_ms)? else {
                return Ok(None);
            };
            Ok(
                remind::near(&shown.slots(), moment.now_ms, &prefs).map(|slot| NowPrayer {
                    id: slot.prayer.id().to_owned(),
                    name: slot.name.id().to_owned(),
                    time: remind::clock_text(slot.minute),
                }),
            )
        })
    }

    /// The Mac woke: what failed before is worth another try.
    pub fn prayer_woke(&self) {
        self.run().afresh();
        self.meetings_afresh();
    }

    /// "Try again": also for months that were not there or not right.
    pub fn prayer_retry(&self) {
        let mut run = self.run();
        run.afresh();
        run.skip.clear();
        run.update_refused = false;
    }

    /// "Update times": asks for this year and the next again. Does nothing while prayer times are off.
    pub fn prayer_update(&self) -> Result<(), AppError> {
        let found = self.read(|conn, moment| {
            let Some(place) = prefs_of(conn)?.wanted() else {
                return Ok(None);
            };
            let year = place.zone.local_of(moment.now_ms).date().year();
            let whole = store::years(conn, &place.id)?;
            Ok(Some((place, [year, year.saturating_add(1)], whole)))
        })?;
        let Some((place, years, whole)) = found else {
            return Ok(());
        };
        self.prayer_retry();
        let mut run = self.run();
        run.about(&place.id);
        run.updates = years
            .into_iter()
            // One that is not whole is being filled, or is not there to ask for.
            .filter(|year| whole.contains_key(year))
            .map(|year| Update {
                year,
                days: Days::new(),
            })
            .collect();
        Ok(())
    }

    /// Does the next thing there is to do, with at most one request. Called by one thread only.
    pub fn prayer_step(&self) -> Result<Step, AppError> {
        let (wanted, now_ms, stored) = self.read(|conn, moment| {
            let wanted = prefs_of(conn)?.wanted();
            let stored = match wanted {
                Some(place) => store::months(conn, &place.id)?,
                None => HashSet::new(),
            };
            Ok((wanted, moment.now_ms, stored))
        })?;
        let Some(place) = wanted else {
            // Off, or no city: nothing to ask, and nothing to wait for.
            let mut run = self.run();
            *run = Run {
                hold_until: run.hold_until,
                ..Run::default()
            };
            return Ok(Step {
                changed: false,
                next: None,
            });
        };
        let today = place.zone.local_of(now_ms).date();

        let task = {
            let mut run = self.run();
            run.about(&place.id);
            if let Some(rest) = run.held(now_ms) {
                return Ok(Step::new(false, rest));
            }
            // Old enough, or from a clock that has been set back since.
            if !(0..SKIP_MS).contains(&(now_ms - run.skipped_at)) {
                run.skip.clear();
            }
            run.task(today, &stored)
        };
        let Some(task) = task else {
            self.prayer_settle(place, today)?;
            return Ok(Step::new(false, LOOK));
        };

        let (Task::Fill(month) | Task::Update(month)) = task;
        let answer = self.prayer.month(place, month);
        let now_ms = self.clock.now_ms();
        let problem = match answer {
            Ok(answer) => return self.prayer_take(place, today, task, &answer),
            Err(SourceError::Missing) => {
                if let Some(mut run) = self.run_of(place) {
                    run.answered();
                    match task {
                        Task::Fill(_) => run.put_off(month, Skip::Missing, now_ms),
                        Task::Update(_) => run.updates.retain(|update| update.year != month.year),
                    }
                }
                // Without the next month there may be nothing more to wait for.
                self.prayer_settle(place, today)?;
                return Ok(Step::new(true, PAUSE));
            }
            Err(SourceError::Limited(asked)) => {
                let wait = plan::hold(asked);
                let mut run = self.run();
                run.hold_until =
                    Some(now_ms.saturating_add(i64::try_from(wait.as_millis()).unwrap_or(0)));
                run.limited += 1;
                if run.limited < MOST_LIMITED {
                    return Ok(Step::new(false, wait));
                }
                PrayerProblem::Service
            }
            Err(SourceError::Offline) => PrayerProblem::Offline,
            Err(SourceError::Refused) => PrayerProblem::Service,
        };
        Ok(self.prayer_failed(place, problem))
    }

    fn prayer_failed(&self, place: &PrayerPlace, problem: PrayerProblem) -> Step {
        let Some(mut run) = self.run_of(place) else {
            return Step::new(true, PAUSE);
        };
        let wait = run.failed(problem);
        Step::new(run.failures > 0, wait)
    }

    /// Checks an answer and keeps it, or not.
    fn prayer_take(
        &self,
        place: &PrayerPlace,
        today: Date,
        task: Task,
        answer: &Answer,
    ) -> Result<Step, AppError> {
        let (Task::Fill(month) | Task::Update(month)) = task;
        let known = self.prayer_known(place, month, matches!(task, Task::Update(_)))?;
        let days = match answer::check(place, month, answer, &known) {
            Ok(days) => days,
            Err(wrong) => {
                eprintln!(
                    "prayer times: the answer for {} is wrong ({wrong:?})",
                    month.text()
                );
                if wrong == Wrong::Place {
                    // It would be the same for every other month.
                    return Ok(self.prayer_failed(place, PrayerProblem::Wrong));
                }
                let now_ms = self.clock.now_ms();
                if let Some(mut run) = self.run_of(place) {
                    run.answered();
                    match task {
                        Task::Fill(_) => run.put_off(month, Skip::Wrong, now_ms),
                        Task::Update(_) => {
                            run.updates.retain(|update| update.year != month.year);
                            run.update_refused = true;
                        }
                    }
                }
                return Ok(Step::new(true, PAUSE));
            }
        };

        match task {
            Task::Fill(_) => self.prayer_keep(place, today, month.year, &days)?,
            Task::Update(_) => {
                let whole = self.run_of(place).and_then(|mut run| {
                    let at = run
                        .updates
                        .iter()
                        .position(|update| update.year == month.year)?;
                    let update = run.updates.get_mut(at)?;
                    update.days.extend(days);
                    if update.next().is_some() {
                        return None;
                    }
                    run.updates.remove(at)
                });
                if let Some(update) = whole {
                    self.prayer_keep(place, today, update.year, &update.days)?;
                }
            }
        }
        if let Some(mut run) = self.run_of(place) {
            run.answered();
        }
        Ok(Step::new(true, PAUSE))
    }

    /// The times an answer is compared with: the days around the month, and the same month a year before. For an update the
    /// stored days of that year do not count, since they are the ones to replace.
    fn prayer_known(
        &self,
        place: &PrayerPlace,
        month: Month,
        update: bool,
    ) -> Result<Days, AppError> {
        let dates: Vec<Date> = month.dates().collect();
        let (Some(&first), Some(&last)) = (dates.first(), dates.last()) else {
            return Ok(Days::new());
        };
        let (from, to) = (first.plus_days(-1), last.plus_days(1));
        let mut known = self.read(|conn, _| {
            let mut known = store::days(conn, &place.id, from, to)?;
            known.append(&mut store::days(
                conn,
                &place.id,
                day::same_day_before(first),
                day::same_day_before(last),
            )?);
            Ok(known)
        })?;
        // The month itself, when it was partly here.
        known.retain(|date, _| Month::of(*date) != month);
        if update {
            known.retain(|date, _| date.year() != month.year);
            for update in &self.run().updates {
                known.extend(update.days.range(from..=to));
            }
        }
        Ok(known)
    }

    /// Stores days of a year in one transaction, unless the person wants another place by now.
    fn prayer_keep(
        &self,
        place: &PrayerPlace,
        today: Date,
        year: i16,
        days: &Days,
    ) -> Result<(), AppError> {
        let missing = self.prayer_missing(place);
        let source = self.prayer.name();
        self.write(|tx, moment, _| {
            if prefs_of(tx)?.wanted() != Some(place) {
                return Ok(());
            }
            store::put_days(tx, &place.id, days)?;
            let stored = store::months(tx, &place.id)?;
            if Month::all_of(year).all(|month| stored.contains(&month)) {
                store::put_year(tx, &place.id, year, moment.now_ms, source)?;
            }
            settle(tx, place, today, &missing, moment.now_ms)
        })?;
        self.meetings_afresh();
        Ok(())
    }

    fn prayer_settle(&self, place: &PrayerPlace, today: Date) -> Result<(), AppError> {
        let missing = self.prayer_missing(place);
        self.write(|tx, moment, _| {
            if prefs_of(tx)?.wanted() != Some(place) {
                return Ok(());
            }
            settle(tx, place, today, &missing, moment.now_ms)
        })?;
        self.meetings_afresh();
        Ok(())
    }

    fn prayer_missing(&self, place: &PrayerPlace) -> HashSet<Month> {
        let Some(run) = self.run_of(place) else {
            return HashSet::new();
        };
        run.skip
            .keys()
            .copied()
            .filter(|month| run.missing(*month))
            .collect()
    }
}

#[cfg(test)]
mod tests;
