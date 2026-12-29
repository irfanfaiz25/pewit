use std::sync::{Arc, Mutex};

use super::*;
use crate::domain::calendar::RawEvent;
use crate::domain::civil::{at, date, minutes, parse_date};
use crate::domain::clock::testing::FixedClock;
use crate::domain::prayer::answer::testing::right;
use crate::domain::prayer::ask;
use crate::domain::prayer::testing::times_of;
use crate::domain::prayer::{Prayer, PrayerTimes};
use crate::services::CalendarSource;
use crate::services::testing::SeqIds;
use crate::store::docfiles::DocFiles;

type Reply = Box<dyn Fn(&PrayerPlace, Month) -> Result<Answer, SourceError> + Send>;

/// A source that counts what it is asked and answers as it is told.
struct Fake {
    asked: Mutex<Vec<(String, String)>>,
    reply: Mutex<Reply>,
}

impl Fake {
    fn answers(
        &self,
        reply: impl Fn(&PrayerPlace, Month) -> Result<Answer, SourceError> + Send + 'static,
    ) {
        *self.reply.lock().unwrap() = Box::new(reply);
    }

    fn right(&self) {
        self.answers(|place, month| Ok(right(place, month)));
    }

    /// The months asked for since the last look.
    fn months(&self) -> Vec<String> {
        self.asked
            .lock()
            .unwrap()
            .drain(..)
            .map(|(_, month)| month)
            .collect()
    }
}

impl PrayerSource for Fake {
    fn name(&self) -> &'static str {
        "fake"
    }

    fn month(&self, place: &PrayerPlace, month: Month) -> Result<Answer, SourceError> {
        self.asked
            .lock()
            .unwrap()
            .push((place.name.clone(), month.text()));
        (self.reply.lock().unwrap())(place, month)
    }
}

/// The calendars of a Mac, and how often they were read.
#[derive(Default)]
struct Calendars {
    events: Mutex<Vec<RawEvent>>,
    reads: Mutex<u32>,
}

impl CalendarSource for Calendars {
    fn events(&self, from_ms: i64, to_ms: i64) -> Vec<RawEvent> {
        *self.reads.lock().unwrap() += 1;
        let events = self.events.lock().unwrap();
        let there = |event: &&RawEvent| event.end_ms > from_ms && event.start_ms < to_ms;
        events.iter().filter(there).cloned().collect()
    }
}

struct World {
    calendar: Arc<Calendars>,
    services: Arc<Services>,
    clock: Arc<FixedClock>,
    source: Arc<Fake>,
}

/// The clock of the tests reads UTC, so 05:00 is noon in Bandung.
fn world(now: crate::domain::civil::DateTime) -> World {
    let clock = Arc::new(FixedClock::at(now));
    let source = Arc::new(Fake {
        asked: Mutex::default(),
        reply: Mutex::new(Box::new(|place, month| Ok(right(place, month)))),
    });
    let services = Services::new(
        crate::store::db::open_in_memory().unwrap(),
        clock.clone(),
        Arc::new(SeqIds::default()),
        DocFiles::new(std::env::temp_dir().join("pewit-docs-unused")),
    )
    .with_prayer_source(source.clone());
    let calendar = Arc::new(Calendars::default());
    let services = services.with_calendar(calendar.clone());
    World {
        calendar,
        services: Arc::new(services),
        clock,
        source,
    }
}

/// 27 December 2026, noon in Bandung.
fn december() -> World {
    world(at(2026, 12, 27, 5, 0))
}

fn named(name: &str) -> &'static PrayerPlace {
    place::all()
        .iter()
        .find(|place| place.name == name)
        .unwrap()
}

impl World {
    fn pick(&self, name: &str) -> bool {
        self.services
            .prayer_prefs_set(PrayerPrefs {
                enabled: true,
                place_id: Some(named(name).id.clone()),
                ..PrayerPrefs::default()
            })
            .unwrap()
    }

    fn step(&self) -> Step {
        self.services.prayer_step().unwrap()
    }

    /// Steps until there is nothing left to ask for now, and the wait it ended with.
    fn finish(&self) -> Option<Duration> {
        for _ in 0..60 {
            let step = self.step();
            if step.next != Some(PAUSE) {
                return step.next;
            }
        }
        panic!("it does not end");
    }

    fn state(&self) -> PrayerState {
        self.services.prayer_state().unwrap()
    }

    fn stored(&self, name: &str) -> usize {
        self.services
            .read(|conn, _| Ok(store::months(conn, &named(name).id)?.len()))
            .unwrap()
    }

    fn years(&self) -> Vec<i16> {
        let place = self.state().place.unwrap();
        let mut years: Vec<_> = self
            .services
            .read(|conn, _| Ok(store::years(conn, &place.id)?))
            .unwrap()
            .into_keys()
            .collect();
        years.sort_unstable();
        years
    }

    fn put(&self, name: &str, month: &str, change: impl Fn(PrayerTimes) -> PrayerTimes) {
        let days = Month::parse(month)
            .unwrap()
            .dates()
            .map(|date| (date, change(times_of(date))))
            .collect();
        self.services
            .write(|tx, _, _| Ok(store::put_days(tx, &named(name).id, &days)?))
            .unwrap();
    }
}

/// Times that are all a few minutes later.
fn later(times: PrayerTimes, by: u16) -> PrayerTimes {
    PrayerTimes::from_array(times.to_array().map(|time| time + by))
}

fn shifted(place: &PrayerPlace, month: Month, by: u16) -> Answer {
    let mut answer = right(place, month);
    for day in &mut answer.days {
        let times = later(times_of(parse_date(&day.date).unwrap()), by).to_array();
        day.times = times.map(|time| format!("{:02}:{:02}", time / 60, time % 60));
    }
    answer
}

#[test]
fn nothing_is_asked_while_it_is_off_or_without_a_city() {
    let world = december();
    let nothing = Step {
        changed: false,
        next: None,
    };
    assert_eq!(world.step(), nothing);
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            enabled: true,
            ..PrayerPrefs::default()
        })
        .unwrap();
    assert_eq!(world.step(), nothing, "on, but no city");
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            place_id: Some(named("Kota Bandung").id.clone()),
            ..PrayerPrefs::default()
        })
        .unwrap();
    world.services.prayer_update().unwrap();
    world.services.prayer_retry();
    world.services.prayer_woke();
    assert_eq!(world.step(), nothing, "a city, but off");
    assert_eq!(world.source.months(), [] as [&str; 0]);
    let state = world.state();
    assert_eq!(state.place, None);
    assert_eq!(state.next, None);
    assert!(!state.downloading);
}

