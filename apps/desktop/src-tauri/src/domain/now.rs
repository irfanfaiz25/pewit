//! "Now" (D-100): the short list of what needs the person, for the island's Home tab.
//!
//! Pure ranking only: the service gathers the facts, this decides the order and the cut. The rows carry
//! facts (a kind, a title, a date), never words, so the page translates them.
//!
//! Order, most urgent first: a request an agent is waiting on, a reminder due within the hour (or late),
//! a question about a prayer whose time ends soon (D-177), a prayer from its reminder until it begins (D-169), an overdue todo (oldest first), a todo due today (timed ones first). Within a group the order is fixed
//! by the date and then the id, so the list never reshuffles between two reads of the same data.

use serde::Serialize;
use ts_rs::TS;

/// A reminder this close counts as "now".
pub const REMINDER_WINDOW_MS: i64 = 60 * 60 * 1000;

/// What a row is, and so what its one action is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum NowKind {
    /// An agent waits for a yes or no on a link (Settings, AI access).
    Approval,
    /// An agent asked for a tool and nothing came back: it may be waiting for a yes (a guess, D-118).
    AgentWaiting,
    /// A reminder is due within the hour, or already late.
    Reminder,
    /// The time of a prayer ends soon and it was not marked as prayed (D-177). It ends when the next one begins, so it comes first.
    PrayerAsk,
    /// A prayer is near: from its reminder until it begins (D-169). After what needs an answer, before what can wait.
    Prayer,
    /// Findings a developer fixed: one row per Space, to be checked (D-164).
    FindingsReady,
    /// Findings a developer wrote about: one row per Space, waiting for a reply (D-187).
    FindingsWaiting,
    /// An open todo due before today.
    Overdue,
    /// An agent finished its turn a moment ago: it waits for the person's next message.
    AgentDone,
    /// An open todo due today.
    DueToday,
    /// An agent is working. Nothing to do; shown so the person sees it is busy.
    AgentWorking,
}

/// One line of the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NowRow {
    pub kind: NowKind,
    pub id: String,
    /// As the person wrote it; for a prayer the name to translate.
    pub title: String,
    pub space_id: Option<String>,
    /// `YYYY-MM-DD` of a todo's due day or a reminder's day.
    pub date: Option<String>,
    /// `HH:MM`, when the row has a time.
    pub time: Option<String>,
    /// The agent that is asking, for an approval. For an agent row: the name of the added log folder it came from
    /// (an APX profile, D-122), else `claude` or `codex`.
    pub agent: Option<String>,
    /// How many findings a row stands for; none for every other row. For one, `title` is that finding, else the Space.
    pub count: Option<u32>,
}

/// The ranked rows, cut to a limit, and how many were left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NowList {
    pub rows: Vec<NowRow>,
    /// Rows beyond the limit ("1 more").
    pub more: u32,
    /// How many of all the rows, cut or not, are urgent (not "due today", a prayer, a question about one or an agent at work): what the closed notch counts.
    pub urgent: u32,
}

/// What the ranking needs of an open todo.
#[derive(Debug, Clone)]
pub struct NowTodo {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub due_date: String,
    pub due_time: Option<String>,
}

/// What the ranking needs of an open reminder.
#[derive(Debug, Clone)]
pub struct NowReminder {
    pub id: String,
    pub space_id: Option<String>,
    pub title: String,
    pub date: String,
    pub time: String,
    pub due_at: i64,
}

/// What the ranking needs of a waiting request.
#[derive(Debug, Clone)]
pub struct NowApproval {
    pub id: String,
    pub title: String,
    pub agent: String,
    pub requested_at: i64,
}

/// What the ranking needs of an agent session that is not idle (17C).
#[derive(Debug, Clone)]
pub struct NowAgent {
    pub session_id: String,
    /// The project folder's name.
    pub folder: String,
    /// `claude` or `codex`.
    pub provider: String,
    /// The name of the added log folder the session came from; empty for the usual places.
    pub source: String,
    pub state: crate::domain::usage::state::AgentState,
    pub last_at: i64,
}

