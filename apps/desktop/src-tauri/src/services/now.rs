//! `now_list`: what needs the person right now, for the island's Home tab (D-100).

use crate::domain::error::AppError;
use crate::domain::model::TodoView;
use crate::domain::now::{NowApproval, NowInput, NowList, NowReminder, NowTodo, rank};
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
            Ok(rank(
                &NowInput {
                    today: &today,
                    now_ms: moment.now_ms,
                    approvals: &approvals,
                    reminders: &reminders,
                    todos: &todos,
                },
                limit,
            ))
        })
    }
}
