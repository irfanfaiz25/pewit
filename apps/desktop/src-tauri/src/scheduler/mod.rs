//! The reminder scheduler: one thread that fires reminders when they are due.
//!
//! It never trusts a long sleep. A timer that runs while the Mac sleeps stops with it, and the
//! clock or the time zone can change under it, so the thread wakes at least every `ACTIVE_TICK`
//! while a reminder is waiting, asks the database what is due *now* and fires that. A reminder is
//! therefore at most about half a minute late after a wake, and exact otherwise. Changes made in
//! the app wake it at once (`Scheduler::poke`).
//!
//! What "due" means (wall-clock time in the current zone, snoozes, one notification per
//! occurrence) is decided by `Services::reminders_fire_due`; this module only decides when to ask
//! and hands what fired to a `Notifier`. Check-ins, the timer, prayer times (`Services::prayer_fire_due`)
//! and the end of a quiet testing session share the thread.

pub mod debounce;

use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use crate::domain::checkin::Checkin;
use crate::domain::civil::Date;
use crate::domain::clock::Clock;
use crate::domain::error::AppError;
use crate::domain::model::FiredReminder;
use crate::domain::timer::Timer;
use crate::services::{PrayerMeeting, PrayerNotice, PrayerQuestion, Services};

/// How often to look while a reminder is waiting: bounds how late a reminder can be after the Mac
/// wakes up or the clock or time zone changes.
const ACTIVE_TICK: Duration = Duration::from_secs(30);
/// How often to look when nothing is waiting (a restored todo can bring a reminder back).
const IDLE_TICK: Duration = Duration::from_secs(300);
/// Never spin: a reminder that is due but could not be fired is retried after this.
const MIN_WAIT: Duration = Duration::from_millis(250);

/// Tells the user that reminders fired.
pub trait Notifier: Send + Sync {
    fn deliver(&self, fired: &[FiredReminder]);

    /// Check-in drafts that just became due. Nothing to do by default.
    fn checkins_ready(&self, _made: &[Checkin]) {}

    /// The island's timer reached its end. Nothing to do by default.
    fn timer_ended(&self, _timer: &Timer) {}

    /// A prayer is near or has begun. Nothing to do by default.
    fn prayers_near(&self, _notices: &[PrayerNotice]) {}

    /// The time of a prayer ends soon and it was not marked (D-177). Nothing to do by default.
    fn prayer_asked(&self, _question: &PrayerQuestion) {}

    /// A meeting that starts soon falls over a prayer (D-178). Nothing to do by default.
    fn prayer_in_meeting(&self, _meeting: &PrayerMeeting) {}

    /// Ramadan is near and nobody said yet whether it begins on this day (D-205). Nothing to do by default.
    fn ramadan_asked(&self, _first: Date) {}

    /// Whether the card of a finding is open: a testing session does not end meanwhile (D-190).
    fn finding_open(&self) -> bool {
        false
    }

    /// A testing session ended by itself. Nothing to do by default.
    fn testing_ended(&self) {}
}

/// How long to sleep before looking again.
pub fn wait_for(next_due: Option<i64>, now_ms: i64) -> Duration {
    match next_due {
        None => IDLE_TICK,
        Some(due) => {
            let until = u64::try_from(due.saturating_sub(now_ms)).unwrap_or(0);
            Duration::from_millis(until).clamp(MIN_WAIT, ACTIVE_TICK)
        }
    }
}

