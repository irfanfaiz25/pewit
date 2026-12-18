//! Runs a job once things have gone quiet: one thread, no polling. Every `poke` restarts the quiet period;
//! when it passes with no further poke the job runs once. A job that says it is not finished is run again
//! after a pause, until it is (or a new poke starts the quiet period over).
//!
//! Used to keep shared links in sync: a burst of saves makes one update (D-089).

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
}

pub struct Debouncer {
    pokes: Sender<()>,
}

impl Debouncer {
    /// Starts the thread. `quiet` is how long without a poke before the job runs; `pause` is the wait before
    /// running it again when it returned `Next::Again`.
    pub fn start<F>(quiet: Duration, pause: Duration, job: F) -> Self
    where
        F: Fn() -> Next + Send + 'static,
    {
        let (pokes, inbox) = mpsc::channel::<()>();
        let spawned = thread::Builder::new()
            .name("share-sync".into())
            .spawn(move || {
                // Sleeps until the first poke; ends when the sender is dropped (the app is closing).
                while inbox.recv().is_ok() {
                    let mut wait = quiet;
                    loop {
                        match inbox.recv_timeout(wait) {
                            // More activity: the quiet period starts over.
                            Ok(()) => wait = quiet,
                            Err(RecvTimeoutError::Disconnected) => return,
                            Err(RecvTimeoutError::Timeout) => match job() {
                                Next::Done => break,
                                Next::Again => wait = pause,
                            },
                        }
                    }
                }
            });
        if let Err(error) = spawned {
            eprintln!("could not start the share sync thread: {error}");
        }
        Self { pokes }
    }

    /// Something changed: run the job after things have been quiet for a while.
    pub fn poke(&self) {
        let _ = self.pokes.send(());
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    const QUIET: Duration = Duration::from_millis(60);
    const PAUSE: Duration = Duration::from_millis(40);

    fn wait_for(what: impl Fn() -> bool) -> bool {
        for _ in 0..200 {
            if what() {
                return true;
            }
            thread::sleep(Duration::from_millis(10));
        }
        false
    }

    #[test]
    fn a_burst_of_pokes_runs_the_job_once_and_nothing_runs_without_a_poke() {
        let runs = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&runs);
        let debouncer = Debouncer::start(QUIET, PAUSE, move || {
            counted.fetch_add(1, Ordering::SeqCst);
            Next::Done
        });
        thread::sleep(QUIET * 3);
        assert_eq!(runs.load(Ordering::SeqCst), 0);
        for _ in 0..10 {
            debouncer.poke();
            thread::sleep(Duration::from_millis(10));
        }
        // Still inside the quiet period of the last poke.
        assert_eq!(runs.load(Ordering::SeqCst), 0);
        assert!(wait_for(|| runs.load(Ordering::SeqCst) == 1));
        thread::sleep(QUIET * 3);
        assert_eq!(runs.load(Ordering::SeqCst), 1);
        // A later poke runs it again.
        debouncer.poke();
        assert!(wait_for(|| runs.load(Ordering::SeqCst) == 2));
    }

    #[test]
    fn a_job_that_is_not_finished_runs_again_until_it_is() {
        let runs = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&runs);
        let debouncer = Debouncer::start(QUIET, PAUSE, move || {
            if counted.fetch_add(1, Ordering::SeqCst) < 2 {
                Next::Again
            } else {
                Next::Done
            }
        });
        debouncer.poke();
        assert!(wait_for(|| runs.load(Ordering::SeqCst) == 3));
        thread::sleep(QUIET * 3);
        assert_eq!(runs.load(Ordering::SeqCst), 3);
    }
}
