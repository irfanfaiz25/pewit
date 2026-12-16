//! Steps: the checklist inside a todo (D-068). Add, rename, tick, reorder, delete and put back,
//! and turn steps into todos of their own. A step is part of its todo, so a missing step or todo
//! is reported as a missing todo, and every change tells the lists that the todo changed.

use std::collections::HashSet;

use super::Services;
use super::todos::{existing, place_after};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{StepCount, Todo, TodoStep};
use crate::domain::ordering::STEP;
use crate::domain::validation::{self, MAX_STEPS};
use crate::store::{steps as store, todos};

fn step_of(conn: &rusqlite::Connection, id: &str) -> Result<TodoStep, AppError> {
    let step = store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Todo))?;
    // A step of a deleted todo is out of reach until the todo is restored.
    existing(conn, &step.todo_id)?;
    Ok(step)
}

impl Services {
    /// The steps of a todo, in order.
    pub fn steps_list(&self, todo_id: &str) -> Result<Vec<TodoStep>, AppError> {
        self.read(|conn, _| {
            existing(conn, todo_id)?;
            Ok(store::list_of(conn, todo_id)?)
        })
    }

    /// Ticked and total steps of each todo that has any, in a Space or everywhere.
    pub fn steps_counts(&self, space_id: Option<&str>) -> Result<Vec<StepCount>, AppError> {
        self.read(|conn, _| Ok(store::counts(conn, space_id)?))
    }

    /// Adds a step at the end of a todo's checklist.
    pub fn steps_add(&self, todo_id: &str, title: &str) -> Result<TodoStep, AppError> {
        let title = validation::step_title(title)?;
        self.write(|tx, moment, ids| {
            existing(tx, todo_id)?;
            let current = store::list_of(tx, todo_id)?;
            if current.len() >= MAX_STEPS {
                return Err(AppError::invalid(Field::Position, Reason::TooLong));
            }
            let position = current.last().map_or(STEP, |last| last.position + STEP);
            let step = TodoStep {
                id: ids.new_id(),
                todo_id: todo_id.to_owned(),
                title,
                done_at: None,
                position,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            };
            store::insert(tx, &step)?;
            Ok(step)
        })
    }

    pub fn steps_rename(&self, id: &str, title: &str) -> Result<TodoStep, AppError> {
        let title = validation::step_title(title)?;
        self.write(|tx, moment, _| {
            let step = step_of(tx, id)?;
            store::set_title(tx, id, &title, moment.now_ms)?;
            Ok(TodoStep {
                title,
                updated_at: moment.now_ms,
                ..step
            })
        })
    }

    /// Ticks or unticks a step. The todo itself is left as it is (the UI offers to complete it).
    pub fn steps_set_done(&self, id: &str, done: bool) -> Result<TodoStep, AppError> {
        self.write(|tx, moment, _| {
            let step = step_of(tx, id)?;
            if done == step.done_at.is_some() {
                return Ok(step);
            }
            let done_at = done.then_some(moment.now_ms);
            store::set_done(tx, id, done_at, moment.now_ms)?;
            Ok(TodoStep {
                done_at,
                updated_at: moment.now_ms,
                ..step
            })
        })
    }

    /// Puts a todo's steps in the order given, which must name each of its steps once.
    pub fn steps_reorder(
        &self,
        todo_id: &str,
        order: &[String],
    ) -> Result<Vec<TodoStep>, AppError> {
        self.write(|tx, moment, _| {
            existing(tx, todo_id)?;
            let current = store::list_of(tx, todo_id)?;
            let known: HashSet<&str> = current.iter().map(|step| step.id.as_str()).collect();
            let given: HashSet<&str> = order.iter().map(String::as_str).collect();
            if order.len() != current.len() || given.len() != order.len() || given != known {
                return Err(AppError::invalid(Field::Position, Reason::Invalid));
            }
            for (index, id) in order.iter().enumerate() {
                let position = STEP * (i64::try_from(index).unwrap_or(i64::MAX / STEP) + 1);
                store::set_position(tx, id, position, moment.now_ms)?;
            }
            Ok(store::list_of(tx, todo_id)?)
        })
    }

    /// Deletes a step for good; it is returned so the UI can put it back (`steps_restore`).
    pub fn steps_delete(&self, id: &str) -> Result<TodoStep, AppError> {
        self.write(|tx, _, _| {
            let step = step_of(tx, id)?;
            store::delete(tx, id)?;
            Ok(step)
        })
    }

