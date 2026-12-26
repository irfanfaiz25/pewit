//! The states of a finding and who may move it (D-155). Pure: every change of state goes through `apply`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::domain::error::{AppError, Field, Reason};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum FindingState {
    /// A picture was taken; nothing is saved by the person yet.
    Draft,
    /// Not done.
    Open,
    /// A developer says it is fixed: ready to check.
    Fixed,
    /// The tester checked it.
    Done,
}

impl FindingState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Open => "open",
            Self::Fixed => "fixed",
            Self::Done => "done",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [Self::Draft, Self::Open, Self::Fixed, Self::Done]
            .into_iter()
            .find(|state| state.as_str() == text)
    }
}

/// What the tester does with a finding.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "do", rename_all = "snake_case")]
#[ts(export)]
pub enum FindingAction {
    /// The developer said so another way (chat, a call).
    Fix,
    /// Takes `Fix` back.
    Unfix,
    /// Checked, and good.
    Close,
    /// Still wrong, or wrong again: a new round, with a note that may be empty.
    Return { note: String },
}

/// The state and round after an action. Doing the same thing twice changes nothing; what makes no sense is refused.
pub fn apply(
    state: FindingState,
    round: u32,
    action: &FindingAction,
) -> Result<(FindingState, u32), AppError> {
    use FindingAction::{Close, Fix, Return, Unfix};
    use FindingState::{Done, Draft, Fixed, Open};
    match (state, action) {
        (Open | Fixed, Fix) => Ok((Fixed, round)),
        (Open | Fixed, Unfix) => Ok((Open, round)),
        (Open | Fixed | Done, Close) => Ok((Done, round)),
        (Fixed | Done, Return { .. }) => Ok((Open, round.saturating_add(1))),
        (Draft, _) | (Done, Fix | Unfix) | (Open, Return { .. }) => {
            Err(AppError::invalid(Field::State, Reason::Invalid))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn back() -> FindingAction {
        FindingAction::Return {
            note: String::new(),
        }
    }

    #[test]
    fn every_state_and_action() {
        use FindingAction::{Close, Fix, Unfix};
        use FindingState::{Done, Draft, Fixed, Open};
        let refused = Err(AppError::invalid(Field::State, Reason::Invalid));
        for (state, action, expected) in [
            (Draft, Fix, refused.clone()),
            (Draft, Unfix, refused.clone()),
            (Draft, Close, refused.clone()),
            (Draft, back(), refused.clone()),
            (Open, Fix, Ok((Fixed, 3))),
            (Open, Unfix, Ok((Open, 3))),
            (Open, Close, Ok((Done, 3))),
            (Open, back(), refused.clone()),
            (Fixed, Fix, Ok((Fixed, 3))),
            (Fixed, Unfix, Ok((Open, 3))),
            (Fixed, Close, Ok((Done, 3))),
            (Fixed, back(), Ok((Open, 4))),
            (Done, Fix, refused.clone()),
            (Done, Unfix, refused.clone()),
            (Done, Close, Ok((Done, 3))),
            (Done, back(), Ok((Open, 4))),
        ] {
            assert_eq!(apply(state, 3, &action), expected, "{state:?} {action:?}");
        }
    }

    #[test]
    fn the_stored_words_are_read_back() {
        for state in [
            FindingState::Draft,
            FindingState::Open,
            FindingState::Fixed,
            FindingState::Done,
        ] {
            assert_eq!(FindingState::parse(state.as_str()), Some(state));
        }
        assert_eq!(FindingState::parse("gone"), None);
    }
}
