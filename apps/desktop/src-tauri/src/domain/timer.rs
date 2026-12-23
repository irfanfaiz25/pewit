//! The island's timer (D-138): a countdown, a stopwatch or a Pomodoro, one at a time.
//!
//! Pure rules only. A timer is a few wall-clock facts (how long it had run when it was last paused
//! and, while it runs, when it was resumed), so nothing has to tick: sleep, a restart and a closed
//! panel change nothing. The service keeps it, the scheduler notices its end.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const MINUTE_MS: i64 = 60_000;
/// The longest countdown that can be asked for (a day).
pub const MAX_MINUTES: u32 = 24 * 60;
/// A Pomodoro: a focus, a short break, and a long break after every fourth focus.
pub const FOCUS_MINUTES: u32 = 25;
pub const SHORT_BREAK_MINUTES: u32 = 5;
pub const LONG_BREAK_MINUTES: u32 = 15;
pub const ROUNDS_PER_LONG_BREAK: u32 = 4;
/// Longest title kept from a todo.
const MAX_TITLE: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TimerKind {
    Countdown,
    Stopwatch,
    Pomodoro,
}

/// The half of a Pomodoro that is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TimerPhase {
    Focus,
    Break,
}

/// The todo a timer was started on. The title is a copy, so it still reads if the todo is gone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TimerTodo {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Timer {
    pub kind: TimerKind,
    pub phase: TimerPhase,
    /// How long it lasts; none for a stopwatch, which only counts up.
    #[ts(type = "number | null")]
    pub duration_ms: Option<i64>,
    /// Time run before the current stretch.
    #[ts(type = "number")]
    pub banked_ms: i64,
    /// When the current stretch began (ms since the epoch); none while paused or ended.
    #[ts(type = "number | null")]
    pub running_since: Option<i64>,
    /// The countdown reached its end (and the person has been told, or is being told).
    pub ended: bool,
    /// The Pomodoro focus this is, or follows: 1, 2, 3...
    pub round: u32,
    pub todo: Option<TimerTodo>,
}

/// What the person asks of the timer.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "do", rename_all = "snake_case")]
#[ts(export)]
pub enum TimerAction {
    /// Replaces whatever timer there was. `minutes` is for a countdown only.
    Start {
        kind: TimerKind,
        minutes: Option<u32>,
        todo: Option<TimerTodo>,
    },
    Pause,
    Resume,
    /// More time on a countdown or a Pomodoro phase, also after it ended.
    Extend {
        minutes: u32,
    },
    /// A Pomodoro goes to its other half (the break, or the next focus) and runs.
    Next,
    Stop,
}

/// Why an action was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    /// A length of zero, or longer than a day.
    Length,
    /// There is no timer, or this one cannot do that (pausing an ended one, say).
    NotNow,
}

impl Timer {
    fn fresh(kind: TimerKind, minutes: Option<u32>, now: i64) -> Self {
        Self {
            kind,
            phase: TimerPhase::Focus,
            duration_ms: minutes.map(|m| i64::from(m) * MINUTE_MS),
            banked_ms: 0,
            running_since: Some(now),
            ended: false,
            round: 1,
            todo: None,
        }
    }

    /// Time run so far, never negative (the clock may have been set back) and never past the end.
    pub fn elapsed_ms(&self, now: i64) -> i64 {
        let stretch = self
            .running_since
            .map_or(0, |since| now.saturating_sub(since).max(0));
        let total = self.banked_ms.saturating_add(stretch);
        self.duration_ms.map_or(total, |length| total.min(length))
    }

    /// When a running countdown ends.
    pub fn ends_at(&self) -> Option<i64> {
        let left = self.duration_ms?.saturating_sub(self.banked_ms);
        self.running_since
            .map(|since| since.saturating_add(left.max(0)))
    }

    /// Ends a countdown whose time is up. Returns true only the one time it happens.
    pub fn end_if_due(&mut self, now: i64) -> bool {
        if self.ends_at().is_none_or(|at| at > now) {
            return false;
        }
        self.banked_ms = self.duration_ms.unwrap_or(self.banked_ms);
        self.running_since = None;
        self.ended = true;
        true
    }
}

fn length(minutes: u32) -> Result<u32, Refused> {
    if (1..=MAX_MINUTES).contains(&minutes) {
        Ok(minutes)
    } else {
        Err(Refused::Length)
    }
}

