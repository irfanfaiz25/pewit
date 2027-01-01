//! Approvals for links that agents ask for (Phase 14E, D-097). Pure rules only: a request waits for the person for
//! two minutes, Deny is the default, a timeout counts as deny, and the answer stays readable for a while so the agent
//! can ask how it went. Kept in memory: a request does not outlive Pewit (a restart denies it).

use std::collections::VecDeque;

use serde::Serialize;
use ts_rs::TS;

use super::share::ShareKind;

/// How long a request waits for the person.
pub const WAIT_MS: i64 = 2 * 60_000;
/// How long a decided request can still be asked about.
pub const KEEP_MS: i64 = 10 * 60_000;
/// Requests kept at once (waiting and decided); the oldest decided ones go first.
pub const MAX_KEPT: usize = 50;
/// Requests one agent may have waiting at once.
pub const MAX_WAITING_PER_AGENT: usize = 3;
/// The only link lengths an agent may ask for.
pub const ALLOWED_DAYS: [u32; 2] = [1, 7];

/// Where a request stands.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
#[ts(export)]
pub enum ApprovalState {
    Waiting,
    /// The person said yes and the link was made.
    Approved {
        share_id: String,
        #[ts(type = "number")]
        expires_at: i64,
    },
    Denied,
    /// Nobody answered in time: the same as Deny.
    Expired,
    /// The item changed (or left the agent's Spaces) before the person answered; the agent may ask again.
    Changed,
    /// The person said yes but the link could not be made (no internet, sharing off, too large).
    Failed,
}

/// One request, as the person sees it in Settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Approval {
    pub id: String,
    pub agent_id: String,
    pub agent_name: String,
    pub kind: ShareKind,
    pub item_id: String,
    pub title: String,
    /// The titles of the todos of a list, so the person sees what would be shared. Empty for a doc or note.
    pub todos: Vec<String>,
    /// The size of what would be shared, in bytes.
    #[ts(type = "number")]
    pub bytes: i64,
    pub days: u32,
    #[ts(type = "number")]
    pub requested_at: i64,
    #[ts(type = "number")]
    pub expires_at: i64,
    pub state: ApprovalState,
    /// The todos of a list, by id, in the order of the page.
    #[serde(skip)]
    #[ts(skip)]
    pub members: Vec<String>,
    /// A fingerprint of the item when asked, so a change before the answer is noticed.
    #[serde(skip)]
    #[ts(skip)]
    pub stamp: String,
    /// The agent's idempotency key: asking twice with it gives the same request.
    #[serde(skip)]
    #[ts(skip)]
    pub key: String,
    #[serde(skip)]
    #[ts(skip)]
    pub decided_at: Option<i64>,
}

impl Approval {
    pub fn waiting(&self) -> bool {
        self.state == ApprovalState::Waiting
    }
}

/// Every request Pewit knows about, oldest first.
#[derive(Debug, Default)]
pub struct Approvals {
    items: VecDeque<Approval>,
}

/// Why a new request was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskError {
    /// The agent already has `MAX_WAITING_PER_AGENT` requests waiting.
    TooMany,
}

impl Approvals {
    /// Times out what waited too long and forgets what was decided long ago. Call before every look.
    pub fn tidy(&mut self, now_ms: i64) {
        for item in &mut self.items {
            if item.waiting() && now_ms >= item.expires_at {
                item.state = ApprovalState::Expired;
                item.decided_at = Some(item.expires_at);
            }
        }
        self.items
            .retain(|item| item.decided_at.is_none_or(|at| now_ms - at < KEEP_MS));
    }

    /// The request this agent made with this key, if it is still known.
    pub fn by_key(&self, agent_id: &str, key: &str) -> Option<&Approval> {
        self.items
            .iter()
            .find(|item| item.agent_id == agent_id && item.key == key)
    }

    /// Adds a request. Over the cap, the oldest decided requests make room; a full list of waiting ones refuses.
    pub fn ask(&mut self, approval: Approval) -> Result<&Approval, AskError> {
        let waiting = self
            .items
            .iter()
            .filter(|item| item.waiting() && item.agent_id == approval.agent_id)
            .count();
        if waiting >= MAX_WAITING_PER_AGENT {
            return Err(AskError::TooMany);
        }
        while self.items.len() >= MAX_KEPT {
            match self.items.iter().position(|item| !item.waiting()) {
                Some(oldest) => {
                    self.items.remove(oldest);
                }
                None => return Err(AskError::TooMany),
            }
        }
        self.items.push_back(approval);
        self.items.back().ok_or(AskError::TooMany)
    }

