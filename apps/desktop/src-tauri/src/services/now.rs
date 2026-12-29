//! `now_list`: what needs the person right now, for the island's Home tab (D-100).

use crate::domain::error::AppError;
use crate::domain::model::TodoView;
use crate::domain::now::{
    FindingsWait, NowAgent, NowApproval, NowFindings, NowInput, NowList, NowPrayer, NowReminder,
    NowTodo, rank,
};
use crate::domain::usage::state::AgentState;
use crate::store;

use super::Services;

impl Services {
    /// The ranked "Now" list, cut to `limit` rows. Reads only; changes nothing.
    pub fn now_list(&self, limit: usize) -> Result<NowList, AppError> {
        let approvals: Vec<NowApproval> = self
            .agent_approvals()
            .into_iter()
            .map(|ask| NowApproval {
                id: ask.id,
                title: ask.title,
                agent: ask.agent_name,
                requested_at: ask.requested_at,
            })
            .collect();
        let reminders: Vec<NowReminder> = self
            .reminders_list(None)?
            .into_iter()
            .map(|r| NowReminder {
                id: r.id,
                space_id: r.space_id,
                title: r.title,
                date: r.date,
                time: r.time,
                due_at: r.due_at,
            })
            .collect();
        let agents: Vec<NowAgent> = if self.usage_enabled_get()? {
            self.usage_sessions(30)?
                .into_iter()
                .filter(|s| s.state != AgentState::Idle)
                .map(|s| NowAgent {
                    session_id: s.session_id,
                    folder: s.folder,
                    provider: s.provider.as_str().to_owned(),
                    source: s.source,
                    state: s.state,
                    last_at: s.last_at,
                })
                .collect()
        } else {
            Vec::new()
        };
        let prayer: Option<NowPrayer> =
            self.prayer_near()?.map(|(id, time)| NowPrayer { id, time });
        let ask: Option<NowPrayer> = self.prayer_open()?.map(|(id, time)| NowPrayer { id, time });
        self.read(|conn, moment| {
            let today = moment.today();
            let todos: Vec<NowTodo> =
                store::todos::list(conn, None, TodoView::Today, false, &today)?
                    .into_iter()
                    .filter_map(|todo| {
                        Some(NowTodo {
                            id: todo.id,
                            space_id: todo.space_id,
                            title: todo.title,
                            due_date: todo.due_date?,
                            due_time: todo.due_time,
                        })
                    })
                    .collect();
            let of = |kind, spaces: Vec<store::findings::SpaceWaits>| {
                spaces.into_iter().map(move |one| NowFindings {
                    kind,
                    space_id: one.space_id,
                    space: one.space,
                    count: one.count,
                    title: one.title,
                    since: one.since,
                })
            };
            let findings: Vec<NowFindings> = of(FindingsWait::Check, store::findings::ready(conn)?)
                .chain(of(FindingsWait::Reply, store::findings::waiting(conn)?))
                .collect();
            Ok(rank(
                &NowInput {
                    today: &today,
                    now_ms: moment.now_ms,
                    approvals: &approvals,
                    reminders: &reminders,
                    todos: &todos,
                    findings: &findings,
                    agents: &agents,
                    ask: ask.as_ref(),
                    prayer: prayer.as_ref(),
                },
                limit,
            ))
        })
    }
}