#[test]
fn a_city_that_is_not_in_the_list_is_refused() {
    let world = december();
    let error = world
        .services
        .prayer_prefs_set(PrayerPrefs {
            enabled: true,
            place_id: Some("../../etc".into()),
            ..PrayerPrefs::default()
        })
        .unwrap_err();
    assert_eq!(error, AppError::invalid(Field::Place, Reason::Invalid));
    assert_eq!(world.state().prefs, PrayerPrefs::default());
}

#[test]
fn a_new_city_is_useful_after_two_requests_and_whole_after_24() {
    let world = december();
    assert!(world.pick("Kota Bandung"), "the download has work");
    assert!(world.state().downloading);
    assert_eq!(world.state().today, None);

    assert!(world.step().changed);
    world.step();
    assert_eq!(world.source.months(), ["2026-12", "2027-01"]);
    let state = world.state();
    assert_eq!(state.place.as_ref().unwrap().name, "Kota Bandung");
    assert_eq!(state.date.as_deref(), Some("2026-12-27"));
    assert_eq!(
        state.today.unwrap().times,
        times_of(date(2026, 12, 27).unwrap())
    );
    assert_eq!(state.stored_until.as_deref(), Some("2027-01-31"));
    assert!(state.downloading);

    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months().len(), 22);
    assert_eq!(world.years(), [2026, 2027]);
    let state = world.state();
    assert_eq!(state.stored_until.as_deref(), Some("2027-12-31"));
    assert!(!state.downloading);
    assert_eq!(state.problem, None);
    assert_eq!(state.updated_at, Some(world.clock.now_ms_for_test()));

    // Nothing more to ask, today and on the days after.
    world.clock.advance(minutes(3 * 24 * 60));
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months(), [] as [&str; 0]);
}

#[test]
fn a_stop_after_any_month_goes_on_where_it_was() {
    let world = december();
    world.pick("Kota Bandung");
    for _ in 0..24 {
        world.step();
        // What a restart forgets.
        *world.services.run() = Run::default();
    }
    let asked = world.source.months();
    assert_eq!(asked.iter().collect::<HashSet<_>>().len(), 24);
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months(), [] as [&str; 0]);
    assert_eq!(world.years(), [2026, 2027]);
}

#[test]
fn a_new_year_brings_twelve_requests_and_drops_the_year_before_last() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    world.source.months();
    world.clock.advance(minutes(10 * 24 * 60));
    world.finish();
    let asked = world.source.months();
    assert_eq!(asked.len(), 12);
    assert!(asked.iter().all(|month| month.starts_with("2028-")));
    assert_eq!(world.years(), [2026, 2027, 2028]);
    world.clock.advance(minutes(365 * 24 * 60));
    world.finish();
    assert_eq!(world.years(), [2027, 2028, 2029]);
}

#[test]
fn without_a_connection_the_waits_grow_and_a_wake_or_the_person_starts_over() {
    let world = december();
    world.pick("Kota Bandung");
    world.source.answers(|_, _| Err(SourceError::Offline));
    // The first time is not said, and tried again at once.
    let first = world.step();
    assert_eq!(first, Step::new(false, AGAIN_SOON));
    let state = world.state();
    assert_eq!((state.problem, state.downloading), (None, true));

    let waits: Vec<_> = (0..5).map(|_| world.step().next.unwrap()).collect();
    let wait = |minutes: u64| Duration::from_secs(minutes * 60);
    assert_eq!(waits, [wait(1), wait(5), wait(30), LOOK, LOOK]);
    let state = world.state();
    assert_eq!(state.problem, Some(PrayerProblem::Offline));
    assert!(!state.downloading);
    assert_eq!(state.today, None);
    assert_eq!(state.next, None, "no time is made up");

    world.services.prayer_woke();
    assert_eq!(world.step().next, Some(AGAIN_SOON));
    assert_eq!(world.step().next, Some(wait(1)));
    world.services.prayer_retry();
    world.source.right();
    world.source.months();
    world.step();
    assert_eq!(world.source.months(), ["2026-12"]);
    assert_eq!(world.state().problem, None);
}

#[test]
fn one_answer_that_does_not_come_is_never_mentioned() {
    let world = december();
    world.pick("Kota Bandung");
    world.step();
    world.source.answers(|_, _| Err(SourceError::Offline));
    world.step();
    world.source.right();
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.years(), [2026, 2027]);
    // Later once again: not said either, since answers came in between.
    world.services.prayer_update().unwrap();
    world.source.answers(|_, _| Err(SourceError::Offline));
    assert!(!world.step().changed);
    assert_eq!(world.state().problem, None);
}

#[test]
fn too_many_requests_waits_as_long_as_asked_even_when_poked() {
    let world = december();
    world.pick("Kota Bandung");
    world.step();
    world.source.months();
    world
        .source
        .answers(|_, _| Err(SourceError::Limited(Some(Duration::from_secs(40)))));
    assert_eq!(world.step().next, Some(Duration::from_secs(40)));
    assert_eq!(world.source.months().len(), 1);

    // Another city or "Try again" does not get around it.
    world.source.right();
    world.pick("Kota Medan");
    world.services.prayer_retry();
    let step = world.step();
    assert_eq!(step.next, Some(Duration::from_secs(40)));
    assert_eq!(world.source.months(), [] as [&str; 0]);
    assert_eq!(world.state().problem, None, "waiting is not a problem");

    world.clock.advance(minutes(1));
    world.step();
    assert_eq!(world.source.months(), ["2026-12"]);
}

#[test]
fn a_service_that_only_says_too_many_is_given_up_like_any_other() {
    let world = december();
    world.pick("Kota Bandung");
    world.source.answers(|_, _| Err(SourceError::Limited(None)));
    let mut requests = 0;
    while world.state().problem.is_none() {
        world.step();
        world.clock.advance(minutes(2));
        requests += 1;
        assert!(requests <= MOST_LIMITED);
    }
    assert_eq!(world.state().problem, Some(PrayerProblem::Service));
}

#[test]
fn a_clock_that_was_set_back_does_not_wait_for_ever() {
    let world = december();
    world.pick("Kota Bandung");
    world.source.answers(|_, _| Err(SourceError::Limited(None)));
    world.step();
    world.source.right();
    world.clock.advance(minutes(-365 * 24 * 60));
    assert!(world.step().next.unwrap() <= Duration::from_secs(120));
}