    /// One request by id, for the agent that made it only.
    pub fn for_agent(&self, agent_id: &str, id: &str) -> Option<&Approval> {
        self.items
            .iter()
            .find(|item| item.id == id && item.agent_id == agent_id)
    }

    pub fn get(&self, id: &str) -> Option<&Approval> {
        self.items.iter().find(|item| item.id == id)
    }

    /// The requests still waiting, oldest first, for Settings.
    pub fn waiting(&self) -> Vec<Approval> {
        self.items
            .iter()
            .filter(|item| item.waiting())
            .cloned()
            .collect()
    }

    /// Settles a waiting request. A request that is no longer waiting keeps its answer (returns false).
    pub fn decide(&mut self, id: &str, state: ApprovalState, now_ms: i64) -> bool {
        match self.items.iter_mut().find(|item| item.id == id) {
            Some(item) if item.waiting() => {
                item.state = state;
                item.decided_at = Some(now_ms);
                true
            }
            _ => false,
        }
    }

    /// Denies every waiting request of an agent (revoked, or its Spaces changed).
    pub fn deny_agent(&mut self, agent_id: &str, now_ms: i64) {
        for item in &mut self.items {
            if item.waiting() && item.agent_id == agent_id {
                item.state = ApprovalState::Denied;
                item.decided_at = Some(now_ms);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(id: &str, agent: &str, now_ms: i64) -> Approval {
        Approval {
            id: id.into(),
            agent_id: agent.into(),
            agent_name: "APX".into(),
            kind: ShareKind::Doc,
            item_id: "d1".into(),
            title: "Plan".into(),
            todos: Vec::new(),
            members: Vec::new(),
            bytes: 10,
            days: 1,
            requested_at: now_ms,
            expires_at: now_ms + WAIT_MS,
            state: ApprovalState::Waiting,
            stamp: "h".into(),
            key: format!("key-{id}"),
            decided_at: None,
        }
    }

    #[test]
    fn a_request_waits_two_minutes_then_counts_as_denied_and_is_forgotten_later() {
        let mut approvals = Approvals::default();
        approvals.ask(request("r1", "a1", 0)).unwrap();
        approvals.tidy(WAIT_MS - 1);
        assert!(approvals.get("r1").unwrap().waiting());
        approvals.tidy(WAIT_MS);
        assert_eq!(approvals.get("r1").unwrap().state, ApprovalState::Expired);
        // An answer after the timeout changes nothing.
        assert!(!approvals.decide("r1", ApprovalState::Denied, WAIT_MS + 1));
        assert!(approvals.waiting().is_empty());
        approvals.tidy(WAIT_MS + KEEP_MS);
        assert!(approvals.get("r1").is_none());
    }

    #[test]
    fn only_the_agent_that_asked_can_see_its_request_and_a_key_finds_it_again() {
        let mut approvals = Approvals::default();
        approvals.ask(request("r1", "a1", 0)).unwrap();
        assert!(approvals.for_agent("a1", "r1").is_some());
        assert!(approvals.for_agent("a2", "r1").is_none());
        assert_eq!(approvals.by_key("a1", "key-r1").unwrap().id, "r1");
        assert!(approvals.by_key("a2", "key-r1").is_none());
    }

    #[test]
    fn an_agent_can_have_only_a_few_requests_waiting() {
        let mut approvals = Approvals::default();
        for n in 0..MAX_WAITING_PER_AGENT {
            approvals.ask(request(&format!("r{n}"), "a1", 0)).unwrap();
        }
        assert_eq!(
            approvals.ask(request("rx", "a1", 0)).unwrap_err(),
            AskError::TooMany
        );
        // Another agent is not held up.
        assert!(approvals.ask(request("ry", "a2", 0)).is_ok());
        approvals.deny_agent("a1", 5);
        assert!(approvals.ask(request("rz", "a1", 6)).is_ok());
        assert_eq!(approvals.get("r0").unwrap().state, ApprovalState::Denied);
    }

    #[test]
    fn decided_requests_make_room_when_the_list_is_full() {
        let mut approvals = Approvals::default();
        for n in 0..MAX_KEPT {
            let agent = format!("a{n}");
            approvals.ask(request(&format!("r{n}"), &agent, 0)).unwrap();
            approvals.decide(&format!("r{n}"), ApprovalState::Denied, 1);
        }
        approvals.ask(request("new", "z", 2)).unwrap();
        assert!(approvals.get("r0").is_none());
        assert!(approvals.get("new").is_some());
    }
}