    /// Puts deleted steps back as they were (the undo of a delete or of "make it a task"). A step
    /// whose todo is gone, or that exists already, is skipped; the others come back.
    pub fn steps_restore(&self, steps: Vec<TodoStep>) -> Result<Vec<TodoStep>, AppError> {
        if steps.len() > MAX_STEPS {
            return Err(AppError::invalid(Field::Position, Reason::TooLong));
        }
        let steps = steps
            .into_iter()
            .map(|step| {
                Ok(TodoStep {
                    title: validation::step_title(&step.title)?,
                    ..step
                })
            })
            .collect::<Result<Vec<_>, AppError>>()?;
        self.write(|tx, _, _| {
            let mut restored = Vec::new();
            for step in steps {
                let todo_live = todos::get(tx, &step.todo_id)?.is_some();
                if !todo_live || store::get(tx, &step.id)?.is_some() {
                    continue;
                }
                if store::count_of(tx, &step.todo_id)? >= MAX_STEPS {
                    continue;
                }
                store::insert(tx, &step)?;
                restored.push(step);
            }
            Ok(restored)
        })
    }

    /// Turns steps into todos: each copies the step's title and its todo's due date and time, and
    /// lands right after that todo (in the order given); the steps are removed. One transaction.
    pub fn steps_to_tasks(&self, ids: &[String]) -> Result<Vec<Todo>, AppError> {
        if ids.is_empty() || ids.len() > MAX_STEPS {
            return Err(AppError::invalid(Field::Position, Reason::Invalid));
        }
        self.write(|tx, moment, new_ids| {
            let mut seen = HashSet::new();
            let mut made = Vec::new();
            // The last todo placed after each parent, so several steps keep their order.
            let mut last_after: Vec<(String, String)> = Vec::new();
            for id in ids.iter().filter(|id| seen.insert(id.as_str())) {
                let step = step_of(tx, id)?;
                let parent = existing(tx, &step.todo_id)?;
                let todo = Todo {
                    id: new_ids.new_id(),
                    space_id: parent.space_id.clone(),
                    title: step.title.clone(),
                    notes: String::new(),
                    done_at: None,
                    due_date: parent.due_date.clone(),
                    due_time: parent.due_time.clone(),
                    up_next: false,
                    blocked: false,
                    starred: false,
                    series_id: None,
                    position: 0,
                    created_at: moment.now_ms,
                    updated_at: moment.now_ms,
                };
                todos::insert(tx, &todo)?;
                let after = last_after
                    .iter()
                    .find(|(parent_id, _)| *parent_id == parent.id)
                    .map_or(parent.id.clone(), |(_, last)| last.clone());
                place_after(tx, moment.now_ms, &todo.space_id, &todo.id, Some(&after))?;
                last_after.retain(|(parent_id, _)| *parent_id != parent.id);
                last_after.push((parent.id.clone(), todo.id.clone()));
                store::delete(tx, &step.id)?;
                made.push(existing(tx, &todo.id)?);
            }
            Ok(made)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::model::{NewSpace, NewTodo, TodoQuery, TodoView};
    use crate::services::testing::fixture;

    fn setup() -> (Services, String, Todo) {
        let (services, _) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        let todo = services
            .todos_create(NewTodo {
                space_id: space.id.clone(),
                title: "Launch".into(),
                notes: None,
                due_date: Some("2026-12-20".into()),
                due_time: Some("09:00".into()),
            })
            .unwrap();
        (services, space.id, todo)
    }

    fn titles(steps: &[TodoStep]) -> Vec<&str> {
        steps.iter().map(|step| step.title.as_str()).collect()
    }

    fn all_titles(services: &Services) -> Vec<String> {
        services
            .todos_list(&TodoQuery {
                space_id: None,
                view: TodoView::All,
                include_done: true,
            })
            .unwrap()
            .into_iter()
            .map(|todo| todo.title)
            .collect()
    }

    #[test]
    fn steps_are_added_in_order_renamed_ticked_and_counted() {
        let (services, space, todo) = setup();
        let a = services.steps_add(&todo.id, " write notes ").unwrap();
        let b = services.steps_add(&todo.id, "tag release").unwrap();
        assert_eq!(a.title, "write notes");
        assert!(b.position > a.position);

        services.steps_rename(&b.id, "tag v1").unwrap();
        let ticked = services.steps_set_done(&a.id, true).unwrap();
        assert!(ticked.done_at.is_some());
        // Ticking again changes nothing.
        assert_eq!(services.steps_set_done(&a.id, true).unwrap(), ticked);
        assert_eq!(
            titles(&services.steps_list(&todo.id).unwrap()),
            ["write notes", "tag v1"]
        );

        let counts = services.steps_counts(Some(&space)).unwrap();
        assert_eq!(
            counts,
            [StepCount {
                todo_id: todo.id.clone(),
                done: 1,
                total: 2
            }]
        );
        assert!(services.steps_counts(Some("other")).unwrap().is_empty());
    }

    #[test]
    fn ticking_every_step_does_not_complete_the_todo() {
        let (services, _, todo) = setup();
        let step = services.steps_add(&todo.id, "only").unwrap();
        services.steps_set_done(&step.id, true).unwrap();
        let still_open = services.read(|conn, _| existing(conn, &todo.id)).unwrap();
        assert_eq!(still_open.done_at, None);
        // And completing the todo leaves its steps alone: an open step stays open.
        let open = services.steps_add(&todo.id, "still open").unwrap();
        services.todos_set_done(&todo.id, true).unwrap();
        assert_eq!(step_done_at(&services, &open.id), None);
        let before = step_done_at(&services, &step.id);
        assert!(before.is_some());
        assert_eq!(services.steps_list(&todo.id).unwrap()[0].done_at, before);
    }

    fn step_done_at(services: &Services, id: &str) -> Option<i64> {
        services
            .read(|conn, _| Ok(store::get(conn, id)?))
            .unwrap()
            .and_then(|step| step.done_at)
    }

    #[test]
    fn bad_titles_and_full_checklists_are_refused() {
        let (services, _, todo) = setup();
        assert_eq!(
            services.steps_add(&todo.id, "  "),
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        assert_eq!(
            services.steps_add("ghost", "x"),
            Err(AppError::not_found(Entity::Todo))
        );
        for n in 0..MAX_STEPS {
            services.steps_add(&todo.id, &format!("step {n}")).unwrap();
        }
        assert_eq!(
            services.steps_add(&todo.id, "one too many"),
            Err(AppError::invalid(Field::Position, Reason::TooLong))
        );
    }

    #[test]
    fn steps_are_reordered_only_with_the_full_list() {
        let (services, _, todo) = setup();
        let a = services.steps_add(&todo.id, "a").unwrap();
        let b = services.steps_add(&todo.id, "b").unwrap();
        let c = services.steps_add(&todo.id, "c").unwrap();
        let order = [c.id.clone(), a.id.clone(), b.id.clone()];
        assert_eq!(
            titles(&services.steps_reorder(&todo.id, &order).unwrap()),
            ["c", "a", "b"]
        );

        let missing = [c.id.clone(), a.id.clone()];
        let twice = [a.id.clone(), a.id.clone(), b.id.clone()];
        for bad in [&missing[..], &twice[..]] {
            assert_eq!(
                services.steps_reorder(&todo.id, bad),
                Err(AppError::invalid(Field::Position, Reason::Invalid))
            );
        }
    }

    #[test]
    fn a_deleted_step_can_be_put_back_once() {
        let (services, _, todo) = setup();
        let a = services.steps_add(&todo.id, "a").unwrap();
        services.steps_add(&todo.id, "b").unwrap();
        let gone = services.steps_delete(&a.id).unwrap();
        assert_eq!(titles(&services.steps_list(&todo.id).unwrap()), ["b"]);

        assert_eq!(
            services.steps_restore(vec![gone.clone()]).unwrap(),
            std::slice::from_ref(&gone)
        );
        assert_eq!(titles(&services.steps_list(&todo.id).unwrap()), ["a", "b"]);
        // Already there: skipped, not doubled.
        assert!(services.steps_restore(vec![gone]).unwrap().is_empty());
    }

    #[test]
    fn steps_of_a_deleted_todo_are_out_of_reach_and_come_back_with_it() {
        let (services, _, todo) = setup();
        let step = services.steps_add(&todo.id, "a").unwrap();
        services.todos_delete(&todo.id).unwrap();
        assert_eq!(
            services.steps_set_done(&step.id, true),
            Err(AppError::not_found(Entity::Todo))
        );
        assert!(services.steps_counts(None).unwrap().is_empty());
        services.todos_restore(&todo.id).unwrap();
        assert_eq!(titles(&services.steps_list(&todo.id).unwrap()), ["a"]);
    }

    #[test]
    fn steps_become_todos_right_after_their_todo_with_its_due() {
        let (services, space, todo) = setup();
        services
            .todos_create(NewTodo {
                space_id: space.clone(),
                title: "Later".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap();
        let a = services.steps_add(&todo.id, "write notes").unwrap();
        let b = services.steps_add(&todo.id, "tag release").unwrap();
        services.steps_add(&todo.id, "stays").unwrap();

        let made = services
            .steps_to_tasks(&[a.id.clone(), b.id.clone()])
            .unwrap();
        assert_eq!(made.len(), 2);
        assert_eq!(made[0].due_date.as_deref(), Some("2026-12-20"));
        assert_eq!(made[0].due_time.as_deref(), Some("09:00"));
        assert_eq!(
            all_titles(&services),
            ["Launch", "write notes", "tag release", "Later"]
        );
        assert_eq!(titles(&services.steps_list(&todo.id).unwrap()), ["stays"]);

        // Undo: the todos are deleted and the steps put back.
        services.steps_restore(vec![a, b]).unwrap();
        assert_eq!(
            titles(&services.steps_list(&todo.id).unwrap()),
            ["write notes", "tag release", "stays"]
        );

        assert_eq!(
            services.steps_to_tasks(&[]),
            Err(AppError::invalid(Field::Position, Reason::Invalid))
        );
        assert_eq!(
            services.steps_to_tasks(&["ghost".into()]),
            Err(AppError::not_found(Entity::Todo))
        );
    }
}
