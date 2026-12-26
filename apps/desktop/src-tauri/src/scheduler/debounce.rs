//! Runs a job once things have gone quiet: one thread, no polling. Every `poke` restarts the quiet period;
//! when it passes with no further poke the job runs once. A job that says it is not finished is run again
//! after a pause, until it is (or a new poke starts the quiet period over).
//!
//! Used to keep shared links in sync: a burst of saves makes one update (D-089), and links of findings are looked after
//! (D-162).

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

/// What the job says when it returns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Next {
    /// Nothing is left to do until the next poke.
    Done,
    /// Something is waiting (a minute not yet over, no connection): run again after the pause.
    Again,
    /// Something may be due by then: run again after this long, without a poke.
    After(Duration),
}

pub struct Debouncer {
    pokes: Sender<()>,
}

impl Debouncer {
    /// Starts the thread. `quiet` is how long without a poke before the job runs; `pause` is the wait before
    /// running it again when it returned `Next::Again`.
    pub fn start<F>(name: &str, quiet: Duration, pause: Duration, job: F) -> Self
    where
        F: Fn() -> Next + Send + 'static,
    {
        let (pokes, inbox) = mpsc::channel::<()>();
        let spawned = thread::Builder::new().name(name.into()).spawn(move || {
            drive(
                |wait| match wait {
                    Some(wait) => inbox.recv_timeout(wait),
                    None => inbox.recv().map_err(|_| RecvTimeoutError::Disconnected),
                },
                quiet,
                pause,
                job,
            );
        });
        if let Err(error) = spawned {
            eprintln!("could not start the {name} thread: {error}");
        }
        Self { pokes }
    }

    /// Something changed: run the job after things have been quiet for a while.
    pub fn poke(&self) {
        let _ = self.pokes.send(());
    }
}

/// The loop of the thread. `next` waits for a poke, for as long as it takes (`None`) or up to a time; it is apart so the
/// tests can say what happens without depending on how fast the machine is.
fn drive(
    mut next: impl FnMut(Option<Duration>) -> Result<(), RecvTimeoutError>,
    quiet: Duration,
    pause: Duration,
    job: impl Fn() -> Next,
) {
    // Sleeps until the first poke; ends when the sender is dropped (the app is closing).
    while next(None).is_ok() {
        let mut wait = quiet;
        loop {
            match next(Some(wait)) {
                // More activity: the quiet period starts over.
                Ok(()) => wait = quiet,
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => match job() {
                    Next::Done => break,
                    Next::Again => wait = pause,
                    Next::After(time) => wait = time,
                },
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use super::*;

    const QUIET: Duration = Duration::from_millis(60);
    const PAUSE: Duration = Duration::from_millis(40);
    const POKE: Result<(), RecvTimeoutError> = Ok(());
    const TIME_IS_UP: Result<(), RecvTimeoutError> = Err(RecvTimeoutError::Timeout);

    #[derive(Debug, PartialEq)]
    enum Step {
        Wait(Option<Duration>),
        Job,
    }
    use Step::{Job, Wait};

    /// Plays `events`, then closes. The job says `Again` for its first `again` runs.
    fn play(events: &[Result<(), RecvTimeoutError>], again: usize) -> Vec<Step> {
        let steps = RefCell::new(Vec::new());
        let runs = Cell::new(0);
        let mut events = events.iter().copied();
        drive(
            |wait| {
                steps.borrow_mut().push(Wait(wait));
                events.next().unwrap_or(Err(RecvTimeoutError::Disconnected))
            },
            QUIET,
            PAUSE,
            || {
                steps.borrow_mut().push(Job);
                runs.set(runs.get() + 1);
                if runs.get() <= again {
                    Next::Again
                } else {
                    Next::Done
                }
            },
        );
        steps.into_inner()
    }

    #[test]
    fn a_burst_of_pokes_runs_the_job_once_and_nothing_runs_without_a_poke() {
        // Without a poke it only waits, with no time limit.
        assert_eq!(play(&[], 0), [Wait(None)]);
        // Each poke starts the quiet period over; after the job it waits for a poke again.
        assert_eq!(
            play(&[POKE, POKE, POKE, TIME_IS_UP, POKE, TIME_IS_UP], 0),
            [
                Wait(None),
                Wait(Some(QUIET)),
                Wait(Some(QUIET)),
                Wait(Some(QUIET)),
                Job,
                Wait(None),
                Wait(Some(QUIET)),
                Job,
                Wait(None),
            ]
        );
    }

    #[test]
    fn a_job_that_is_not_finished_runs_again_until_it_is() {
        assert_eq!(
            play(&[POKE, TIME_IS_UP, TIME_IS_UP, TIME_IS_UP], 2),
            [
                Wait(None),
                Wait(Some(QUIET)),
                Job,
                Wait(Some(PAUSE)),
                Job,
                Wait(Some(PAUSE)),
                Job,
                Wait(None),
            ]
        );
        // A poke during the pause: the quiet period, not the pause.
        assert_eq!(
            play(&[POKE, TIME_IS_UP, POKE], 1),
            [
                Wait(None),
                Wait(Some(QUIET)),
                Job,
                Wait(Some(PAUSE)),
                Wait(Some(QUIET)),
            ]
        );
    }

    #[test]
    fn a_job_can_ask_to_run_later_without_a_poke() {
        let later = Duration::from_secs(6 * 60 * 60);
        let waits = RefCell::new(Vec::new());
        let mut events = [POKE, TIME_IS_UP, TIME_IS_UP].into_iter();
        drive(
            |wait| {
                waits.borrow_mut().push(wait);
                events.next().unwrap_or(Err(RecvTimeoutError::Disconnected))
            },
            QUIET,
            PAUSE,
            || Next::After(later),
        );
        assert_eq!(
            waits.into_inner(),
            [None, Some(QUIET), Some(later), Some(later)]
        );
    }

    #[test]
    fn closing_during_the_quiet_period_ends_without_the_job() {
        assert_eq!(play(&[POKE], 0), [Wait(None), Wait(Some(QUIET))]);
    }

    #[test]
    fn the_real_thread_runs_the_job_after_a_poke_and_ends_when_dropped() {
        let (ran, runs) = mpsc::channel();
        let debouncer = Debouncer::start("test", QUIET, PAUSE, move || {
            let _ = ran.send(());
            Next::Done
        });
        let long = Duration::from_secs(30);
        debouncer.poke();
        assert_eq!(runs.recv_timeout(long), Ok(()));
        debouncer.poke();
        assert_eq!(runs.recv_timeout(long), Ok(()));
        // The thread owns the job, so its end closes the channel.
        drop(debouncer);
        assert_eq!(runs.recv_timeout(long), Err(RecvTimeoutError::Disconnected));
    }
}
