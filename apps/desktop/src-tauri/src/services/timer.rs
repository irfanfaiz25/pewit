//! The island's timer (D-138), kept as one JSON value in the settings so it outlives a restart.

use super::Services;
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::timer::{self, Timer, TimerAction};
use crate::store::settings as store;

const TIMER: &str = "island_timer";

/// A value that cannot be read (or "null") is no timer.
fn parse(stored: Option<&str>) -> Option<Timer> {
    stored.and_then(|text| serde_json::from_str(text).ok())
}

fn text(timer: Option<&Timer>) -> Result<String, AppError> {
    serde_json::to_string(&timer).map_err(|_| AppError::invalid(Field::Timer, Reason::Invalid))
}

impl Services {
    pub fn timer_get(&self) -> Result<Option<Timer>, AppError> {
        Ok(parse(self.settings_get(TIMER)?.as_deref()))
    }

    /// Applies what the person asked and returns the timer as it is now.
    pub fn timer_act(&self, action: TimerAction) -> Result<Option<Timer>, AppError> {
        self.write(|tx, moment, _| {
            let current = parse(store::get(tx, TIMER)?.as_deref());
            let next = timer::apply(current, action, moment.now_ms).map_err(|refused| {
                let reason = match refused {
                    timer::Refused::Length => Reason::TooLong,
                    timer::Refused::NotNow => Reason::Invalid,
                };
                AppError::invalid(Field::Timer, reason)
            })?;
            store::set(tx, TIMER, &text(next.as_ref())?)?;
            Ok(next)
        })
    }

    /// The timer that just reached its end, once; the scheduler announces it.
    pub fn timer_fire_due(&self) -> Result<Option<Timer>, AppError> {
        // Look first without a write: this runs on every tick.
        let now = self.clock.now_ms();
        if self.timer_ends_at()?.is_none_or(|at| at > now) {
            return Ok(None);
        }
        self.write(|tx, moment, _| {
            let Some(mut current) = parse(store::get(tx, TIMER)?.as_deref()) else {
                return Ok(None);
            };
            if !current.end_if_due(moment.now_ms) {
                return Ok(None);
            }
            store::set(tx, TIMER, &text(Some(&current))?)?;
            Ok(Some(current))
        })
    }

    /// When the scheduler has to look next for the timer.
    pub fn timer_ends_at(&self) -> Result<Option<i64>, AppError> {
        Ok(self.timer_get()?.and_then(|t| t.ends_at()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::minutes;
    use crate::domain::timer::TimerKind;
    use crate::services::testing::fixture;

    fn countdown(minutes: u32) -> TimerAction {
        TimerAction::Start {
            kind: TimerKind::Countdown,
            minutes: Some(minutes),
            todo: None,
        }
    }

    #[test]
    fn a_timer_is_kept_and_stop_removes_it() {
        let (services, _clock) = fixture();
        assert_eq!(services.timer_get().unwrap(), None);
        let started = services.timer_act(countdown(5)).unwrap();
        assert_eq!(services.timer_get().unwrap(), started);
        assert_eq!(services.timer_act(TimerAction::Stop).unwrap(), None);
        assert_eq!(services.timer_get().unwrap(), None);
    }

    #[test]
    fn a_refused_action_changes_nothing() {
        let (services, _clock) = fixture();
        let started = services.timer_act(countdown(5)).unwrap();
        assert_eq!(
            services.timer_act(countdown(0)),
            Err(AppError::invalid(Field::Timer, Reason::TooLong))
        );
        assert_eq!(services.timer_get().unwrap(), started);
    }

    #[test]
    fn the_end_is_fired_once_when_its_time_comes() {
        let (services, clock) = fixture();
        services.timer_act(countdown(5)).unwrap();
        assert_eq!(services.timer_fire_due().unwrap(), None);
        clock.advance(minutes(6));
        let ended = services.timer_fire_due().unwrap().unwrap();
        assert!(ended.ended);
        assert_eq!(services.timer_fire_due().unwrap(), None);
        assert_eq!(services.timer_ends_at().unwrap(), None);
    }

    #[test]
    fn a_broken_stored_value_is_no_timer() {
        let (services, _clock) = fixture();
        services.settings_set(TIMER, "{oops").unwrap();
        assert_eq!(services.timer_get().unwrap(), None);
        assert_eq!(services.timer_fire_due().unwrap(), None);
    }
}
