//! Ramadan and Jumat with a false clock (22I, D-205, D-213).

use super::*;
use crate::domain::island::one_line;
use crate::domain::model::FiredReminder;
use crate::domain::prayer::ramadan::{FastGoal, Ramadan, words as ask_words};
use crate::scheduler::{Notifier, run_once};

/// What the calendar of macOS says about 2027, and nothing after it.
pub struct Of2027;

impl RamadanSource for Of2027 {
    fn ramadan(&self, from: Date) -> Option<Ramadan> {
        let ramadan = Ramadan {
            first: day(2, 8),
            days: 29,
        };
        (ramadan.last() >= from).then_some(ramadan)
    }
}

fn day(month: u32, day: u32) -> Date {
    date(2027, month, day).unwrap()
}

/// Everything that is said, as `MM-DD HH:MM` in Jakarta and its words.
struct Heard<'a> {
    world: &'a World,
    language: &'static str,
    said: Mutex<Vec<(String, String, String)>>,
}

impl Heard<'_> {
    fn add(&self, (title, detail): (String, String)) {
        assert_eq!(one_line(&title, 40), title, "it fits");
        assert_eq!(one_line(&detail, 70), detail, "it fits");
        let at = stamp(self.world.clock.now_ms_for_test());
        self.said.lock().unwrap().push((at, title, detail));
    }
}

/// An instant on the clock of Jakarta.
fn stamp(ms: i64) -> String {
    let local = place::PrayerZone::Wib.local_of(ms);
    format!(
        "{:02}-{:02} {:02}:{:02}",
        local.month(),
        local.day(),
        local.hour(),
        local.minute()
    )
}

fn on(date: Date, minute: u16) -> String {
    format!("{:02}-{:02} {}", date.month(), date.day(), hm(minute))
}

impl Notifier for Heard<'_> {
    fn deliver(&self, _: &[FiredReminder]) {}

    fn prayers_near(&self, notices: &[PrayerNotice]) {
        for said in notices {
            self.add(remind::words(
                self.language,
                &said.notice,
                &said.place,
                None,
            ));
        }
    }

    fn prayer_asked(&self, question: &PrayerQuestion) {
        self.add(ask::words(self.language, &question.ask, question.minutes));
    }

    fn ramadan_asked(&self, first: Date) {
        self.add(ask_words(self.language, first));
        if self.language == "en" {
            // One day later, as the government may say.
            self.world.services.ramadan_set("2027-02-09", None).unwrap();
        } else {
            self.world.services.ramadan_set("2027-02-08", None).unwrap();
        }
    }
}

/// Jakarta with its times, at this hour of its clock.
fn jakarta(month: u32, day: u32, hour: i64, prefs: PrayerPrefs) -> World {
    let world = world(at(2027, month, day, 0, 0));
    world.clock.advance(minutes((hour - 7) * 60));
    world.choose("Kota Jakarta", prefs);
    world.finish();
    world
}

impl World {
    fn choose(&self, name: &str, prefs: PrayerPrefs) {
        self.services
            .prayer_prefs_set(PrayerPrefs {
                enabled: true,
                place_id: Some(named(name).id.clone()),
                ..prefs
            })
            .unwrap();
    }

    fn goal(&self) -> Option<(TimeName, String)> {
        self.state()
            .fast
            .map(|goal: FastGoal| (goal.name, stamp(goal.at)))
    }

    /// The clock of Jakarta goes on to this moment.
    fn until(&self, date: Date, minute: u16) {
        let to = place::PrayerZone::Wib.instant_of(day::wall(date, minute));
        self.clock
            .advance(minutes((to - self.clock.now_ms_for_test()) / 60_000));
    }
}

fn fasting() -> PrayerPrefs {
    PrayerPrefs {
        remind: vec![Prayer::Dzuhur, Prayer::Maghrib],
        lead_minutes: 10,
        at_time: true,
        ask: vec![Prayer::Dzuhur],
        imsak_minutes: 30,
        iftar: true,
        ..PrayerPrefs::default()
    }
}