#[test]
fn a_wrong_answer_never_replaces_a_right_one() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    let before = world.state();
    world.source.months();

    // Last year's times say otherwise, a day is gone, another city answers.
    for reply in [
        |place: &PrayerPlace, month| Ok(shifted(place, month, 7)),
        |place: &PrayerPlace, month| {
            let mut answer = right(place, month);
            answer.days.pop();
            Ok(answer)
        },
        |_: &PrayerPlace, month| Ok(right(named("Kota Medan"), month)),
    ] {
        world.source.answers(reply);
        // The new times are checked against what is known: the day before the year begins.
        world.put("Kota Bandung", "2025-12", |times| times);
        world.services.prayer_update().unwrap();
        for _ in 0..30 {
            world.step();
        }
        let after = world.state();
        assert_eq!(after.today, before.today);
        assert_eq!(after.stored_until, before.stored_until);
        assert_eq!(after.updated_at, before.updated_at);
        assert_eq!(after.problem, Some(PrayerProblem::Wrong));
    }
}

#[test]
fn a_wrong_month_does_not_hold_up_the_others_and_is_asked_again_a_day_later() {
    let world = december();
    world.pick("Kota Bandung");
    world.source.answers(|place, month| {
        let mut answer = right(place, month);
        if month.text() == "2027-06" {
            answer.days[3].times[4] = "25:00".into();
        }
        Ok(answer)
    });
    world.finish();
    assert_eq!(world.source.months().len(), 24);
    assert_eq!(world.stored("Kota Bandung"), 23);
    assert_eq!(world.years(), [2026]);
    assert_eq!(world.state().problem, Some(PrayerProblem::Wrong));
    assert_eq!(world.state().stored_until.as_deref(), Some("2027-05-31"));

    world.source.right();
    world.clock.advance(minutes(60));
    world.finish();
    assert_eq!(world.source.months(), [] as [&str; 0]);
    world.clock.advance(minutes(24 * 60));
    world.finish();
    assert_eq!(world.source.months(), ["2027-06"]);
    assert_eq!(world.state().problem, None);
    assert_eq!(world.years(), [2026, 2027]);
}

#[test]
fn a_year_that_is_not_published_costs_one_request_a_day() {
    let world = december();
    world.pick("Kota Bandung");
    world.source.answers(|place, month| {
        if month.year > 2026 {
            Err(SourceError::Missing)
        } else {
            Ok(right(place, month))
        }
    });
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months().len(), 13);
    let state = world.state();
    assert_eq!(state.problem, None);
    assert!(!state.downloading);
    assert_eq!(state.stored_until.as_deref(), Some("2026-12-31"));
    world.clock.advance(minutes(24 * 60));
    world.finish();
    assert_eq!(world.source.months(), ["2027-01"]);

    // The year begins and there is still nothing: the times of a year ago, said to be an estimate.
    world.clock.advance(minutes(10 * 24 * 60));
    world.finish();
    let state = world.state();
    assert_eq!(state.date.as_deref(), Some("2027-01-07"));
    let today = state.today.unwrap();
    assert!(today.estimate);
    assert_eq!(today.times, times_of(date(2026, 1, 7).unwrap()).careful());
    assert!(state.next.unwrap().estimate);
    assert_eq!(state.stored_until, None);

    // It is published after all.
    world.source.right();
    world.clock.advance(minutes(24 * 60));
    world.finish();
    assert!(!world.state().today.unwrap().estimate);
    assert_eq!(world.years(), [2026, 2027, 2028]);
}

#[test]
fn a_new_city_takes_over_only_when_it_is_usable() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    assert!(world.pick("Kota Makassar"));
    let names = |state: &PrayerState| {
        (
            state.place.as_ref().unwrap().name.clone(),
            state.pending.as_ref().map(|place| place.name.clone()),
        )
    };
    let waiting = ("Kota Bandung".to_owned(), Some("Kota Makassar".to_owned()));
    assert_eq!(names(&world.state()), waiting);
    world.source.answers(|_, _| Err(SourceError::Offline));
    world.step();
    world.step();
    let state = world.state();
    assert_eq!(names(&state), waiting);
    assert!(state.today.is_some(), "the old city goes on");
    assert_eq!(state.problem, Some(PrayerProblem::Offline));

    world.source.right();
    world.step();
    assert_eq!(names(&world.state()), waiting, "one month is not enough");
    assert_eq!(world.stored("Kota Bandung"), 24);
    world.step();
    assert_eq!(names(&world.state()), ("Kota Makassar".to_owned(), None));
    assert_eq!(world.stored("Kota Bandung"), 0);
}

#[test]
fn going_back_to_the_old_city_asks_for_nothing_and_leaves_nothing_behind() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    world.pick("Kota Makassar");
    world.step();
    world.source.months();
    world.pick("Kota Bandung");
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months(), [] as [&str; 0]);
    assert_eq!(world.stored("Kota Makassar"), 0);
    assert_eq!(world.stored("Kota Bandung"), 24);
    // Another choice that is not about the place gives the download nothing to do.
    assert!(!world.pick("Kota Bandung"));
}

#[test]
fn an_answer_for_a_city_that_is_no_longer_wanted_is_dropped() {
    let world = december();
    world.pick("Kota Bandung");
    let services = Arc::clone(&world.services);
    world.source.answers(move |place, month| {
        // The person picks another city, or turns it off, while the request is on its way.
        services
            .prayer_prefs_set(PrayerPrefs {
                enabled: month.month == 12,
                place_id: Some(named("Kota Medan").id.clone()),
                ..PrayerPrefs::default()
            })
            .unwrap();
        Ok(right(place, month))
    });
    world.step();
    assert_eq!(world.stored("Kota Bandung"), 0);
    // Medan's first month is stored; during the second it is turned off.
    world.step();
    world.step();
    assert_eq!(world.stored("Kota Medan"), 1);
    assert_eq!(world.step().next, None);
}

#[test]
fn an_update_replaces_a_year_only_when_it_is_whole() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    let first = world.state();
    world.source.months();
    world.clock.advance(minutes(60));

    // Kemenag moved its times by two minutes.
    world
        .source
        .answers(|place, month| Ok(shifted(place, month, 2)));
    world.services.prayer_update().unwrap();
    assert!(world.state().downloading);
    for _ in 0..11 {
        world.step();
        assert_eq!(world.state().today, first.today);
    }
    // A failure in between does not lose what is here.
    world.source.answers(|_, _| Err(SourceError::Offline));
    world.step();
    world
        .source
        .answers(|place, month| Ok(shifted(place, month, 2)));
    world.step();
    let state = world.state();
    assert_eq!(
        state.today.unwrap().times,
        later(first.today.unwrap().times, 2)
    );
    assert!(state.updated_at > first.updated_at);
    assert_eq!(world.finish(), Some(LOOK));
    assert_eq!(world.source.months().len(), 25);
    assert!(!world.state().downloading);
    assert_eq!(world.state().problem, None);
}