/// What findings wait for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FindingsWait {
    /// A developer fixed them.
    Check,
    /// A developer wrote about them.
    Reply,
}

/// What the ranking needs of the findings of a Space that wait for the same thing.
#[derive(Debug, Clone)]
pub struct NowFindings {
    pub kind: FindingsWait,
    pub space_id: String,
    pub space: String,
    pub count: u32,
    /// The title of the one that waits longest, and since when.
    pub title: String,
    pub since: i64,
}

/// What the ranking needs of a prayer that is near or asked about.
#[derive(Debug, Clone)]
pub struct NowPrayer {
    /// `ashar`, as the page knows it.
    pub id: String,
    /// What it is called today (`TimeName`), which the page translates.
    pub name: String,
    /// `HH:MM` on the clock of the place.
    pub time: String,
}

/// The facts of one moment.
pub struct NowInput<'a> {
    pub today: &'a str,
    pub now_ms: i64,
    pub approvals: &'a [NowApproval],
    pub reminders: &'a [NowReminder],
    /// Open todos; those with no day in the past or today are ignored here.
    pub todos: &'a [NowTodo],
    pub findings: &'a [NowFindings],
    /// Sessions of the usage reader that are not idle; empty while the reader is off.
    pub agents: &'a [NowAgent],
    /// The prayer that was asked about and not marked yet, with the end of its time.
    pub ask: Option<&'a NowPrayer>,
    /// The prayer that is near, if one reminds and prayers show on Home.
    pub prayer: Option<&'a NowPrayer>,
}

