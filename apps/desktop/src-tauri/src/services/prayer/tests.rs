use std::sync::{Arc, Mutex};

use super::*;
use crate::domain::civil::{at, date, minutes, parse_date};
use crate::domain::clock::testing::FixedClock;
use crate::domain::prayer::answer::testing::right;
use crate::domain::prayer::testing::times_of;
use crate::domain::prayer::{Prayer, PrayerTimes};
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

struct World {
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
    World {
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
    let waits: Vec<_> = (0..5).map(|_| world.step().next.unwrap()).collect();
    let wait = |minutes: u64| Duration::from_secs(minutes * 60);
    assert_eq!(waits, [wait(1), wait(5), wait(30), LOOK, LOOK]);
    let state = world.state();
    assert_eq!(state.problem, Some(PrayerProblem::Offline));
    assert!(!state.downloading);
    assert_eq!(state.today, None);
    assert_eq!(state.next, None, "no time is made up");

    world.services.prayer_woke();
    assert_eq!(world.step().next, Some(wait(1)));
    world.services.prayer_retry();
    world.source.right();
    world.source.months();
    world.step();
    assert_eq!(world.source.months(), ["2026-12"]);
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