#[test]
fn the_next_prayer_is_an_instant_on_the_clock_of_the_city() {
    // 10:00 UTC on 31 December: 17:00 in Bandung, 19:00 in Jayapura.
    let world = world(at(2026, 12, 31, 10, 0));
    let next = |name: &str| {
        world.pick(name);
        world.finish();
        world.state().next.unwrap()
    };
    let times = times_of(date(2026, 12, 31).unwrap());
    let bandung = next("Kota Bandung");
    assert_eq!(bandung.prayer, Prayer::Maghrib);
    let midnight = crate::domain::civil::utc_millis(at(2026, 12, 31, 0, 0));
    let hour = 3_600_000;
    assert_eq!(
        bandung.at,
        midnight + i64::from(times.maghrib) * 60_000 - 7 * hour
    );
    // After Isya in the city: tomorrow's Subuh, in another year.
    world.clock.advance(minutes(4 * 60));
    let jayapura = next("Kota Jayapura");
    assert_eq!(jayapura.prayer, Prayer::Subuh);
    let subuh = times_of(date(2027, 1, 1).unwrap()).subuh;
    assert_eq!(
        jayapura.at,
        midnight + (24 - 9) * hour + i64::from(subuh) * 60_000
    );
}

/// Runs from now for this many minutes, looking only when it asked to, and says what was said at which minute of UTC.
fn heard(world: &World, minutes_long: i64) -> Vec<(String, String)> {
    let end = world.clock.now_ms_for_test() + minutes_long * 60_000;
    let mut heard = Vec::new();
    loop {
        let now = world.clock.now_ms_for_test();
        for said in world.services.prayer_fire_due().unwrap() {
            let (title, _) = remind::words("id", &said.notice, &said.place, said.zone);
            let minute = now.div_euclid(60_000).rem_euclid(1440);
            heard.push((format!("{:02}:{:02}", minute / 60, minute % 60), title));
        }
        match world.services.prayer_next_due().unwrap() {
            Some(next) if next <= end => {
                assert!(next > now, "it moves on");
                world.clock.advance(minutes((next - now) / 60_000));
            }
            _ => return heard,
        }
    }
}

fn hm(minute: u16) -> String {
    format!("{:02}:{:02}", minute / 60 % 24, minute % 60)
}

fn reminding(world: &World, name: &str, remind: &[Prayer], lead_minutes: u8, at_time: bool) {
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            enabled: true,
            place_id: Some(named(name).id.clone()),
            remind: remind.to_vec(),
            lead_minutes,
            at_time,
            ..PrayerPrefs::default()
        })
        .unwrap();
}

const ALL: [Prayer; 5] = [
    Prayer::Subuh,
    Prayer::Dzuhur,
    Prayer::Ashar,
    Prayer::Maghrib,
    Prayer::Isya,
];

#[test]
fn a_day_gives_exactly_the_messages_that_were_chosen() {
    // Midnight in Bandung on the last day of the year.
    let world = world(at(2026, 12, 30, 17, 0));
    world.pick("Kota Bandung");
    world.finish();
    assert_eq!(world.services.prayer_next_due().unwrap(), None);
    assert_eq!(heard(&world, 24 * 60), [], "none was chosen");

    reminding(&world, "Kota Bandung", &ALL, 10, true);
    let heard = heard(&world, 24 * 60 + 5 * 60);
    let mut expected = Vec::new();
    let names = ["Subuh", "Dzuhur", "Ashar", "Maghrib", "Isya"];
    let mut say = |date: Date, take: usize| {
        for ((_, minute), name) in times_of(date).prayers().into_iter().zip(names).take(take) {
            // Seven hours behind Bandung.
            let utc = minute + 1440 - 7 * 60;
            expected.push((hm(utc - 10), format!("{name} 10 menit lagi")));
            expected.push((hm(utc), format!("Waktunya {name}")));
        }
    };
    say(date(2026, 12, 31).unwrap(), 5);
    // Over the edge of the year.
    say(date(2027, 1, 1).unwrap(), 1);
    assert_eq!(heard, expected);
}

#[test]
fn a_sleep_over_ashar_says_nothing_late_and_a_restart_nothing_twice() {
    // 13:00 in Bandung.
    let world = world(at(2026, 12, 31, 6, 0));
    world.pick("Kota Bandung");
    world.finish();
    reminding(&world, "Kota Bandung", &ALL, 10, true);
    let ashar = i64::from(times_of(date(2026, 12, 31).unwrap()).ashar) - 13 * 60;
    world.clock.advance(minutes(ashar + 11));
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
    assert_eq!(heard(&world, 4 * 60).len(), 4, "Maghrib and Isya");
    // What is remembered is in the database: nothing in memory stops a second time.
    world.clock.advance(minutes(-2));
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
}

#[test]
fn a_choice_after_a_prayer_began_does_not_announce_it() {
    let world = world(at(2026, 12, 31, 6, 0));
    world.pick("Kota Bandung");
    world.finish();
    let ashar = i64::from(times_of(date(2026, 12, 31).unwrap()).ashar) - 13 * 60;
    world.clock.advance(minutes(ashar + 2));
    reminding(&world, "Kota Bandung", &ALL, 10, true);
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
    // Before it begins the choice counts at once, with the minutes that are left.
    let maghrib = i64::from(times_of(date(2026, 12, 31).unwrap()).maghrib) - 13 * 60;
    world.clock.advance(minutes(maghrib - ashar - 2 - 6));
    let said = world.services.prayer_fire_due().unwrap();
    assert_eq!(said.len(), 1);
    assert_eq!(said[0].notice.minutes, 6);
    assert_eq!(said[0].place, "Kota Bandung");
    assert_eq!(
        said[0].zone,
        Some("WIB"),
        "the clock of the tests reads UTC"
    );
}

#[test]
fn the_scheduler_announces_a_prayer_and_wakes_for_the_next() {
    use crate::scheduler::{Notifier, run_once};
    #[derive(Default)]
    struct Heard(Mutex<Vec<PrayerNotice>>);
    impl Notifier for Heard {
        fn deliver(&self, _: &[crate::domain::model::FiredReminder]) {}
        fn prayers_near(&self, notices: &[PrayerNotice]) {
            self.0.lock().unwrap().extend_from_slice(notices);
        }
    }
    let world = world(at(2026, 12, 31, 6, 0));
    reminding(&world, "Kota Bandung", &[Prayer::Ashar], 5, false);
    world.finish();
    let heard = Heard::default();
    let run = || run_once(&world.services, world.clock.as_ref(), &heard);
    assert_eq!(run(), Duration::from_secs(30), "it waits for a prayer");
    let ashar = i64::from(times_of(date(2026, 12, 31).unwrap()).ashar) - 13 * 60;
    world.clock.advance(minutes(ashar - 5));
    run();
    run();
    assert_eq!(heard.0.lock().unwrap().len(), 1);
}