/// From two days before Ramadan until two days after it as the scheduler does it, and everything that has to be said.
fn whole_month(language: &'static str, first: Date, last: Date) {
    let world = jakarta(2, 6, 0, fasting());
    let heard = Heard {
        world: &world,
        language,
        said: Mutex::default(),
    };
    let end = day(3, 11);
    let indonesian = language == "id";
    loop {
        let before = heard.said.lock().unwrap().len();
        run_once(&world.services, world.clock.as_ref(), &heard);
        let count = heard.said.lock().unwrap().len();
        if count > before {
            run_once(&world.services, world.clock.as_ref(), &heard);
            assert_eq!(heard.said.lock().unwrap().len(), count, "nothing twice");
        }

        let now = world.clock.now_ms_for_test();
        let local = place::PrayerZone::Wib.local_of(now);
        if local.date() > end {
            break;
        }
        let next = [
            world.services.prayer_next_due().unwrap(),
            world.services.prayer_ask_next().unwrap(),
            world.services.ramadan_ask_next().unwrap(),
        ];
        // It looks now and then anyway.
        let wait = next
            .into_iter()
            .flatten()
            .min()
            .map_or(20, |next| (next - now) / 60_000);
        world.clock.advance(minutes(wait.clamp(1, 20)));
    }

    let text = |id: &str, en: &str| {
        if indonesian {
            id.to_owned()
        } else {
            en.to_owned()
        }
    };
    let mut expected = vec![(
        on(day(2, 6), 540),
        text("Puasa mulai Senin?", "Fasting Monday?"),
    )];
    let mut date = day(2, 6);
    while date <= end {
        let times = times_of(date);
        let friday = date.weekday() == crate::domain::civil::Weekday::Friday;
        let dzuhur = match (friday, indonesian) {
            (true, true) => "Jumat",
            (true, false) => "Jumuah",
            (false, true) => "Dzuhur",
            (false, false) => "Dhuhr",
        };
        let is_fasted = (first..=last).contains(&date);
        if is_fasted {
            expected.push((
                on(date, times.imsak - 30),
                text("Imsak 30 menit lagi", "Imsak in 30 minutes"),
            ));
        }
        expected.push((
            on(date, times.dzuhur - 10),
            text(
                &format!("{dzuhur} 10 menit lagi"),
                &format!("{dzuhur} in 10 minutes"),
            ),
        ));
        expected.push((
            on(date, times.dzuhur),
            text(
                &format!("Waktunya {dzuhur}"),
                &format!("It is time for {dzuhur}"),
            ),
        ));
        expected.push((
            on(date, times.ashar - 30),
            text(
                &format!("Sudah sholat {dzuhur}?"),
                &format!("Prayed {dzuhur} yet?"),
            ),
        ));
        expected.push((
            on(date, times.maghrib - 10),
            text("Maghrib 10 menit lagi", "Maghrib in 10 minutes"),
        ));
        expected.push((
            on(date, times.maghrib),
            if is_fasted {
                text("Waktunya buka puasa", "Time to break the fast")
            } else {
                text("Waktunya Maghrib", "It is time for Maghrib")
            },
        ));
        date = date.plus_days(1);
    }
    expected.sort();
    let mut said: Vec<_> = heard
        .said
        .into_inner()
        .unwrap()
        .into_iter()
        .map(|(at, title, _)| (at, title))
        .collect();
    said.sort();
    assert_eq!(said, expected);
}

#[test]
fn a_whole_ramadan_in_indonesian_says_everything_once() {
    whole_month("id", day(2, 8), day(3, 8));
}

#[test]
fn a_whole_ramadan_in_english_that_began_a_day_later_says_everything_once() {
    whole_month("en", day(2, 9), day(3, 9));
}

