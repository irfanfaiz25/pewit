//! A link that shows a Space's todos as a checklist (Phase 13E, D-091): what the dialog offers, which todos a new
//! list may hold, and what a list link shows. The payload rules are in `domain/share_list.rs`; the sending, the
//! update and the take-back are the same as for a doc, in `share.rs`.
//!
//! The link belongs to the Space and holds the todos chosen when it was made, in that order: a snapshot. "Update
//! link" sends those todos as they are now (a todo done since shows as done; one deleted leaves the list); a todo
//! added to the Space later is not added, so what readers see changes only by the author's choice.

use std::collections::HashSet;

use super::Services;
use super::share_bundle::{Body, Shown};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{TodoQuery, TodoView};
use crate::domain::share_list::{ListCandidate, ListOffer, MAX_ITEMS, list_fingerprint, list_item};
use crate::store::{spaces, todos};

impl Services {
    /// What to offer when a Space's todos are about to be shared: its open todos, in the person's own order.
    /// Nothing is sent.
    pub fn share_list_offer(&self, space_id: &str) -> Result<ListOffer, AppError> {
        let title = self.share_list_title(space_id)?;
        let todos = self
            .todos_list(&TodoQuery {
                space_id: Some(space_id.to_owned()),
                view: TodoView::All,
                include_done: false,
            })?
            .into_iter()
            .map(|todo| ListCandidate {
                todo_id: todo.id,
                title: todo.title,
                due_date: todo.due_date,
                due_time: todo.due_time,
                starred: todo.starred,
            })
            .collect();
        Ok(ListOffer {
            title,
            max_items: MAX_ITEMS as u32,
            todos,
        })
    }

    /// The name a list link shows: its Space's.
    fn share_list_title(&self, space_id: &str) -> Result<String, AppError> {
        self.read(|conn, _| {
            spaces::get(conn, space_id)?
                .map(|space| space.name)
                .ok_or_else(|| AppError::not_found(Entity::Space))
        })
    }

    /// Checks the todos asked for a new list: at least one, at most `MAX_ITEMS`, each an open todo of the Space,
    /// none twice. Returns them in the order they were asked for, which is the order the page keeps.
    pub(super) fn share_list_members(
        &self,
        space_id: &str,
        include: &[String],
    ) -> Result<Vec<String>, AppError> {
        if include.is_empty() {
            return Err(AppError::invalid(Field::Link, Reason::Empty));
        }
        if include.len() > MAX_ITEMS {
            return Err(AppError::invalid(Field::Link, Reason::TooMany));
        }
        let offered: HashSet<String> = self
            .share_list_offer(space_id)?
            .todos
            .into_iter()
            .map(|candidate| candidate.todo_id)
            .collect();
        let mut seen = HashSet::new();
        for id in include {
            if !offered.contains(id) || !seen.insert(id.as_str()) {
                return Err(AppError::invalid(Field::Link, Reason::Invalid));
            }
        }
        Ok(include.to_vec())
    }

    /// What a list link shows now: the Space's name and its todos as they are, in the link's order. A todo that
    /// was deleted, or moved to another Space, has left the list.
    pub(super) fn share_list_shown(
        &self,
        space_id: &str,
        members: &[String],
    ) -> Result<Shown, AppError> {
        let title = self.share_list_title(space_id)?;
        let found = self.read(|conn, _| {
            let mut found = Vec::with_capacity(members.len());
            for id in members {
                if let Some(todo) = todos::get(conn, id)?
                    && todo.space_id == space_id
                {
                    found.push(todo);
                }
            }
            Ok(found)
        })?;
        let items: Vec<_> = found.iter().map(list_item).collect();
        Ok(Shown {
            hash: list_fingerprint(&title, &items),
            title,
            members: found.into_iter().map(|todo| todo.id).collect(),
            body: Body::List(items),
        })
    }
}