#[test]
fn a_flight_from_wib_to_wit_follows_the_city_that_is_picked() {
    // 13:00 in Bandung, 15:00 in Jayapura: Ashar is at the same minute of each clock here.
    let world = world(at(2026, 12, 31, 6, 0));
    reminding(&world, "Kota Bandung", &ALL, 0, false);
    world.finish();
    let times = times_of(date(2026, 12, 31).unwrap());
    let ashar = i64::from(times.ashar) - 13 * 60;
    assert_eq!(
        heard(&world, ashar),
        [(hm(times.ashar - 7 * 60), "Waktunya Ashar".to_owned())]
    );
    world.clock.advance(minutes(1));
    reminding(&world, "Kota Jayapura", &ALL, 0, false);
    // Until its times are here the old city goes on.
    assert_eq!(world.state().place.unwrap().name, "Kota Bandung");
    world.finish();
    assert_eq!(world.state().place.unwrap().name, "Kota Jayapura");
    assert_eq!(
        heard(&world, 5 * 60),
        [
            (hm(times.maghrib - 9 * 60), "Waktunya Maghrib".to_owned()),
            (hm(times.isya - 9 * 60), "Waktunya Isya".to_owned()),
        ]
    );
}

#[test]
fn a_city_on_its_way_does_not_silence_the_one_that_still_counts() {
    let world = world(at(2026, 12, 31, 6, 0));
    reminding(&world, "Kota Bandung", &ALL, 0, false);
    world.finish();
    reminding(&world, "Kota Surabaya", &ALL, 0, false);
    let ashar = i64::from(times_of(date(2026, 12, 31).unwrap()).ashar) - 13 * 60;
    world.clock.advance(minutes(ashar));
    // Its first month lands in the very minute Ashar begins, before anything looked.
    world.step();
    assert_eq!(world.state().place.unwrap().name, "Kota Bandung");
    let said = world.services.prayer_fire_due().unwrap();
    assert_eq!(said.len(), 1);
    assert_eq!(said[0].place, "Kota Bandung");
}

#[test]
fn an_update_from_beta_18_turns_nothing_on_but_the_glass() {
    use crate::domain::glass::NotchBackground;
    use crate::store::db::{MIGRATIONS, migrate};
    let conn = Connection::open_in_memory().unwrap();
    conn.pragma_update(None, "foreign_keys", "ON").unwrap();
    migrate(&conn, &MIGRATIONS[..21], 0, None).unwrap();
    settings::set(&conn, "notch_style", "attached").unwrap();
    migrate(&conn, MIGRATIONS, 30, None).unwrap();

    let source = Arc::new(Fake {
        asked: Mutex::default(),
        reply: Mutex::new(Box::new(|place, month| Ok(right(place, month)))),
    });
    let services = Services::new(
        conn,
        Arc::new(FixedClock::at(at(2026, 12, 27, 5, 0))),
        Arc::new(SeqIds::default()),
        DocFiles::new(std::env::temp_dir().join("pewit-docs-unused")),
    )
    .with_prayer_source(source.clone());
    assert_eq!(
        services.prayer_prefs_get().unwrap(),
        PrayerPrefs::default(),
        "off"
    );
    assert_eq!(services.prayer_step().unwrap().next, None);
    assert_eq!(services.prayer_next_due().unwrap(), None);
    assert!(source.months().is_empty(), "no request");
    assert_eq!(
        services.notch_background_get().unwrap(),
        NotchBackground::Glass
    );
    assert_eq!(
        services.notch_style_get().unwrap().as_str(),
        "attached",
        "what was chosen stays"
    );
}

#[test]
fn a_prayer_leads_home_only_when_it_reminds_and_home_shows_it() {
    use crate::domain::now::NowKind;
    let world = world(at(2026, 12, 31, 6, 0));
    reminding(&world, "Kota Bandung", &[Prayer::Ashar], 10, false);
    world.finish();
    let prayers = || {
        let rows = world.services.now_list(9).unwrap().rows;
        rows.into_iter()
            .filter(|row| row.kind == NowKind::Prayer)
            .map(|row| (row.id, row.time.unwrap()))
            .collect::<Vec<_>>()
    };
    assert_eq!(prayers(), []);
    let ashar = times_of(date(2026, 12, 31).unwrap()).ashar;
    world
        .clock
        .advance(minutes(i64::from(ashar) - 13 * 60 - 10));
    assert_eq!(prayers(), [("ashar".to_owned(), hm(ashar))]);
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            on_home: false,
            ..world.state().prefs
        })
        .unwrap();
    assert_eq!(prayers(), []);
}

fn asking(world: &World, name: &str, ask: &[Prayer], remind: &[Prayer]) {
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            enabled: true,
            place_id: Some(named(name).id.clone()),
            remind: remind.to_vec(),
            ask: ask.to_vec(),
            ..PrayerPrefs::default()
        })
        .unwrap();
}

/// Runs from now for this many minutes as the scheduler does, and says what was asked at which minute of UTC.
fn questions(world: &World, minutes_long: i64) -> Vec<(String, String)> {
    let services = &world.services;
    let end = world.clock.now_ms_for_test() + minutes_long * 60_000;
    let mut asked = Vec::new();
    loop {
        let now = world.clock.now_ms_for_test();
        services.prayer_fire_due().unwrap();
        if let Some(question) = services.prayer_ask_due().unwrap() {
            let (title, _) = ask::words("id", &question.ask, question.minutes);
            let minute = u16::try_from(now.div_euclid(60_000).rem_euclid(1440)).unwrap();
            asked.push((hm(minute), title));
            assert_eq!(services.prayer_ask_due().unwrap(), None, "never twice");
        }
        let next = [
            services.prayer_next_due().unwrap(),
            services.prayer_ask_next().unwrap(),
        ];
        match next.into_iter().flatten().min() {
            Some(next) if next <= end => {
                assert!(next > now, "it moves on");
                world.clock.advance(minutes((next - now) / 60_000));
            }
            _ => {
                world.clock.advance(minutes((end - now) / 60_000));
                return asked;
            }
        }
    }
}

fn setting(world: &World, key: &str) -> Option<String> {
    world
        .services
        .read(|conn, _| Ok(settings::get(conn, key)?))
        .unwrap()
}

/// A minute of a clock in Bandung as the clock of the tests reads it.
fn in_utc(minute: u16) -> String {
    hm(minute + 1440 - 7 * 60)
}