#[test]
fn nothing_about_ramadan_is_shown_or_said_without_an_answer() {
    let world = jakarta(2, 10, 12, fasting());
    let state = world.state();
    assert_eq!(state.fast, None);
    let ramadan = state.ramadan.unwrap();
    assert!(ramadan.open, "also when it has begun by the calendar");
    assert_eq!(ramadan.first, "2027-02-08");
    assert_eq!(ramadan.offered.len(), 4);
    let titles: Vec<_> = heard(&world, 24 * 60)
        .into_iter()
        .map(|(_, title)| title)
        .collect();
    assert!(titles.contains(&"Waktunya Maghrib".to_owned()));
    assert!(
        !titles
            .iter()
            .any(|title| title.contains("Imsak") || title.contains("puasa")),
        "{titles:?}"
    );
}

#[test]
fn it_asks_from_five_days_before_and_not_at_night() {
    let world = jakarta(2, 2, 12, PrayerPrefs::default());
    let asked = || world.services.ramadan_ask_due().unwrap();
    assert_eq!((asked(), world.state().ramadan), (None, None));
    assert_eq!(
        world.services.ramadan_ask_next().unwrap(),
        None,
        "no timer for tomorrow"
    );
    world.until(day(2, 3), 5);
    assert_eq!(asked(), None);
    let next = world.services.ramadan_ask_next().unwrap().unwrap();
    assert_eq!(stamp(next), "02-03 09:00");
    assert!(
        world.state().ramadan.unwrap().open,
        "it can be answered before"
    );
    world.until(day(2, 3), 540);
    assert_eq!(asked(), Some(day(2, 8)));
    assert_eq!(asked(), None);
    world.until(day(2, 5), 600);
    assert_eq!(asked(), None, "one question, not one a day");
    assert!(world.state().ramadan.unwrap().open, "it waits");
}

#[test]
fn turned_off_or_without_a_city_nothing_is_asked() {
    let off = PrayerPrefs {
        ramadan: false,
        ..fasting()
    };
    let world = jakarta(2, 7, 12, off.clone());
    assert_eq!(world.services.ramadan_ask_due().unwrap(), None);
    assert_eq!(world.state().ramadan, None);
    let refused = AppError::invalid(Field::Ramadan, Reason::Invalid);
    assert_eq!(
        world.services.ramadan_set("2027-02-08", None).unwrap_err(),
        refused
    );

    // Answered, turned off in the middle, and on again: the answer is still there.
    world.choose("Kota Jakarta", fasting());
    world.services.ramadan_set("2027-02-08", None).unwrap();
    world.until(day(2, 8), 720);
    assert!(world.goal().is_some());
    world.choose("Kota Jakarta", off);
    assert_eq!(world.goal(), None);
    assert!(
        !heard(&world, 12 * 60)
            .iter()
            .any(|(_, title)| title.contains("puasa"))
    );
    world.choose("Kota Jakarta", fasting());
    assert!(!world.state().ramadan.unwrap().open);
    assert!(world.goal().is_some());

    let nowhere = super::world(at(2027, 2, 7, 5, 0));
    assert_eq!(nowhere.services.ramadan_ask_due().unwrap(), None);
    assert_eq!(
        nowhere
            .services
            .ramadan_set("2027-02-08", None)
            .unwrap_err(),
        refused
    );
}

#[test]
fn an_answer_that_cannot_be_is_refused_and_changes_nothing() {
    let world = jakarta(2, 7, 12, fasting());
    for (first, days) in [
        ("2027-02-01", None),
        ("2027-02-08", Some(31)),
        ("later", None),
    ] {
        assert!(world.services.ramadan_set(first, days).is_err());
    }
    assert!(world.state().ramadan.unwrap().open);
}