/// The break after the focus numbered `round`.
fn break_minutes(round: u32) -> u32 {
    if round.is_multiple_of(ROUNDS_PER_LONG_BREAK) {
        LONG_BREAK_MINUTES
    } else {
        SHORT_BREAK_MINUTES
    }
}

fn tidy(todo: TimerTodo) -> TimerTodo {
    TimerTodo {
        title: todo.title.chars().take(MAX_TITLE).collect(),
        ..todo
    }
}

/// The timer after `action`; `None` when there is none any more.
pub fn apply(
    current: Option<Timer>,
    action: TimerAction,
    now: i64,
) -> Result<Option<Timer>, Refused> {
    match action {
        TimerAction::Start {
            kind,
            minutes,
            todo,
        } => {
            let minutes = match kind {
                TimerKind::Countdown => Some(length(minutes.ok_or(Refused::Length)?)?),
                TimerKind::Stopwatch => None,
                TimerKind::Pomodoro => Some(FOCUS_MINUTES),
            };
            let mut timer = Timer::fresh(kind, minutes, now);
            timer.todo = todo.map(tidy);
            Ok(Some(timer))
        }
        TimerAction::Stop => Ok(None),
        TimerAction::Pause => {
            let mut timer = current.ok_or(Refused::NotNow)?;
            // Past its end but not yet noticed: it is over, not paused.
            if timer.ended || timer.ends_at().is_some_and(|at| at <= now) {
                return Err(Refused::NotNow);
            }
            timer.banked_ms = timer.elapsed_ms(now);
            timer.running_since = None;
            Ok(Some(timer))
        }
        TimerAction::Resume => {
            let mut timer = current.ok_or(Refused::NotNow)?;
            if timer.ended {
                return Err(Refused::NotNow);
            }
            timer.running_since.get_or_insert(now);
            Ok(Some(timer))
        }
        TimerAction::Extend { minutes } => {
            let mut timer = current.ok_or(Refused::NotNow)?;
            let duration = timer.duration_ms.ok_or(Refused::NotNow)?;
            let more = i64::from(length(minutes)?) * MINUTE_MS;
            timer.duration_ms = Some(
                duration
                    .saturating_add(more)
                    .min(i64::from(MAX_MINUTES) * MINUTE_MS),
            );
            if timer.ended {
                timer.ended = false;
                timer.running_since = Some(now);
            }
            Ok(Some(timer))
        }
        TimerAction::Next => {
            let timer = current.ok_or(Refused::NotNow)?;
            if timer.kind != TimerKind::Pomodoro {
                return Err(Refused::NotNow);
            }
            let (phase, round, minutes) = match timer.phase {
                TimerPhase::Focus => (TimerPhase::Break, timer.round, break_minutes(timer.round)),
                TimerPhase::Break => (
                    TimerPhase::Focus,
                    timer.round.saturating_add(1),
                    FOCUS_MINUTES,
                ),
            };
            let mut next = Timer::fresh(TimerKind::Pomodoro, Some(minutes), now);
            next.phase = phase;
            next.round = round;
            next.todo = timer.todo;
            Ok(Some(next))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_000_000_000;

    fn start(kind: TimerKind, minutes: Option<u32>) -> Timer {
        apply(
            None,
            TimerAction::Start {
                kind,
                minutes,
                todo: None,
            },
            T0,
        )
        .unwrap()
        .unwrap()
    }

    fn then(timer: &Timer, action: TimerAction, at: i64) -> Timer {
        apply(Some(timer.clone()), action, at).unwrap().unwrap()
    }

    #[test]
    fn a_countdown_needs_a_length_within_a_day() {
        for minutes in [None, Some(0), Some(MAX_MINUTES + 1)] {
            let action = TimerAction::Start {
                kind: TimerKind::Countdown,
                minutes,
                todo: None,
            };
            assert_eq!(apply(None, action, T0), Err(Refused::Length));
        }
        assert_eq!(
            start(TimerKind::Countdown, Some(1)).ends_at(),
            Some(T0 + MINUTE_MS)
        );
    }

    #[test]
    fn a_pause_stops_the_clock_and_a_resume_keeps_what_was_left() {
        let timer = start(TimerKind::Countdown, Some(10));
        let paused = then(&timer, TimerAction::Pause, T0 + 4 * MINUTE_MS);
        assert_eq!(paused.elapsed_ms(T0 + 60 * MINUTE_MS), 4 * MINUTE_MS);
        assert_eq!(paused.ends_at(), None);
        let resumed = then(&paused, TimerAction::Resume, T0 + 60 * MINUTE_MS);
        assert_eq!(resumed.ends_at(), Some(T0 + 66 * MINUTE_MS));
        // Resuming a running timer changes nothing.
        assert_eq!(
            then(&resumed, TimerAction::Resume, T0 + 61 * MINUTE_MS),
            resumed
        );
    }

    #[test]
    fn the_end_happens_once_and_time_never_goes_past_it() {
        let mut timer = start(TimerKind::Countdown, Some(5));
        assert!(!timer.end_if_due(T0 + 5 * MINUTE_MS - 1));
        assert!(timer.end_if_due(T0 + 900 * MINUTE_MS), "slept through it");
        assert!(timer.ended);
        assert_eq!(timer.elapsed_ms(T0 + 900 * MINUTE_MS), 5 * MINUTE_MS);
        assert!(!timer.end_if_due(T0 + 901 * MINUTE_MS));
        for action in [TimerAction::Pause, TimerAction::Resume] {
            assert_eq!(apply(Some(timer.clone()), action, T0), Err(Refused::NotNow));
        }
    }

    #[test]
    fn pausing_after_the_end_but_before_it_was_noticed_is_refused() {
        let timer = start(TimerKind::Countdown, Some(5));
        assert_eq!(
            apply(Some(timer), TimerAction::Pause, T0 + 6 * MINUTE_MS),
            Err(Refused::NotNow)
        );
    }

    #[test]
    fn more_time_restarts_an_ended_countdown() {
        let mut timer = start(TimerKind::Countdown, Some(5));
        timer.end_if_due(T0 + 5 * MINUTE_MS);
        let more = then(
            &timer,
            TimerAction::Extend { minutes: 1 },
            T0 + 20 * MINUTE_MS,
        );
        assert!(!more.ended);
        assert_eq!(more.ends_at(), Some(T0 + 21 * MINUTE_MS));
    }

    #[test]
    fn a_stopwatch_counts_up_and_has_no_end() {
        let mut watch = start(TimerKind::Stopwatch, Some(5));
        assert_eq!(watch.duration_ms, None);
        assert!(!watch.end_if_due(i64::MAX));
        assert_eq!(watch.elapsed_ms(T0 + 90_000), 90_000);
        assert_eq!(watch.elapsed_ms(T0 - 90_000), 0, "the clock was set back");
        assert_eq!(
            apply(Some(watch), TimerAction::Extend { minutes: 1 }, T0),
            Err(Refused::NotNow)
        );
    }

    #[test]
    fn a_pomodoro_alternates_and_rests_longer_after_every_fourth_focus() {
        let mut timer = start(TimerKind::Pomodoro, None);
        let mut breaks = Vec::new();
        for round in 1..=4 {
            assert_eq!((timer.phase, timer.round), (TimerPhase::Focus, round));
            timer = then(&timer, TimerAction::Next, T0);
            assert_eq!((timer.phase, timer.round), (TimerPhase::Break, round));
            breaks.push(timer.duration_ms.unwrap() / MINUTE_MS);
            timer = then(&timer, TimerAction::Next, T0);
        }
        assert_eq!(breaks, [5, 5, 5, 15]);
    }

    #[test]
    fn the_todo_stays_with_the_pomodoro_and_a_long_title_is_cut() {
        let todo = TimerTodo {
            id: "t".into(),
            title: "é".repeat(500),
        };
        let started = apply(
            None,
            TimerAction::Start {
                kind: TimerKind::Pomodoro,
                minutes: None,
                todo: Some(todo),
            },
            T0,
        )
        .unwrap()
        .unwrap();
        let after = then(&started, TimerAction::Next, T0);
        assert_eq!(after.todo.unwrap().title.chars().count(), MAX_TITLE);
    }

    #[test]
    fn stop_is_always_allowed_and_the_rest_needs_a_timer() {
        assert_eq!(apply(None, TimerAction::Stop, T0), Ok(None));
        for action in [TimerAction::Pause, TimerAction::Resume, TimerAction::Next] {
            assert_eq!(apply(None, action, T0), Err(Refused::NotNow));
        }
    }
}
