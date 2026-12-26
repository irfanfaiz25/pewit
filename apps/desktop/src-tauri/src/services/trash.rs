//! Recently deleted (Settings → Data): the todos, notes and docs deleted in the last 30 days, to
//! bring back or to remove for good before their time.

use super::Services;
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{TrashItem, TrashKind};
use crate::store::db::PURGE_AFTER_MS;
use crate::store::{docs, trash as store};

/// The most characters of a note's first line used as its name.
const PREVIEW_CHARS: usize = 120;

/// What names a deleted item in the list: its title, or for an untitled note its first line.
fn title_of(row: &store::TrashRow) -> String {
    let title = row.title.trim();
    if !title.is_empty() {
        return title.to_owned();
    }
    row.body
        .lines()
        .map(|line| line.trim().trim_start_matches('#').trim())
        .find(|line| !line.is_empty())
        .unwrap_or_default()
        .chars()
        .take(PREVIEW_CHARS)
        .collect()
}

fn entity_of(kind: TrashKind) -> Entity {
    match kind {
        TrashKind::Todo => Entity::Todo,
        TrashKind::Note => Entity::Note,
        TrashKind::Doc => Entity::Doc,
        TrashKind::Finding => Entity::Finding,
    }
}

impl Services {
    /// Everything that can still be restored, the most recently deleted first.
    pub fn trash_list(&self) -> Result<Vec<TrashItem>, AppError> {
        self.read(|conn, _| {
            Ok(store::list(conn)?
                .into_iter()
                .map(|row| TrashItem {
                    title: title_of(&row),
                    kind: row.kind,
                    id: row.id,
                    space_id: row.space_id,
                    deleted_at: row.deleted_at,
                    purge_at: row.deleted_at + PURGE_AFTER_MS,
                })
                .collect())
        })
    }

    /// Brings a deleted item back where it was.
    pub fn trash_restore(&self, kind: TrashKind, id: &str) -> Result<(), AppError> {
        match kind {
            TrashKind::Todo => self.todos_restore(id).map(drop),
            TrashKind::Note => self.notes_restore(id).map(drop),
            TrashKind::Doc => self.docs_restore(id).map(drop),
            TrashKind::Finding => self.findings_restore(id).map(drop),
        }
    }

    /// Removes a deleted item for good (with a doc's file in the trash folder). An item that is not
    /// deleted is never touched.
    pub fn trash_delete_now(&self, kind: TrashKind, id: &str) -> Result<(), AppError> {
        if kind == TrashKind::Finding {
            return self.findings_delete_now(id);
        }
        self.write(|tx, _, _| {
            let removed = match kind {
                TrashKind::Todo | TrashKind::Note => store::remove(tx, kind, id)?,
                // Handled above: its files go after the row.
                TrashKind::Finding => false,
                TrashKind::Doc => match docs::get_deleted(tx, id)? {
                    Some(_) => {
                        self.docs.purge(id).map_err(AppError::storage)?;
                        docs::remove(tx, id)?;
                        true
                    }
                    None => false,
                },
            };
            if removed {
                Ok(())
            } else {
                Err(AppError::not_found(entity_of(kind)))
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::days;
    use crate::domain::model::{NewNote, NewSpace, NewTodo, ReminderTarget, TargetKind};
    use crate::services::testing::{docs_fixture, fixture};

    fn space(services: &Services) -> String {
        services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id
    }

    fn todo(services: &Services, space: &str, title: &str) -> String {
        services
            .todos_create(NewTodo {
                space_id: space.into(),
                title: title.into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
            .id
    }

    #[test]
    fn deleted_items_are_listed_newest_first_with_their_purge_date() {
        let (services, clock) = fixture();
        let work = space(&services);
        let first = todo(&services, &work, "first");
        let note = services
            .notes_create(NewNote {
                space_id: work.clone(),
                title: None,
                body: Some("\n# Shopping list\nmilk".into()),
            })
            .unwrap();
        services.todos_delete(&first).unwrap();
        clock.advance(days(1));
        services.notes_delete(&note.id).unwrap();

        let items = services.trash_list().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(
            (items[0].kind, items[0].title.as_str()),
            (TrashKind::Note, "Shopping list"),
            "an untitled note is named by its first line"
        );
        assert_eq!(
            (items[1].kind, items[1].title.as_str()),
            (TrashKind::Todo, "first")
        );
        assert_eq!(items[1].purge_at, items[1].deleted_at + PURGE_AFTER_MS);
    }

    #[test]
    fn restore_brings_an_item_back_and_delete_now_removes_it_for_good() {
        let (services, _) = fixture();
        let work = space(&services);
        let keep = todo(&services, &work, "keep");
        let gone = todo(&services, &work, "gone");
        services
            .reminders_create(crate::domain::model::NewReminder {
                target: Some(ReminderTarget {
                    kind: TargetKind::Todo,
                    id: gone.clone(),
                }),
                title: None,
                date: "2026-12-20".into(),
                time: "09:00".into(),
                repeat: crate::domain::model::RepeatKind::None,
                repeat_days: 0,
            })
            .unwrap();
        services.todos_delete(&keep).unwrap();
        services.todos_delete(&gone).unwrap();

        services.trash_restore(TrashKind::Todo, &keep).unwrap();
        services.trash_delete_now(TrashKind::Todo, &gone).unwrap();

        assert!(services.trash_list().unwrap().is_empty());
        assert_eq!(
            services.todos_restore(&gone),
            Err(AppError::not_found(Entity::Todo))
        );
        assert!(
            services.reminders_list(None).unwrap().is_empty(),
            "its reminder went with it"
        );
    }

    #[test]
    fn delete_now_never_touches_an_item_that_is_not_deleted() {
        let (services, _) = fixture();
        let work = space(&services);
        let live = todo(&services, &work, "live");
        assert_eq!(
            services.trash_delete_now(TrashKind::Todo, &live),
            Err(AppError::not_found(Entity::Todo))
        );
        assert_eq!(
            services
                .todos_list(&crate::domain::model::TodoQuery {
                    space_id: None,
                    view: crate::domain::model::TodoView::All,
                    include_done: true,
                })
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn delete_now_removes_a_deleted_doc_and_its_file() {
        let (services, _, _temp) = docs_fixture();
        let work = space(&services);
        let doc = services
            .docs_create(crate::domain::model::NewDoc {
                space_id: work,
                title: "Plan".into(),
                content: None,
            })
            .unwrap();
        services.docs_delete(&doc.id).unwrap();
        services.trash_delete_now(TrashKind::Doc, &doc.id).unwrap();
        assert!(services.trash_list().unwrap().is_empty());
        assert!(services.docs_restore(&doc.id).is_err());
    }
}