#[test]
fn the_wait_for_imsak_goes_over_midnight_and_ends_with_the_last_day() {
    let world = jakarta(2, 7, 12, fasting());
    world.services.ramadan_set("2027-02-08", None).unwrap();
    assert_eq!(world.goal(), None);
    let imsak = |date| Some((TimeName::Imsak, on(date, times_of(date).imsak)));
    let iftar = |date| Some((TimeName::Iftar, on(date, times_of(date).maghrib)));
    world.until(day(2, 7), times_of(day(2, 7)).maghrib);
    assert_eq!(
        world.goal(),
        imsak(day(2, 8)),
        "the night before the first day"
    );
    world.until(day(2, 7), 1439);
    assert_eq!(world.goal(), imsak(day(2, 8)));
    world.until(day(2, 8), 0);
    assert_eq!(world.goal(), imsak(day(2, 8)));
    world.until(day(2, 8), times_of(day(2, 8)).imsak);
    assert_eq!(world.goal(), iftar(day(2, 8)));
    world.until(day(3, 8), 1300);
    assert_eq!(world.goal(), None, "the evening after the last day");
    // The government says that there is one more: said that evening.
    world.services.ramadan_set("2027-02-08", Some(30)).unwrap();
    assert_eq!(world.goal(), imsak(day(3, 9)));
    world.until(day(3, 9), 1300);
    assert_eq!(world.goal(), None);
    world.until(day(3, 12), 720);
    assert_eq!(world.state().ramadan, None);
}

#[test]
fn a_yes_right_after_maghrib_is_not_announced_and_a_late_one_counts_at_once() {
    let prefs = PrayerPrefs {
        iftar: true,
        imsak_minutes: 10,
        ..PrayerPrefs::default()
    };
    let world = jakarta(2, 8, 12, prefs);
    world.until(day(2, 8), times_of(day(2, 8)).maghrib + 2);
    world.services.ramadan_set("2027-02-08", None).unwrap();
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
    // Asleep over the next Maghrib by a few minutes: once, and not when it is late.
    world.until(day(2, 9), times_of(day(2, 9)).maghrib + 9);
    assert_eq!(world.services.prayer_fire_due().unwrap().len(), 1);
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
    world.until(day(2, 10), times_of(day(2, 10)).maghrib + 11);
    assert_eq!(world.services.prayer_fire_due().unwrap(), []);
}

#[test]
fn a_flight_from_wib_to_wit_breaks_the_fast_by_the_clock_of_the_new_city() {
    let prefs = PrayerPrefs {
        iftar: true,
        ..PrayerPrefs::default()
    };
    let world = jakarta(2, 10, 12, prefs.clone());
    world.services.ramadan_set("2027-02-08", None).unwrap();
    let times = times_of(day(2, 10));
    world.choose("Kota Jayapura", prefs);
    // Until its times are here the old city goes on.
    assert_eq!(
        world.goal(),
        Some((TimeName::Iftar, on(day(2, 10), times.maghrib)))
    );
    world.finish();
    // Two hours earlier on the clock of Jakarta.
    assert_eq!(
        world.goal(),
        Some((TimeName::Iftar, on(day(2, 10), times.maghrib - 120)))
    );
    let said = heard(&world, 24 * 60);
    assert_eq!(
        said,
        [(hm(times.maghrib - 9 * 60), "Waktunya buka puasa".to_owned())]
    );
    // 22:30 in Jakarta is another day of fasting there.
    world.until(day(2, 11), 1350);
    let tomorrow = times_of(day(2, 12)).imsak;
    assert_eq!(
        world.goal(),
        Some((TimeName::Imsak, on(day(2, 12), tomorrow - 120)))
    );
}

