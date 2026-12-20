//! What an agent session is doing right now (Phase 17C), worked out from the last thing its log says and how long ago.
//!
//! The logs have no "waiting for approval" line (D-103), so `Waiting` is an honest guess: the agent asked for a tool,
//! and nothing has come back for a while. A long build looks the same, so the word is "may be waiting" in the UI.

use serde::Serialize;
use ts_rs::TS;

use super::Provider;

/// A message that asked for a tool and has no answer yet for this long is probably waiting for the person.
pub const WAITING_AFTER_MS: i64 = 30 * 1000;
/// ...but only for this long: after that the session is simply quiet.
pub const WAITING_UNTIL_MS: i64 = 5 * 60 * 1000;
/// A session that finished a turn counts as "done" (your turn) for this long.
pub const DONE_FOR_MS: i64 = 10 * 60 * 1000;
/// A prompt or a tool's answer went to the model and nothing came back for this long: the session is quiet.
pub const USER_QUIET_MS: i64 = 3 * 60 * 1000;
/// A Codex task that started and has not finished is believed for this long without any line.
pub const CODEX_QUIET_MS: i64 = 5 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AgentState {
    /// Lines are arriving, or a tool is running.
    Working,
    /// A tool was asked for and nothing came back: the agent may be waiting for a yes.
    Waiting,
    /// The last turn ended a little while ago: the agent is waiting for the person's next message.
    Done,
    /// Nothing recent.
    Idle,
}

/// The state of one session at `now`. `last_stop` is how the last message ended (`end_turn`, `tool_use`, `other`
/// or empty), `open_turn` is a Codex task that started and did not finish.
pub fn state_of(
    provider: Provider,
    last_stop: &str,
    open_turn: bool,
    last_at: i64,
    now: i64,
) -> AgentState {
    let age = (now - last_at).max(0);
    match provider {
        Provider::Codex => {
            if open_turn {
                if age < CODEX_QUIET_MS {
                    AgentState::Working
                } else {
                    AgentState::Idle
                }
            } else if age < DONE_FOR_MS {
                AgentState::Done
            } else {
                AgentState::Idle
            }
        }
        Provider::Claude => match last_stop {
            "tool_use" if age < WAITING_AFTER_MS => AgentState::Working,
            "tool_use" if age < WAITING_UNTIL_MS => AgentState::Waiting,
            "user" if age < USER_QUIET_MS => AgentState::Working,
            "end_turn" | "other" if age < DONE_FOR_MS => AgentState::Done,
            "" if age < WAITING_AFTER_MS => AgentState::Working,
            _ => AgentState::Idle,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: i64 = 1000;

    fn claude(stop: &str, age: i64) -> AgentState {
        state_of(Provider::Claude, stop, false, 0, age)
    }

    #[test]
    fn a_tool_call_is_working_then_maybe_waiting_then_quiet() {
        assert_eq!(claude("tool_use", 5 * S), AgentState::Working);
        assert_eq!(claude("tool_use", 29 * S), AgentState::Working);
        assert_eq!(claude("tool_use", 30 * S), AgentState::Waiting);
        assert_eq!(claude("tool_use", 4 * 60 * S), AgentState::Waiting);
        assert_eq!(claude("tool_use", 5 * 60 * S), AgentState::Idle);
    }

    #[test]
    fn a_prompt_or_tool_answer_means_working_until_the_model_goes_quiet() {
        assert_eq!(claude("user", 0), AgentState::Working);
        assert_eq!(claude("user", 2 * 60 * S), AgentState::Working);
        assert_eq!(claude("user", 3 * 60 * S), AgentState::Idle);
    }

    #[test]
    fn a_finished_turn_is_done_for_a_while_then_idle() {
        assert_eq!(claude("end_turn", 0), AgentState::Done);
        assert_eq!(claude("end_turn", 9 * 60 * S), AgentState::Done);
        assert_eq!(claude("end_turn", 10 * 60 * S), AgentState::Idle);
        assert_eq!(claude("other", S), AgentState::Done);
    }

    #[test]
    fn a_message_still_streaming_is_working_and_a_stale_one_is_idle() {
        assert_eq!(claude("", S), AgentState::Working);
        assert_eq!(claude("", 40 * S), AgentState::Idle);
        assert_eq!(claude("something-new", S), AgentState::Idle);
    }

    #[test]
    fn a_codex_task_is_working_while_open_and_done_after_it_ends() {
        let at = |open, age| state_of(Provider::Codex, "", open, 0, age);
        assert_eq!(at(true, 2 * 60 * S), AgentState::Working);
        assert_eq!(
            at(true, 6 * 60 * S),
            AgentState::Idle,
            "an open task that went silent is not believed forever"
        );
        assert_eq!(at(false, S), AgentState::Done);
        assert_eq!(at(false, 11 * 60 * S), AgentState::Idle);
    }

    #[test]
    fn a_clock_that_ran_backwards_does_not_panic_or_idle() {
        assert_eq!(
            state_of(Provider::Claude, "end_turn", false, 100, 0),
            AgentState::Done
        );
    }
}