#[test]
fn a_day_asks_before_each_end_and_nothing_until_it_is_chosen() {
    // Midnight in Bandung on the last day of the year.
    let world = world(at(2026, 12, 30, 17, 0));
    world.pick("Kota Bandung");
    world.finish();
    assert_eq!(world.services.prayer_ask_next().unwrap(), None);
    assert_eq!(questions(&world, 4 * 60), [], "off");
    asking(&world, "Kota Bandung", &ALL, &ALL);
    let times = times_of(date(2026, 12, 31).unwrap());
    let title = |name: &str| format!("Sudah sholat {name}?");
    let expected = [
        (in_utc(times.terbit - 30), title("Subuh")),
        (in_utc(times.ashar - 30), title("Dzuhur")),
        (in_utc(times.maghrib - 30), title("Ashar")),
        (in_utc(times.isya - 30), title("Maghrib")),
        (in_utc(1290), title("Isya")),
    ];
    assert_eq!(questions(&world, 24 * 60), expected);
}

#[test]
fn what_was_prayed_is_not_asked_and_is_gone_at_the_next_subuh() {
    let world = world(at(2026, 12, 31, 6, 0));
    asking(&world, "Kota Bandung", &ALL, &[]);
    world.finish();
    let times = times_of(date(2026, 12, 31).unwrap());
    assert_eq!(world.state().ask.unwrap().prayer, Prayer::Dzuhur);
    world.services.prayer_mark(Prayer::Dzuhur, true).unwrap();
    assert!(world.state().prayed);
    // Not the one that is on: nothing happens.
    world.services.prayer_mark(Prayer::Ashar, true).unwrap();
    assert_eq!(questions(&world, i64::from(times.ashar) - 13 * 60), []);
    assert_eq!(world.state().ask.unwrap().prayer, Prayer::Ashar);
    assert!(!world.state().prayed);
    world.services.prayer_mark(Prayer::Ashar, true).unwrap();
    world.services.prayer_mark(Prayer::Ashar, false).unwrap();
    assert!(!world.state().prayed);
    assert_eq!(questions(&world, 8 * 60).len(), 3);
    assert!(setting(&world, PRAYER_ASKED).is_some());
    // Until 04:00, and then past Subuh.
    assert_eq!(questions(&world, 4 * 60), []);
    assert!(setting(&world, PRAYER_ASKED).unwrap().contains("12-31"));
    questions(&world, 90);
    assert!(!setting(&world, PRAYER_ASKED).is_some_and(|text| text.contains("12-31")));
}

#[test]
fn a_question_waits_on_home_until_it_is_answered_or_over() {
    use crate::domain::now::NowKind;
    let world = world(at(2026, 12, 31, 6, 0));
    asking(&world, "Kota Bandung", &[Prayer::Ashar], &[Prayer::Maghrib]);
    world.finish();
    let times = times_of(date(2026, 12, 31).unwrap());
    let rows = || {
        let list = world.services.now_list(9).unwrap();
        assert_eq!(list.urgent, 0, "it is not counted");
        let kinds = [NowKind::PrayerAsk, NowKind::Prayer];
        list.rows
            .into_iter()
            .filter(|row| kinds.contains(&row.kind))
            .map(|row| (row.kind, row.id))
            .collect::<Vec<_>>()
    };
    let maghrib = i64::from(times.maghrib) - 13 * 60;
    assert_eq!(questions(&world, maghrib - 31), []);
    assert_eq!(rows(), []);
    assert_eq!(questions(&world, 1).len(), 1);
    let ashar = (NowKind::PrayerAsk, "ashar".to_owned());
    assert_eq!(rows(), std::slice::from_ref(&ashar));
    world.services.prayer_later(Prayer::Ashar).unwrap();
    assert_eq!(rows(), std::slice::from_ref(&ashar));
    assert_eq!(questions(&world, 10).len(), 1, "asked again");
    assert_eq!(questions(&world, 10), []);
    let near = (NowKind::Prayer, "maghrib".to_owned());
    assert_eq!(rows(), [ashar, near.clone()], "the question comes first");
    world.services.prayer_mark(Prayer::Ashar, true).unwrap();
    assert_eq!(rows(), std::slice::from_ref(&near));
    world.services.prayer_mark(Prayer::Ashar, false).unwrap();
    world.clock.advance(minutes(10));
    assert_eq!(rows(), [], "over");
}

#[test]
fn a_pause_rests_the_questions_and_leaves_nothing_behind() {
    // 13:00 in Bandung.
    let world = world(at(2026, 12, 31, 6, 0));
    asking(&world, "Kota Bandung", &ALL, &[]);
    world.finish();
    for wrong in ["2026-12-31", "2027-01-16", "", "tomorrow"] {
        assert_eq!(
            world.services.prayer_pause(Some(wrong)),
            Err(AppError::invalid(Field::Pause, Reason::Invalid)),
            "{wrong}"
        );
    }
    world.services.prayer_pause(Some("2027-01-15")).unwrap();
    world.services.prayer_pause(Some("2027-01-02")).unwrap();
    let state = world.state();
    assert_eq!(state.paused_until.as_deref(), Some("2027-01-02"));
    assert_eq!(state.ask, None);
    // Until 04:00 on the day it ends.
    assert_eq!(questions(&world, 39 * 60), []);
    assert_eq!(questions(&world, 3 * 60).len(), 1, "Subuh of that day");
    assert_eq!(world.state().paused_until, None);
    assert_eq!(setting(&world, PRAYER_PAUSE), None);

    world.services.prayer_pause(Some("2027-01-05")).unwrap();
    world.services.prayer_pause(None).unwrap();
    assert_eq!(world.state().paused_until, None);
    world.services.prayer_pause(Some("2027-01-05")).unwrap();
    // Nothing asked any more: neither the pause nor a mark stays.
    asking(&world, "Kota Bandung", &[], &[]);
    assert_eq!(setting(&world, PRAYER_PAUSE), None);
    assert_eq!(setting(&world, PRAYER_ASKED), None);
}

#[test]
fn a_flight_from_wib_to_wit_does_not_ask_what_was_prayed_and_asks_the_rest() {
    // 16:00 in Bandung, 18:00 in Jayapura.
    let world = world(at(2026, 12, 31, 9, 0));
    asking(&world, "Kota Bandung", &ALL, &[]);
    world.finish();
    let times = times_of(date(2026, 12, 31).unwrap());
    assert_eq!(world.state().ask.unwrap().prayer, Prayer::Ashar);
    world.services.prayer_mark(Prayer::Ashar, true).unwrap();
    asking(&world, "Kota Jayapura", &ALL, &[]);
    world.finish();
    let state = world.state();
    assert_eq!(state.place.unwrap().name, "Kota Jayapura");
    assert!(state.ask.unwrap().time.ends_with("WIT"));
    assert!(state.prayed, "the same Ashar");
    let utc = |minute: u16| hm(minute - 9 * 60);
    assert_eq!(
        questions(&world, 6 * 60),
        [
            (utc(times.isya - 30), "Sudah sholat Maghrib?".to_owned()),
            (utc(1290), "Sudah sholat Isya?".to_owned()),
        ]
    );
}