#[test]
fn a_day_without_official_times_is_an_estimate_and_without_any_is_not_guessed() {
    let world = world(at(2027, 2, 10, 5, 0));
    world.source.answers(|_, _| Err(SourceError::Offline));
    let prefs = PrayerPrefs {
        iftar: true,
        ..PrayerPrefs::default()
    };
    world.choose("Kota Jakarta", prefs);
    world.services.ramadan_set("2027-02-08", None).unwrap();
    assert_eq!(world.goal(), None);
    world.put("Kota Jakarta", "2026-02", |times| times);
    let goal = world.state().fast.unwrap();
    assert!(goal.estimate);
    let maghrib = times_of(date(2026, 2, 10).unwrap()).maghrib + 1;
    assert_eq!(stamp(goal.at), on(day(2, 10), maghrib));
    world.until(day(2, 10), maghrib);
    let said = world.services.prayer_fire_due().unwrap();
    let (_, detail) = remind::words("id", &said[0].notice, &said[0].place, None);
    assert!(detail.ends_with("perkiraan"), "{detail}");
}

#[test]
fn a_question_about_a_prayer_keeps_away_from_the_messages_of_a_fast() {
    // Ashar is asked about 30 minutes before Maghrib, and an answer to it is not needed when the fast is broken.
    let prefs = PrayerPrefs {
        iftar: true,
        imsak_minutes: 10,
        ask: vec![Prayer::Ashar, Prayer::Isya],
        ask_minutes: 15,
        isya_until: 150,
        ..PrayerPrefs::default()
    };
    let world = jakarta(2, 8, 12, prefs);
    world.services.ramadan_set("2027-02-08", None).unwrap();
    let maghrib = times_of(day(2, 8)).maghrib;
    let asked = questions(&world, 13 * 60);
    assert_eq!(
        asked[0],
        (in_utc(maghrib - 15), "Sudah sholat Ashar?".to_owned())
    );
}

#[test]
fn on_a_friday_it_is_jumat_everywhere_and_the_switch_takes_it_back() {
    use crate::domain::now::NowKind;
    let all = PrayerPrefs {
        remind: vec![Prayer::Dzuhur],
        ask: vec![Prayer::Dzuhur],
        meetings: vec![Prayer::Dzuhur],
        ..PrayerPrefs::default()
    };
    // Friday 12 February 2027.
    let world = jakarta(2, 11, 20, all.clone());
    world.services.calendar_enabled_set(true).unwrap();
    assert!(!world.state().jumat, "Thursday");
    let dzuhur = times_of(day(2, 12)).dzuhur;
    let start = place::PrayerZone::Wib.instant_of(day::wall(day(2, 12), dzuhur - 20));
    let over = RawEvent {
        start_ms: start,
        end_ms: start + 60 * 60_000,
        ..meeting("a", 0, 0, 1)
    };
    let names = || {
        let shown = world
            .services
            .calendar_shown(std::slice::from_ref(&over), start)
            .unwrap();
        let rows = world.services.now_list(9).unwrap().rows;
        let row = rows
            .into_iter()
            .find(|row| row.kind == NowKind::Prayer)
            .unwrap();
        assert_eq!(row.id, "dzuhur", "the prayer stays the one that was chosen");
        (shown[0].prayers[0].name, row.title)
    };
    world.until(day(2, 12), dzuhur - 5);
    let state = world.state();
    assert!(state.jumat);
    assert_eq!(state.next.unwrap().name, TimeName::Jumat);
    assert_eq!(names(), (TimeName::Jumat, "jumat".to_owned()));
    let prefs = PrayerPrefs {
        jumat: false,
        ..all
    };
    world.choose("Kota Jakarta", prefs.clone());
    assert!(!world.state().jumat);
    assert_eq!(names(), (TimeName::Dzuhur, "dzuhur".to_owned()));
    world.choose(
        "Kota Jakarta",
        PrayerPrefs {
            jumat: true,
            ..prefs
        },
    );
    world.until(day(2, 12), dzuhur + 5);
    assert_eq!(world.state().ask.unwrap().name, TimeName::Jumat);
    world.services.prayer_mark(Prayer::Dzuhur, true).unwrap();
    assert!(world.state().prayed);
}