/// Ranks what needs the person and keeps the first `limit` rows.
pub fn rank(input: &NowInput<'_>, limit: usize) -> NowList {
    let mut keyed: Vec<(NowKind, String, String, NowRow)> = Vec::new();

    for ask in input.approvals {
        keyed.push((
            NowKind::Approval,
            format!("{:020}", ask.requested_at.max(0)),
            ask.id.clone(),
            NowRow {
                kind: NowKind::Approval,
                id: ask.id.clone(),
                title: ask.title.clone(),
                space_id: None,
                date: None,
                time: None,
                agent: Some(ask.agent.clone()),
                count: None,
            },
        ));
    }
    for reminder in input.reminders {
        if reminder.due_at > input.now_ms.saturating_add(REMINDER_WINDOW_MS) {
            continue;
        }
        keyed.push((
            NowKind::Reminder,
            format!("{:020}", reminder.due_at.max(0)),
            reminder.id.clone(),
            NowRow {
                kind: NowKind::Reminder,
                id: reminder.id.clone(),
                title: reminder.title.clone(),
                space_id: reminder.space_id.clone(),
                date: Some(reminder.date.clone()),
                time: Some(reminder.time.clone()),
                agent: None,
                count: None,
            },
        ));
    }
    let prayers = [
        (NowKind::PrayerAsk, input.ask),
        (NowKind::Prayer, input.prayer),
    ];
    for (kind, prayer) in prayers {
        let Some(prayer) = prayer else { continue };
        keyed.push((
            kind,
            prayer.time.clone(),
            prayer.id.clone(),
            NowRow {
                kind,
                id: prayer.id.clone(),
                title: prayer.name.clone(),
                space_id: None,
                date: None,
                time: Some(prayer.time.clone()),
                agent: None,
                count: None,
            },
        ));
    }
    for ready in input.findings {
        let kind = match ready.kind {
            FindingsWait::Check => NowKind::FindingsReady,
            FindingsWait::Reply => NowKind::FindingsWaiting,
        };
        // The kind is part of what names a row on the page, so both rows of a Space can have this id.
        let id = format!("findings-{}", ready.space_id);
        keyed.push((
            kind,
            format!("{:020}", ready.since.max(0)),
            id.clone(),
            NowRow {
                kind,
                id,
                title: if ready.count == 1 {
                    ready.title.clone()
                } else {
                    ready.space.clone()
                },
                space_id: Some(ready.space_id.clone()),
                date: None,
                time: None,
                agent: None,
                count: Some(ready.count),
            },
        ));
    }
    for todo in input.todos {
        let kind = match todo.due_date.as_str().cmp(input.today) {
            std::cmp::Ordering::Less => NowKind::Overdue,
            std::cmp::Ordering::Equal => NowKind::DueToday,
            std::cmp::Ordering::Greater => continue,
        };
        // A todo with no time sorts after the timed ones of the same day.
        let time_key = todo.due_time.clone().unwrap_or_else(|| "99:99".into());
        keyed.push((
            kind,
            format!("{}{}", todo.due_date, time_key),
            todo.id.clone(),
            NowRow {
                kind,
                id: todo.id.clone(),
                title: todo.title.clone(),
                space_id: Some(todo.space_id.clone()),
                date: Some(todo.due_date.clone()),
                time: todo.due_time.clone(),
                agent: None,
                count: None,
            },
        ));
    }

    for agent in input.agents {
        use crate::domain::usage::state::AgentState;
        let kind = match agent.state {
            AgentState::Waiting => NowKind::AgentWaiting,
            AgentState::Done => NowKind::AgentDone,
            AgentState::Working => NowKind::AgentWorking,
            AgentState::Idle => continue,
        };
        // The one that spoke last comes first.
        keyed.push((
            kind,
            format!("{:020}", i64::MAX - agent.last_at.max(0)),
            agent.session_id.clone(),
            NowRow {
                kind,
                id: agent.session_id.clone(),
                title: agent.folder.clone(),
                space_id: None,
                date: None,
                time: None,
                agent: Some(if agent.source.is_empty() {
                    agent.provider.clone()
                } else {
                    agent.source.clone()
                }),
                count: None,
            },
        ));
    }

    // `NowKind` derives its order from the declaration, which is the urgency order.
    keyed.sort_by(|a, b| (a.0, &a.1, &a.2).cmp(&(b.0, &b.1, &b.2)));
    let total = keyed.len();
    let urgent = keyed
        .iter()
        .filter(|(kind, ..)| {
            !matches!(
                kind,
                NowKind::DueToday
                    | NowKind::AgentDone
                    | NowKind::AgentWorking
                    | NowKind::Prayer
                    | NowKind::PrayerAsk
            )
        })
        // Each finding is a thing to do, also when they share a row.
        .fold(0_u32, |sum, (.., row)| {
            sum.saturating_add(row.count.unwrap_or(1))
        });
    let rows: Vec<NowRow> = keyed.into_iter().take(limit).map(|(.., row)| row).collect();
    let more = u32::try_from(total - rows.len()).unwrap_or(u32::MAX);
    NowList { rows, more, urgent }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::usage::state::AgentState;

    const NOW: i64 = 1_000_000_000_000;

    fn todo(id: &str, date: &str, time: Option<&str>) -> NowTodo {
        NowTodo {
            id: id.into(),
            space_id: "s".into(),
            title: id.into(),
            due_date: date.into(),
            due_time: time.map(Into::into),
        }
    }

    fn reminder(id: &str, due_at: i64) -> NowReminder {
        NowReminder {
            id: id.into(),
            space_id: None,
            title: id.into(),
            date: "2026-12-19".into(),
            time: "09:00".into(),
            due_at,
        }
    }

    fn ids(list: &NowList) -> Vec<&str> {
        list.rows.iter().map(|row| row.id.as_str()).collect()
    }

    #[test]
    fn nothing_waiting_is_an_empty_list() {
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &[],
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            5,
        );
        assert!(list.rows.is_empty());
        assert_eq!(list.more, 0);
    }

    #[test]
    fn ranks_requests_then_reminders_then_overdue_then_today() {
        let todos = [
            todo("today-late", "2026-12-19", None),
            todo("overdue", "2026-12-18", None),
            todo("today-timed", "2026-12-19", Some("08:00")),
            todo("future", "2026-12-20", None),
        ];
        let reminders = [
            reminder("soon", NOW + 10 * 60_000),
            reminder("far", NOW + 3 * 3_600_000),
        ];
        let approvals = [NowApproval {
            id: "ask".into(),
            title: "Plan".into(),
            agent: "APX".into(),
            requested_at: 5,
        }];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &approvals,
                reminders: &reminders,
                todos: &todos,
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            10,
        );
        // A reminder beyond the hour and a todo after today are not "now".
        assert_eq!(
            ids(&list),
            ["ask", "soon", "overdue", "today-timed", "today-late"]
        );
        assert_eq!(list.rows[0].agent.as_deref(), Some("APX"));
    }

    #[test]
    fn a_late_reminder_counts_and_the_oldest_overdue_comes_first() {
        let todos = [todo("b", "2026-12-18", None), todo("a", "2026-12-10", None)];
        let reminders = [reminder("late", NOW - 5 * 60_000)];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &reminders,
                todos: &todos,
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            10,
        );
        assert_eq!(ids(&list), ["late", "a", "b"]);
    }

    #[test]
    fn keeps_the_limit_and_counts_the_rest() {
        let todos: Vec<NowTodo> = (0..7)
            .map(|n| todo(&format!("t{n}"), "2026-12-19", None))
            .collect();
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &todos,
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            3,
        );
        assert_eq!(ids(&list), ["t0", "t1", "t2"]);
        assert_eq!(list.more, 4);
    }

    #[test]
    fn the_order_does_not_depend_on_the_input_order() {
        let a = [todo("x", "2026-12-19", None), todo("y", "2026-12-19", None)];
        let b = [todo("y", "2026-12-19", None), todo("x", "2026-12-19", None)];
        let run = |todos: &[NowTodo]| {
            ids(&rank(
                &NowInput {
                    today: "2026-12-19",
                    now_ms: NOW,
                    approvals: &[],
                    reminders: &[],
                    todos,
                    findings: &[],
                    agents: &[],
                    ask: None,
                    prayer: None,
                },
                5,
            ))
            .into_iter()
            .map(String::from)
            .collect::<Vec<_>>()
        };
        assert_eq!(run(&a), run(&b));
    }

    #[test]
    fn urgent_counts_everything_but_due_today_even_past_the_limit() {
        let todos = [
            todo("a", "2026-12-10", None),
            todo("b", "2026-12-11", None),
            todo("c", "2026-12-12", None),
            todo("d", "2026-12-19", None),
        ];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &todos,
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            1,
        );
        assert_eq!((list.rows.len(), list.more, list.urgent), (1, 3, 3));
    }

    #[test]
    fn a_limit_of_zero_keeps_nothing_and_counts_everything() {
        let todos = [todo("a", "2026-12-19", None)];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &todos,
                findings: &[],
                agents: &[],
                ask: None,
                prayer: None,
            },
            0,
        );
        assert!(list.rows.is_empty());
        assert_eq!(list.more, 1);
    }

    fn agent(id: &str, state: AgentState, last_at: i64) -> NowAgent {
        NowAgent {
            session_id: id.into(),
            folder: id.into(),
            provider: "claude".into(),
            source: String::new(),
            state,
            last_at,
        }
    }

    #[test]
    fn an_agent_row_names_the_profile_it_came_from() {
        let mut aif = agent("a", AgentState::Working, 5);
        aif.source = "AIF".into();
        let agents = [aif, agent("b", AgentState::Working, 4)];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &[],
                findings: &[],
                agents: &agents,
                ask: None,
                prayer: None,
            },
            10,
        );
        let names: Vec<_> = list.rows.iter().map(|r| r.agent.clone()).collect();
        assert_eq!(names, [Some("AIF".into()), Some("claude".into())]);
    }

    #[test]
    fn agents_rank_waiting_first_and_only_a_waiting_one_is_urgent() {
        let todos = [todo("t", "2026-12-19", None)];
        let agents = [
            agent("working", AgentState::Working, NOW),
            agent("done", AgentState::Done, NOW),
            agent("waiting", AgentState::Waiting, NOW),
            agent("idle", AgentState::Idle, NOW),
        ];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &todos,
                findings: &[],
                agents: &agents,
                ask: None,
                prayer: None,
            },
            10,
        );
        assert_eq!(ids(&list), ["waiting", "done", "t", "working"]);
        assert_eq!(list.urgent, 1);
        assert_eq!(list.rows[0].agent.as_deref(), Some("claude"));
    }

    #[test]
    fn the_agent_that_spoke_last_comes_first_within_a_state() {
        let agents = [
            agent("older", AgentState::Done, NOW - 1000),
            agent("newer", AgentState::Done, NOW),
        ];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &[],
                todos: &[],
                findings: &[],
                agents: &agents,
                ask: None,
                prayer: None,
            },
            10,
        );
        assert_eq!(ids(&list), ["newer", "older"]);
        assert_eq!(list.urgent, 0);
    }

    #[test]
    fn findings_come_before_todos_and_each_counts() {
        let ready = |kind, space: &str, count, since| NowFindings {
            kind,
            space_id: space.into(),
            space: format!("Space {space}"),
            count,
            title: "Total is wrong".into(),
            since,
        };
        let todos = [todo("overdue", "2026-12-18", None)];
        let reminders = [reminder("soon", NOW)];
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[],
                reminders: &reminders,
                todos: &todos,
                findings: &[
                    ready(FindingsWait::Reply, "b", 2, 1),
                    ready(FindingsWait::Check, "a", 3, 9),
                    ready(FindingsWait::Check, "b", 1, 5),
                ],
                agents: &[],
                ask: None,
                prayer: None,
            },
            5,
        );
        assert_eq!(
            ids(&list),
            ["soon", "findings-b", "findings-a", "findings-b", "overdue"]
        );
        assert_eq!(list.rows[3].kind, NowKind::FindingsWaiting);
        assert_eq!(
            (&list.rows[1].title[..], list.rows[1].count),
            ("Total is wrong", Some(1))
        );
        assert_eq!(
            (&list.rows[2].title[..], list.rows[2].count),
            ("Space a", Some(3))
        );
        assert_eq!(list.urgent, 8);
    }

    #[test]
    fn a_prayer_comes_after_what_needs_the_person_and_is_not_counted() {
        let prayer = NowPrayer {
            id: "ashar".into(),
            name: "ashar".into(),
            time: "15:20".into(),
        };
        let asked = NowPrayer {
            id: "dzuhur".into(),
            name: "jumat".into(),
            time: "15:20".into(),
        };
        let list = rank(
            &NowInput {
                today: "2026-12-19",
                now_ms: NOW,
                approvals: &[NowApproval {
                    id: "ask".into(),
                    title: "ask".into(),
                    agent: "a".into(),
                    requested_at: NOW,
                }],
                reminders: &[reminder("soon", NOW + 1)],
                todos: &[
                    todo("late", "2026-12-18", None),
                    todo("today", "2026-12-19", None),
                ],
                findings: &[],
                agents: &[],
                ask: Some(&asked),
                prayer: Some(&prayer),
            },
            9,
        );
        assert_eq!(
            ids(&list),
            ["ask", "soon", "dzuhur", "ashar", "late", "today"]
        );
        assert_eq!(list.urgent, 3);
        assert_eq!(list.rows[2].kind, NowKind::PrayerAsk);
        assert_eq!(list.rows[2].title, "jumat", "what it is called today");
    }
}