#[test]
fn the_scheduler_asks_once_and_a_reminder_goes_first() {
    use crate::scheduler::{Notifier, run_once};
    #[derive(Default)]
    struct Heard(Mutex<Vec<String>>);
    impl Notifier for Heard {
        fn deliver(&self, _: &[crate::domain::model::FiredReminder]) {}
        fn prayers_near(&self, notices: &[PrayerNotice]) {
            let mut heard = self.0.lock().unwrap();
            heard.extend(
                notices
                    .iter()
                    .map(|said| said.notice.slot.prayer.id().into()),
            );
        }
        fn prayer_asked(&self, question: &PrayerQuestion) {
            let text = format!("{}? {}", question.ask.prayer.id(), question.minutes);
            self.0.lock().unwrap().push(text);
        }
    }
    let world = world(at(2026, 12, 31, 6, 0));
    asking(&world, "Kota Bandung", &ALL, &ALL);
    world.finish();
    let heard = Heard::default();
    let run = || run_once(&world.services, world.clock.as_ref(), &heard);
    assert_eq!(run(), Duration::from_secs(30), "it waits for a question");
    // Awake again 10 minutes before Maghrib: its reminder now, and the question when that has been read.
    let maghrib = i64::from(times_of(date(2026, 12, 31).unwrap()).maghrib) - 13 * 60;
    world.clock.advance(minutes(maghrib - 10));
    run();
    run();
    assert_eq!(*heard.0.lock().unwrap(), ["maghrib"]);
    world.clock.advance(minutes(5));
    run();
    run();
    assert_eq!(*heard.0.lock().unwrap(), ["maghrib", "ashar? 5"]);
}

/// A meeting at these minutes of a day in Bandung.
fn meeting(id: &str, day: i64, from: u16, to: u16) -> RawEvent {
    let midnight = crate::domain::civil::utc_millis(at(2026, 12, 30, 17, 0)) + day * 1440 * 60_000;
    let ms = |minute: u16| midnight + i64::from(minute) * 60_000;
    RawEvent {
        id: format!("{id}|{}", ms(from)),
        title: "Rapat mingguan".into(),
        start_ms: ms(from),
        end_ms: ms(to),
        all_day: false,
        off: false,
        texts: vec![],
    }
}

/// 13:00 in Bandung on the last day of the year, with the calendar on and these prayers chosen.
fn meeting_world(chosen: &[Prayer]) -> World {
    let world = world(at(2026, 12, 31, 6, 0));
    world.services.calendar_enabled_set(true).unwrap();
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            enabled: true,
            place_id: Some(named("Kota Bandung").id.clone()),
            meetings: chosen.to_vec(),
            ..PrayerPrefs::default()
        })
        .unwrap();
    world.finish();
    world
}

impl World {
    fn plan(&self, events: Vec<RawEvent>) {
        *self.calendar.events.lock().unwrap() = events;
        self.services.calendar_changed();
    }

    fn reads(&self) -> u32 {
        std::mem::take(&mut *self.calendar.reads.lock().unwrap())
    }

    /// Ticks every half minute as the scheduler does at most, and says what was announced at which minute of UTC.
    fn meetings(&self, minutes_long: i64) -> Vec<(String, String, String)> {
        let mut said = Vec::new();
        for _ in 0..minutes_long * 2 {
            for one in self.services.prayer_meetings_due().unwrap() {
                let minute = self.clock.now_ms_for_test().div_euclid(60_000);
                let minute = u16::try_from(minute.rem_euclid(1440)).unwrap();
                let (title, detail) = one.words("id");
                said.push((hm(minute), title, detail));
            }
            self.clock.advance(jiff::SignedDuration::from_secs(30));
        }
        said
    }
}

#[test]
fn a_meeting_over_a_prayer_is_said_once_and_the_calendar_is_hardly_read() {
    let world = meeting_world(&ALL);
    let maghrib = times_of(date(2026, 12, 31).unwrap()).maghrib;
    world.plan(vec![meeting("a", 0, maghrib - 40, maghrib + 20)]);
    let start = maghrib - 40;
    let said = world.meetings(8 * 60);
    assert_eq!(
        said,
        [(
            hm(start - 10 - 7 * 60),
            format!("Maghrib {} WIB", hm(maghrib)),
            format!(
                "Saat Rapat mingguan, {} sampai {}",
                hm(start - 7 * 60),
                hm(maghrib + 20 - 7 * 60)
            )
        )]
    );
    assert_eq!(world.reads(), 2, "at first, and before the message");
    let stored = setting(&world, PRAYER_MEETINGS).unwrap();
    assert!(!stored.contains("Rapat"), "{stored}");
    // A restart does not say it again.
    world.services.meetings_afresh();
    assert_eq!(world.meetings(1), []);
    // And it is forgotten after a day.
    world.plan(vec![]);
    assert_eq!(world.meetings(30 * 60), []);
    assert_eq!(world.reads(), 4, "every eleven hours");
    assert_eq!(setting(&world, PRAYER_MEETINGS), None);
}

#[test]
fn a_change_of_the_calendar_counts_even_when_nobody_was_told() {
    let world = meeting_world(&ALL);
    let maghrib = times_of(date(2026, 12, 31).unwrap()).maghrib;
    let first = meeting("a", 0, maghrib - 40, maghrib + 20);
    let until = i64::from(maghrib - 40 - 13 * 60);
    world.plan(vec![first.clone()]);
    assert_eq!(world.meetings(60), []);
    // Gone, without a word from macOS.
    world.calendar.events.lock().unwrap().clear();
    assert_eq!(world.meetings(until - 60 - 5), []);
    // Put back five minutes before it starts, and macOS says so: at once. Then moved by an hour: not again.
    world.plan(vec![first]);
    assert_eq!(world.meetings(1).len(), 1);
    world.plan(vec![meeting("a", 0, maghrib + 20, maghrib + 80)]);
    assert_eq!(world.meetings(3 * 60), []);
}

#[test]
fn a_calendar_that_keeps_changing_is_read_every_ten_seconds_at_most() {
    let world = meeting_world(&ALL);
    world.services.prayer_meetings_due().unwrap();
    world.reads();
    for _ in 0..60 {
        world.services.calendar_changed();
        world.services.prayer_meetings_due().unwrap();
        world.clock.advance(jiff::SignedDuration::from_secs(1));
    }
    assert_eq!(world.reads(), 5);
}

