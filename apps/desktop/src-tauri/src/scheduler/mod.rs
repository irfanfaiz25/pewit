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
//! and hands what fired to a `Notifier`.

use std::sync::Arc;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use crate::domain::clock::Clock;
use crate::domain::model::FiredReminder;
use crate::services::Services;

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
    match services.reminders_next_due() {
        Ok(next_due) => wait_for(next_due, clock.now_ms()),
        Err(error) => {
            eprintln!("could not read the next reminder: {error}");
            ACTIVE_TICK
        }
    }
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

    use chrono::Duration as Span;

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
        clock.advance(Span::minutes(10));
        run_once(&services, clock.as_ref(), &recorder);
        assert_eq!(recorder.titles().last().map(String::as_str), Some("later"));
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