/// Fires what is due, hands it to the notifier, and returns how long to sleep. A failure is
/// logged and retried on the next tick; it never stops the scheduler.
pub fn run_once(services: &Services, clock: &dyn Clock, notifier: &dyn Notifier) -> Duration {
    match services.reminders_fire_due() {
        Ok(fired) if !fired.is_empty() => notifier.deliver(&fired),
        Ok(_) => {}
        Err(error) => {
            eprintln!("could not fire reminders: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.checkins_fire_due() {
        Ok(made) if !made.is_empty() => notifier.checkins_ready(&made),
        Ok(_) => {}
        Err(error) => {
            eprintln!("could not make the check-ins: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.timer_fire_due() {
        Ok(Some(timer)) => notifier.timer_ended(&timer),
        Ok(None) => {}
        Err(error) => {
            eprintln!("could not end the timer: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.prayer_fire_due() {
        Ok(notices) if !notices.is_empty() => notifier.prayers_near(&notices),
        Ok(_) => {}
        Err(error) => {
            eprintln!("could not look at the prayer times: {error}");
            return ACTIVE_TICK;
        }
    }
    // After the reminders, since a question keeps away from them.
    match services.prayer_ask_due() {
        Ok(Some(question)) => notifier.prayer_asked(&question),
        Ok(None) => {}
        Err(error) => {
            eprintln!("could not look at the questions about prayers: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.prayer_meetings_due() {
        Ok(meetings) => meetings
            .iter()
            .for_each(|meeting| notifier.prayer_in_meeting(meeting)),
        Err(error) => {
            eprintln!("could not look for meetings over a prayer: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.ramadan_ask_due() {
        Ok(Some(first)) => notifier.ramadan_asked(first),
        Ok(None) => {}
        Err(error) => {
            eprintln!("could not look at the question about Ramadan: {error}");
            return ACTIVE_TICK;
        }
    }
    match services.testing_fire_due(notifier.finding_open()) {
        Ok(true) => notifier.testing_ended(),
        Ok(false) => {}
        Err(error) => {
            eprintln!("could not look at the testing session: {error}");
            return ACTIVE_TICK;
        }
    }
    match next_due(services) {
        Ok(next) => wait_for(next, clock.now_ms()),
        Err(error) => {
            eprintln!("could not read what is due next: {error}");
            ACTIVE_TICK
        }
    }
}

/// The first of everything that is waiting.
fn next_due(services: &Services) -> Result<Option<i64>, AppError> {
    let waiting = [
        services.reminders_next_due()?,
        services.checkins_next_due()?,
        services.timer_ends_at()?,
        services.prayer_next_due()?,
        services.prayer_ask_next()?,
        services.prayer_meetings_next(),
        services.ramadan_ask_next()?,
        services.testing_next_due()?,
    ];
    Ok(waiting.into_iter().flatten().min())
}

/// Runs until the `Scheduler` that owns the other end of `wake` is dropped.
fn run_loop(wake: &Receiver<()>, services: &Services, clock: &dyn Clock, notifier: &dyn Notifier) {
    loop {
        let wait = run_once(services, clock, notifier);
        match wake.recv_timeout(wait) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// The handle to the scheduler thread. Managed by Tauri; dropping it stops the thread.
pub struct Scheduler {
    wake: Sender<()>,
}

impl Scheduler {
    /// Look again now: something changed that may move the next reminder.
    pub fn poke(&self) {
        let _ = self.wake.send(());
    }
}

pub fn start(
    services: Arc<Services>,
    clock: Arc<dyn Clock>,
    notifier: Arc<dyn Notifier>,
) -> Scheduler {
    let (wake, receiver) = mpsc::channel();
    let spawned = thread::Builder::new()
        .name("pewit-reminders".into())
        .spawn(move || run_loop(&receiver, &services, clock.as_ref(), notifier.as_ref()));
    if let Err(error) = spawned {
        eprintln!("could not start the reminder scheduler: {error}");
    }
    Scheduler { wake }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use crate::domain::civil::minutes;

    use super::*;
    use crate::domain::model::{NewReminder, RepeatKind};
    use crate::services::testing::fixture;

    #[derive(Default)]
    struct Recorder(Mutex<Vec<String>>);

    impl Notifier for Recorder {
        fn deliver(&self, fired: &[FiredReminder]) {
            let mut seen = self.0.lock().unwrap();
            seen.extend(fired.iter().map(|f| f.reminder.title.clone()));
        }

        fn checkins_ready(&self, made: &[Checkin]) {
            let mut seen = self.0.lock().unwrap();
            seen.extend(made.iter().map(|c| format!("checkin:{}", c.template_name)));
        }

        fn timer_ended(&self, timer: &Timer) {
            let mut seen = self.0.lock().unwrap();
            seen.push(format!("timer:{:?}", timer.phase));
        }

        fn testing_ended(&self) {
            self.0.lock().unwrap().push("testing".into());
        }
    }

    impl Recorder {
        fn titles(&self) -> Vec<String> {
            self.0.lock().unwrap().clone()
        }
    }

    fn reminder(title: &str, date: &str, time: &str) -> NewReminder {
        NewReminder {
            target: None,
            title: Some(title.into()),
            date: date.into(),
            time: time.into(),
            repeat: RepeatKind::None,
            repeat_days: 0,
        }
    }

    #[test]
    fn the_wait_is_until_the_next_reminder_but_never_long_nor_zero() {
        let now = 1_000_000;
        assert_eq!(wait_for(None, now), IDLE_TICK);
        assert_eq!(wait_for(Some(now + 10_000), now), Duration::from_secs(10));
        assert_eq!(
            wait_for(Some(now + 3_600_000), now),
            ACTIVE_TICK,
            "a long way off: still look every tick, the Mac may sleep"
        );
        assert_eq!(wait_for(Some(now), now), MIN_WAIT);
        assert_eq!(
            wait_for(Some(now - 5_000), now),
            MIN_WAIT,
            "overdue: do not spin"
        );
        assert_eq!(wait_for(Some(i64::MIN), i64::MAX), MIN_WAIT, "no overflow");
    }

    #[test]
    fn a_countdown_is_announced_once_when_it_ends() {
        use crate::domain::timer::{TimerAction, TimerKind};
        let (services, clock) = fixture();
        let recorder = Recorder::default();
        services
            .timer_act(TimerAction::Start {
                kind: TimerKind::Countdown,
                minutes: Some(1),
                todo: None,
            })
            .unwrap();
        assert_eq!(run_once(&services, clock.as_ref(), &recorder), ACTIVE_TICK);
        assert!(recorder.titles().is_empty());
        clock.advance(minutes(1));
        run_once(&services, clock.as_ref(), &recorder);
        run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(recorder.titles(), ["timer:Focus"]);
    }

    #[test]
    fn a_due_checkin_is_announced_once_and_wakes_the_scheduler_in_time() {
        use crate::domain::checkin::{Format, NewTemplate, Section};
        let (services, clock) = fixture();
        let recorder = Recorder::default();
        services
            .checkin_templates_create(NewTemplate {
                name: "Standup".into(),
                days: 0b0001111,
                time: "09:00".into(),
                space_ids: vec![],
                sections: vec![Section::Done],
                format: Format::Text,
            })
            .unwrap();
        // Wednesday 10:00: nothing yet, and the wait is bounded by the tick, not the idle one.
        assert_eq!(run_once(&services, clock.as_ref(), &recorder), ACTIVE_TICK);
        clock.advance(crate::domain::civil::hours(23));
        run_once(&services, clock.as_ref(), &recorder);
        run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(recorder.titles(), ["checkin:Standup"], "announced once");
    }

    #[test]
    fn a_due_reminder_is_delivered_once_and_the_wait_follows_the_next_one() {
        let (services, clock) = fixture();
        let recorder = Recorder::default();
        // The fixture clock reads Wednesday 16 December 2026, 10:00.
        services
            .reminders_create(reminder("a", "2026-12-16", "09:00"))
            .unwrap();
        services
            .reminders_create(reminder("b", "2026-12-16", "10:00"))
            .unwrap();
        services
            .reminders_create(reminder("c", "2026-12-16", "10:00"))
            .unwrap();
        let wait = run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(
            recorder.titles().len(),
            3,
            "everything due fires in one pass"
        );
        assert_eq!(wait, IDLE_TICK, "nothing is waiting any more");
        assert_eq!(run_once(&services, clock.as_ref(), &recorder), IDLE_TICK);
        assert_eq!(recorder.titles().len(), 3, "nothing is delivered twice");

        services
            .reminders_create(reminder("d", "2026-12-16", "10:00"))
            .unwrap();
        services
            .reminders_create(reminder("later", "2026-12-16", "10:10"))
            .unwrap();
        let wait = run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(recorder.titles().last().map(String::as_str), Some("d"));
        assert_eq!(wait, ACTIVE_TICK, "ten minutes off is capped at one tick");
        clock.advance(minutes(10));
        run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(recorder.titles().last().map(String::as_str), Some("later"));
    }

    #[test]
    fn a_quiet_testing_session_ends_once() {
        let (services, clock) = fixture();
        let spaces = services.ensure_default_spaces("en").unwrap();
        services.testing_start(spaces[0].id.clone(), None).unwrap();
        services
            .findings_draft(None, crate::domain::findings::page::Seen::default(), None)
            .unwrap();
        let notifier = Recorder::default();
        assert_eq!(run_once(&services, &*clock, &notifier), ACTIVE_TICK);
        clock.advance(minutes(4 * 60));
        run_once(&services, &*clock, &notifier);
        assert_eq!(run_once(&services, &*clock, &notifier), IDLE_TICK);
        assert_eq!(notifier.titles(), ["testing"]);
    }

    #[test]
    fn the_thread_delivers_wakes_on_a_poke_and_stops_when_dropped() {
        let (services, clock) = fixture();
        let services = Arc::new(services);
        let (sender, delivered) = mpsc::channel();

        struct Forward(Mutex<Sender<String>>);
        impl Notifier for Forward {
            fn deliver(&self, fired: &[FiredReminder]) {
                for item in fired {
                    let _ = self.0.lock().unwrap().send(item.reminder.title.clone());
                }
            }
        }

        let scheduler = start(
            Arc::clone(&services),
            clock.clone(),
            Arc::new(Forward(Mutex::new(sender))),
        );
        // The thread is idle (nothing waiting, a five-minute sleep) until it is poked.
        services
            .reminders_create(reminder("call", "2026-12-16", "10:00"))
            .unwrap();
        scheduler.poke();
        assert_eq!(
            delivered.recv_timeout(Duration::from_secs(5)).unwrap(),
            "call"
        );

        drop(scheduler);
        // The thread ends: its sender to us is the last one, so the channel closes.
        assert_eq!(
            delivered.recv_timeout(Duration::from_secs(5)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );
    }
}