#[test]
fn nothing_is_read_until_it_is_chosen_and_the_calendar_is_on() {
    let world = meeting_world(&[]);
    let maghrib = times_of(date(2026, 12, 31).unwrap()).maghrib;
    world.plan(vec![meeting("a", 0, maghrib - 40, maghrib + 20)]);
    assert_eq!(world.meetings(6 * 60), []);
    assert_eq!(world.services.prayer_meetings_next(), None);
    assert_eq!(world.reads(), 0);

    let world = meeting_world(&ALL);
    world.plan(vec![meeting("a", 0, maghrib - 40, maghrib + 20)]);
    world.services.calendar_enabled_set(false).unwrap();
    assert_eq!(world.meetings(6 * 60), []);
    assert_eq!(world.reads(), 0);
}

#[test]
fn turning_it_off_forgets_what_was_announced() {
    let maghrib = times_of(date(2026, 12, 31).unwrap()).maghrib;
    let announced = || {
        let world = meeting_world(&ALL);
        world.plan(vec![meeting("a", 0, maghrib - 40, maghrib + 20)]);
        assert_eq!(world.meetings(6 * 60).len(), 1);
        assert!(setting(&world, PRAYER_MEETINGS).is_some());
        world
    };
    let world = announced();
    world.services.calendar_enabled_set(false).unwrap();
    assert_eq!(setting(&world, PRAYER_MEETINGS), None);
    let world = announced();
    world.pick("Kota Bandung");
    assert_eq!(setting(&world, PRAYER_MEETINGS), None);
}

#[test]
fn home_names_the_prayers_in_a_meeting_when_it_shows_prayers() {
    let world = meeting_world(&[Prayer::Maghrib]);
    let times = times_of(date(2026, 12, 31).unwrap());
    let events = [
        meeting("a", 0, times.maghrib - 40, times.isya + 20),
        meeting("b", 0, times.isya + 30, times.isya + 60),
    ];
    let now = world.clock.now_ms_for_test();
    let shown = || {
        let list = world.services.calendar_shown(&events, now).unwrap();
        assert_eq!(list.len(), 2);
        let prayers = list.into_iter().flat_map(|event| event.prayers);
        prayers
            .map(|one| (one.prayer, one.time))
            .collect::<Vec<_>>()
    };
    let expected = (Prayer::Maghrib, format!("{} WIB", hm(times.maghrib)));
    assert_eq!(shown(), [expected]);
    world
        .services
        .prayer_prefs_set(PrayerPrefs {
            on_home: false,
            ..world.state().prefs
        })
        .unwrap();
    assert_eq!(shown(), []);
}

#[test]
fn a_backup_from_last_year_still_shows_times_and_catches_up() {
    let world = world(at(2027, 12, 27, 5, 0));
    for month in Month::all_of(2026) {
        world.put("Kota Bandung", &month.text(), |times| times);
    }
    world.pick("Kota Bandung");
    world.source.answers(|_, _| Err(SourceError::Offline));
    world.step();
    assert!(world.state().today.unwrap().estimate);
    world.source.right();
    world.finish();
    assert!(!world.state().today.unwrap().estimate);
    assert_eq!(world.stored("Kota Bandung"), 36);
}

#[test]
fn a_clock_that_is_years_ahead_does_not_cost_the_times() {
    let world = december();
    world.pick("Kota Bandung");
    world.finish();
    world.source.answers(|_, _| Err(SourceError::Missing));
    world.clock.advance(minutes(10 * 365 * 24 * 60));
    world.finish();
    assert_eq!(world.stored("Kota Bandung"), 24);
}

/// Asks the real service: `cargo test --lib real_service -- --ignored --nocapture`. Not part of the normal run, which makes no
/// request to anyone.
mod real_service {
    use super::*;
    use crate::services::MyQuran;

    fn wait(step: Duration) {
        std::thread::sleep(step);
    }

    #[test]
    #[ignore = "asks api.myquran.com for two years of one city (about two minutes)"]
    fn a_city_is_filled_for_two_years() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap();
        let now = crate::domain::civil::from_utc_millis(i64::try_from(now.as_millis()).unwrap());
        let clock = Arc::new(FixedClock::at(now.unwrap()));
        let services = Services::new(
            crate::store::db::open_in_memory().unwrap(),
            clock.clone(),
            Arc::new(SeqIds::default()),
            DocFiles::new(std::env::temp_dir().join("pewit-docs-unused")),
        )
        .with_prayer_source(Arc::new(MyQuran::new()));
        services
            .prayer_prefs_set(PrayerPrefs {
                enabled: true,
                place_id: Some(named("Kota Bandung").id.clone()),
                ..PrayerPrefs::default()
            })
            .unwrap();
        for request in 1..100 {
            let next = services.prayer_step().unwrap().next.unwrap();
            let state = services.prayer_state().unwrap();
            println!("{request}: until {:?}, then {next:?}", state.stored_until);
            assert_eq!(state.problem, None);
            if next == LOOK {
                assert!(state.next.is_some());
                assert!(!state.downloading);
                println!("{state:?}");
                return;
            }
            wait(next);
            clock.advance(crate::domain::civil::SignedDuration::from_millis(
                i64::try_from(next.as_millis()).unwrap(),
            ));
        }
        panic!("it does not end");
    }

    #[test]
    #[ignore = "asks api.myquran.com for a month of all 517 places (several minutes)"]
    fn every_place_of_the_list_answers_with_its_own_times() {
        let source = MyQuran::new();
        let month = Month::parse("2027-03").unwrap();
        let mut wrong = Vec::new();
        // `PEWIT_PLACES="Kota Ambon,Kota Medan"` asks for these only.
        let only = std::env::var("PEWIT_PLACES").ok();
        let chosen = |place: &&PrayerPlace| {
            only.as_ref()
                .is_none_or(|names| names.split(',').any(|name| name == place.name))
        };
        for place in place::all().iter().filter(chosen) {
            let answer = loop {
                match source.month(place, month) {
                    Err(SourceError::Limited(asked)) => wait(plan::hold(asked)),
                    other => break other,
                }
            };
            let days = answer
                .map_err(|error| format!("{error:?}"))
                .and_then(|answer| {
                    answer::check(place, month, &answer, &Days::new())
                        .map_err(|why| format!("{why:?}: {} / {}", answer.name, answer.province))
                });
            match days {
                // 11:15 to 13:00: the west of each zone (Aceh, Ternate) has its noon late.
                Ok(days) if days.values().all(|t| (675..=780).contains(&t.dzuhur)) => {}
                Ok(days) => wrong.push(format!(
                    "{} ({}): noon at {:?}",
                    place.name,
                    place.province,
                    days.values().map(|t| t.dzuhur).max()
                )),
                Err(why) => wrong.push(format!("{} ({}): {why}", place.name, place.province)),
            }
            wait(PAUSE);
        }
        assert!(wrong.is_empty(), "{}:\n{}", wrong.len(), wrong.join("\n"));
    }
}
