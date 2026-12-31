//! Tests of the daily work of agents (Phase 22G, D-211): the tools of `agent_tools.rs`, `agent_todo_writes.rs` and
//! `agent_reminders.rs` as an agent calls them, their Undo as the person does it, and a day planned from end to end.

use std::cell::Cell;
use std::sync::Arc;

use serde_json::{Value, json};

use super::Services;
use super::agents::AgentScope;
use crate::domain::agent::{AgentTool, Answer, ErrorCode};
use crate::domain::civil::hours;
use crate::domain::clock::testing::FixedClock;
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{
    NewDoc, NewNote, NewReminder, NewSpace, NewTodo, NotePatch, Reminder, ReminderTarget,
    RepeatKind, SeriesRule, SnoozePreset, TargetKind, Todo, TodoBulk, TodoPatch, TodoQuery,
    TodoView,
};
use crate::domain::share::ShareKind;
use crate::services::share::testing::FakeService;
use crate::services::testing::docs_fixture;
use crate::store::docfiles::testing::TempDocs;

struct Day {
    services: Services,
    clock: Arc<FixedClock>,
    work: String,
    side: String,
    home: String,
    agent: String,
    scope: AgentScope,
    keys: Cell<u32>,
    _docs: TempDocs,
}

/// An agent with every tool on that sees "Work" and "Side" but not "Home".
fn day() -> Day {
    let (services, clock, docs) = docs_fixture();
    let services = services.with_share_transport(FakeService::new(clock.now_ms_for_test()));
    let space = |name: &str| {
        services
            .spaces_create(NewSpace {
                name: name.into(),
                color: None,
            })
            .unwrap()
            .id
    };
    let (work, side, home) = (space("Work"), space("Side"), space("Home"));
    let made = services
        .agent_create("APX", &[work.clone(), side.clone()])
        .unwrap();
    services
        .agent_set_tools(&made.agent.id, &AgentTool::ALL)
        .unwrap();
    let scope = services.agent_authenticate(&made.token).unwrap();
    Day {
        services,
        clock,
        work,
        side,
        home,
        agent: made.agent.id,
        scope,
        keys: Cell::new(0),
        _docs: docs,
    }
}

impl Day {
    fn read(&self, tool: &str, input: Value) -> Result<Value, ErrorCode> {
        self.services
            .agent_run(&self.scope, tool, input)
            .map(|outcome| outcome.result)
            .map_err(|error| error.code)
    }

    /// A write with a key of its own.
    fn write(&self, tool: &str, mut input: Value) -> Result<Value, ErrorCode> {
        self.keys.set(self.keys.get() + 1);
        input["idempotency_key"] = json!(format!("k{}", self.keys.get()));
        self.read(tool, input)
    }

    fn todo(&self, space: &str, title: &str) -> Todo {
        self.services
            .todos_create(NewTodo {
                space_id: space.into(),
                title: title.into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
    }

    fn reminder(&self, target: Option<(TargetKind, &str)>, repeat: RepeatKind) -> Reminder {
        self.services
            .reminders_create(NewReminder {
                title: target.is_none().then(|| "Water the plants".into()),
                target: target.map(|(kind, id)| ReminderTarget {
                    kind,
                    id: id.into(),
                }),
                date: "2026-12-17".into(),
                time: "09:00".into(),
                repeat,
                repeat_days: 0,
            })
            .unwrap()
    }

    fn logged(&self) -> usize {
        self.services.agent_activity_list().unwrap().len()
    }

    /// The person presses Undo on the newest change.
    fn undo(&self) -> Result<(), AppError> {
        let newest = self.services.agent_activity_list().unwrap().remove(0);
        self.services.agent_activity_undo(&newest.id).map(drop)
    }

    fn steps(&self, todo: &str) -> Vec<(String, bool)> {
        self.services
            .steps_list(todo)
            .unwrap()
            .into_iter()
            .map(|step| (step.title, step.done_at.is_some()))
            .collect()
    }
}

fn step(title: &str, done: bool) -> (String, bool) {
    (title.into(), done)
}

fn titles(answer: &Value) -> Vec<&str> {
    answer["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["title"].as_str().unwrap())
        .collect()
}

const CHANGED: AppError = AppError::Conflict {
    entity: Entity::Agent,
};

/// The exit criterion of 22G.
#[test]
fn an_agent_plans_a_day_and_changes_the_last_line_of_a_long_note() {
    let t = day();
    let report = t.todo(&t.work, "Send the report");
    t.services
        .steps_add(&report.id, "Collect the numbers")
        .unwrap();
    t.reminder(Some((TargetKind::Todo, &report.id)), RepeatKind::None);
    let body = format!("{}last line", "A line of the minutes.\n".repeat(900));
    assert!(body.chars().count() > 20_000);
    let note = t
        .services
        .notes_create(NewNote {
            space_id: t.work.clone(),
            title: Some("Minutes".into()),
            body: Some(body.clone()),
        })
        .unwrap();
    let hidden = t
        .services
        .notes_create(NewNote {
            space_id: t.work.clone(),
            title: Some("zebrafish".into()),
            body: Some("zebrafish".into()),
        })
        .unwrap();
    t.reminder(Some((TargetKind::Note, &hidden.id)), RepeatKind::None);
    t.services
        .notes_set_private(&hidden.id, true, false)
        .unwrap();

    let todos = t.read("todos_list", json!({})).unwrap();
    let read = t
        .read("todo_read", json!({"id": todos["items"][0]["id"]}))
        .unwrap();
    assert_eq!(read["steps"][0]["title"], "Collect the numbers");
    assert_eq!(read["reminder"]["time"], "09:00");
    let reminders = t.read("reminders_list", json!({})).unwrap();
    assert_eq!(titles(&reminders), ["Send the report"]);

    let listed = t.read("notes_list", json!({})).unwrap();
    assert_eq!(titles(&listed), ["Minutes"]);
    assert_eq!(listed["items"][0]["truncated"], true);
    let whole = t.read("note_read", json!({"id": note.id})).unwrap();
    assert_eq!(whole["untrusted_content"], body.as_str());
    assert!(whole["next_offset"].is_null());
    let edited = t
        .write(
            "note_edit",
            json!({"id": note.id, "old_text": "last line", "new_text": "Budi sends it."}),
        )
        .unwrap();
    assert_ne!(edited["hash"], whole["hash"]);
    let after = t.read("note_read", json!({"id": note.id})).unwrap();
    assert_eq!(after["hash"], edited["hash"]);
    assert!(
        after["untrusted_content"]
            .as_str()
            .unwrap()
            .ends_with("\nBudi sends it.")
    );
    for answer in [&todos, &read, &reminders, &listed, &whole, &after] {
        assert!(!answer.to_string().contains("zebrafish"));
    }
}

#[test]
fn a_long_note_is_read_in_pages_to_its_end() {
    let t = day();
    let body = "日本 🐦\n".repeat(30_000);
    let note = t
        .services
        .notes_create(NewNote {
            space_id: t.work.clone(),
            title: None,
            body: Some(body.clone()),
        })
        .unwrap();
    let (mut read, mut offset) = (String::new(), json!(0));
    while !offset.is_null() {
        let page = t
            .read("note_read", json!({"id": note.id, "offset": offset}))
            .unwrap();
        read.push_str(page["untrusted_content"].as_str().unwrap());
        offset = page["next_offset"].clone();
    }
    assert_eq!(read, body);
}

#[test]
fn what_is_in_another_space_does_not_exist_for_any_of_the_new_tools() {
    let t = day();
    let todo = t.todo(&t.home, "Diary");
    let step = t.services.steps_add(&todo.id, "Secret step").unwrap();
    let mine = t.todo(&t.work, "Mine");
    let other = t.reminder(Some((TargetKind::Todo, &todo.id)), RepeatKind::None);
    let note = t
        .services
        .notes_create(NewNote {
            space_id: t.home.clone(),
            title: Some("Diary".into()),
            body: None,
        })
        .unwrap();
    t.services
        .docs_create(NewDoc {
            space_id: t.home.clone(),
            title: "Diary".into(),
            content: None,
        })
        .unwrap();
    for (tool, input) in [
        ("todo_read", json!({"id": todo.id})),
        ("note_read", json!({"id": note.id})),
        ("docs_list", json!({"space_id": t.home})),
        (
            "todos_search",
            json!({"query": "diary", "space_id": t.home}),
        ),
        ("reminders_list", json!({"space_id": t.home})),
    ] {
        assert_eq!(t.read(tool, input), Err(ErrorCode::NotFound), "{tool}");
    }
    for (tool, input) in [
        ("todo_steps", json!({"id": todo.id, "add": ["x"]})),
        // A step of another todo is not reached through one the agent may see.
        ("todo_steps", json!({"id": mine.id, "tick": [step.id]})),
        ("todo_reopen", json!({"id": todo.id})),
        (
            "todo_move",
            json!({"id": todo.id, "space_id": t.work, "if_updated_at": todo.updated_at}),
        ),
        (
            "todo_move",
            json!({"id": mine.id, "space_id": t.home, "if_updated_at": mine.updated_at}),
        ),
        (
            "reminder_update",
            json!({"id": other.id, "time": "10:00", "if_updated_at": other.updated_at}),
        ),
        (
            "reminder_complete",
            json!({"id": other.id, "if_updated_at": other.updated_at}),
        ),
        (
            "share_create",
            json!({"kind": "todos", "id": t.home, "todo_ids": [todo.id], "days": 1}),
        ),
    ] {
        assert_eq!(t.write(tool, input), Err(ErrorCode::NotFound), "{tool}");
    }
    for tool in ["docs_list", "reminders_list"] {
        assert!(titles(&t.read(tool, json!({})).unwrap()).is_empty());
    }
    let found = t.read("todos_search", json!({"query": "diary"})).unwrap();
    assert!(titles(&found).is_empty());
    assert_eq!(t.logged(), 0);
}

#[test]
fn every_new_tool_with_a_switch_is_off_until_it_is_turned_on() {
    let t = day();
    let todo = t.todo(&t.work, "A");
    let reminder = t.reminder(None, RepeatKind::None);
    t.services.agent_set_tools(&t.agent, &[]).unwrap();
    assert_eq!(
        t.read("reminders_list", json!({})),
        Err(ErrorCode::Forbidden)
    );
    let at = todo.updated_at;
    for (tool, input) in [
        ("todo_steps", json!({"id": todo.id, "add": ["x"]})),
        ("todo_reopen", json!({"id": todo.id})),
        (
            "todo_move",
            json!({"id": todo.id, "space_id": t.side, "if_updated_at": at}),
        ),
        (
            "reminder_update",
            json!({"id": reminder.id, "time": "10:00", "if_updated_at": at}),
        ),
        (
            "reminder_complete",
            json!({"id": reminder.id, "if_updated_at": at}),
        ),
    ] {
        assert_eq!(t.write(tool, input), Err(ErrorCode::Forbidden), "{tool}");
    }
    assert!(t.read("todo_read", json!({"id": todo.id})).is_ok());
}

#[test]
fn docs_are_listed_with_the_newest_first_across_spaces() {
    let t = day();
    for (space, title) in [(&t.work, "Old"), (&t.side, "Middle"), (&t.work, "New")] {
        t.services
            .docs_create(NewDoc {
                space_id: space.clone(),
                title: title.into(),
                content: None,
            })
            .unwrap();
        t.clock.advance(hours(1));
    }
    let first = t.read("docs_list", json!({"limit": 2})).unwrap();
    assert_eq!(titles(&first), ["New", "Middle"]);
    let rest = t
        .read("docs_list", json!({"limit": 2, "cursor": first["next"]}))
        .unwrap();
    assert_eq!(titles(&rest), ["Old"]);
    let one = t.read("docs_list", json!({"space_id": t.side})).unwrap();
    assert_eq!(titles(&one), ["Middle"]);
}

#[test]
fn todos_are_found_by_words_open_and_done_and_notes_do_not_crowd_them_out() {
    let t = day();
    for at in 0..40 {
        t.services
            .notes_create(NewNote {
                space_id: t.work.clone(),
                title: Some(format!("invoice {at}")),
                body: None,
            })
            .unwrap();
    }
    t.todo(
        &t.work,
        "Send the long yearly invoice to the vendor of the office",
    );
    let done = t.todo(&t.work, "Check the invoice of November with the accountant");
    t.services.todos_set_done(&done.id, true).unwrap();
    let found = t.read("todos_search", json!({"query": "invoice"})).unwrap();
    let items = found["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    for item in items {
        assert_eq!(item["done"], item["id"] == done.id.as_str());
        assert!(item["updated_at"].is_i64() && item["untrusted_content"].is_string());
    }
}

#[test]
fn steps_are_changed_in_one_go_and_undo_takes_only_that_back() {
    let t = day();
    let todo = t.todo(&t.work, "Ship");
    let build = t.services.steps_add(&todo.id, "Build").unwrap();
    let sign = t.services.steps_add(&todo.id, "Sign").unwrap();
    t.services.steps_set_done(&sign.id, true).unwrap();
    let answer = t
        .write(
            "todo_steps",
            json!({
                "id": todo.id, "add": ["Upload", "Tell  everyone"], "tick": [build.id], "untick": [sign.id],
                "rename": [{"step_id": build.id, "old_title": "Build", "new_title": "Build it"}],
            }),
        )
        .unwrap();
    let after = vec![
        step("Build it", true),
        step("Sign", false),
        step("Upload", false),
        step("Tell everyone", false),
    ];
    assert_eq!(t.steps(&todo.id), after);
    assert_eq!(answer["changed"]["added"].as_array().unwrap().len(), 2);

    // The person goes on with another step: that is theirs, and Undo leaves it.
    let own = t.services.steps_add(&todo.id, "My own").unwrap();
    t.services.steps_set_done(&own.id, true).unwrap();
    t.undo().unwrap();
    assert_eq!(
        t.steps(&todo.id),
        [
            step("Build", false),
            step("Sign", true),
            step("My own", true)
        ]
    );
}

#[test]
fn undo_of_steps_stops_when_one_it_touched_was_changed_since() {
    let t = day();
    let todo = t.todo(&t.work, "Ship");
    t.write("todo_steps", json!({"id": todo.id, "add": ["A", "B"]}))
        .unwrap();
    let steps = t.services.steps_list(&todo.id).unwrap();
    t.services.steps_set_done(&steps[0].id, true).unwrap();
    assert_eq!(t.undo(), Err(CHANGED));
    assert_eq!(t.steps(&todo.id), [step("A", true), step("B", false)]);
    // One the person deleted needs no undoing.
    t.services.steps_delete(&steps[0].id).unwrap();
    t.undo().unwrap();
    assert!(t.steps(&todo.id).is_empty());
}

#[test]
fn a_refused_change_of_steps_changes_nothing() {
    let t = day();
    let todo = t.todo(&t.work, "Ship");
    let build = t.services.steps_add(&todo.id, "Build").unwrap();
    let rename =
        |old: &str, new: &str| json!([{"step_id": build.id, "old_title": old, "new_title": new}]);
    for (input, code) in [
        (json!({}), ErrorCode::Invalid),
        (
            json!({"add": ["X"], "rename": rename("Other", "New")}),
            ErrorCode::Conflict,
        ),
        (json!({"add": ["X"], "tick": ["nope"]}), ErrorCode::NotFound),
        (
            json!({"tick": [build.id], "untick": [build.id]}),
            ErrorCode::Invalid,
        ),
        (json!({"add": ["X", "  "]}), ErrorCode::Invalid),
        (json!({"add": vec!["X"; 100]}), ErrorCode::Invalid),
        (json!({"remove": [build.id]}), ErrorCode::Invalid),
    ] {
        let mut input = input;
        input["id"] = json!(todo.id);
        assert_eq!(t.write("todo_steps", input.clone()), Err(code), "{input}");
    }
    assert_eq!(t.steps(&todo.id), [step("Build", false)]);
    // What is so already is answered and not logged.
    let same = json!({"id": todo.id, "untick": [build.id], "rename": rename("Old", "Build")});
    assert!(t.write("todo_steps", same).is_ok());
    assert_eq!(t.logged(), 0);
}

#[test]
fn a_repeating_todo_is_changed_this_once_only() {
    let t = day();
    let todo = t.todo(&t.work, "Stand-up");
    let todo = t
        .services
        .todos_set_repeat(
            &todo.id,
            Some(SeriesRule::Weekly {
                days: 0b1_1111,
                start: "2026-12-16".into(),
                end: None,
            }),
        )
        .unwrap();
    let read = t.read("todo_read", json!({"id": todo.id})).unwrap();
    assert_eq!(
        read["repeat"]["weekdays"],
        json!(["mon", "tue", "wed", "thu", "fri"])
    );
    t.write("todo_steps", json!({"id": todo.id, "add": ["Only today"]}))
        .unwrap();
    t.write(
        "todo_update",
        json!({
            "id": todo.id, "if_updated_at": todo.updated_at, "title": "Stand-up, short",
            "note": {"append": "Only today"},
        }),
    )
    .unwrap();
    t.write("todo_complete", json!({"id": todo.id})).unwrap();
    let next = t.read("todos_list", json!({})).unwrap();
    assert_eq!(titles(&next), ["Stand-up"]);
    let next = t
        .read("todo_read", json!({"id": next["items"][0]["id"]}))
        .unwrap();
    assert_eq!(next["steps"], json!([]));
    assert_eq!(next["untrusted_content"], "");
}

#[test]
fn the_note_of_a_todo_is_changed_by_quote_and_put_back() {
    let t = day();
    let todo = t.todo(&t.work, "Call");
    let note = |at: i64, note: Value| {
        t.clock.advance(hours(1));
        t.write(
            "todo_update",
            json!({"id": todo.id, "if_updated_at": at, "note": note}),
        )
    };
    let first = note(todo.updated_at, json!({"append": "Ask for Rina\n- price"})).unwrap();
    let at = first["updated_at"].as_i64().unwrap();
    let text = || t.read("todo_read", json!({"id": todo.id})).unwrap()["untrusted_content"].clone();
    assert_eq!(text(), "Ask for Rina\n- price\n");
    for (bad, code) in [
        (json!({}), ErrorCode::Invalid),
        (json!({"append": " "}), ErrorCode::Invalid),
        (json!({"append": "x", "old_text": "a"}), ErrorCode::Invalid),
        (
            json!({"old_text": "Budi", "new_text": "x"}),
            ErrorCode::Conflict,
        ),
        (
            json!({"old_text": "- price", "new_text": ""}),
            ErrorCode::Invalid,
        ),
        (json!({"append": "x".repeat(20_000)}), ErrorCode::Invalid),
    ] {
        assert_eq!(note(at, bad.clone()), Err(code), "{bad}");
    }
    let second = note(at, json!({"insert_after": "- price", "text": "- date"})).unwrap();
    assert_eq!(text(), "Ask for Rina\n- price\n- date\n");
    note(at, json!({"append": "late"})).unwrap_err();
    let at = second["updated_at"].as_i64().unwrap();
    note(at, json!({"old_text": "Rina", "new_text": "Budi"})).unwrap();
    assert_eq!(text(), "Ask for Budi\n- price\n- date\n");
    t.undo().unwrap();
    assert_eq!(text(), "Ask for Rina\n- price\n- date\n");
}

#[test]
fn undo_of_a_todo_stops_after_the_person_wrote_in_its_note() {
    let t = day();
    let todo = t.todo(&t.work, "Call");
    t.write(
        "todo_update",
        json!({"id": todo.id, "if_updated_at": todo.updated_at, "note": {"append": "agent"}}),
    )
    .unwrap();
    t.clock.advance(hours(1));
    t.services
        .todos_update(
            &todo.id,
            TodoPatch {
                notes: Some("agent and me".into()),
                ..TodoPatch::default()
            },
        )
        .unwrap();
    assert_eq!(t.undo(), Err(CHANGED));
    let kept = t.read("todo_read", json!({"id": todo.id})).unwrap();
    assert_eq!(kept["untrusted_content"], "agent and me");
}

#[test]
fn a_done_todo_is_opened_and_undo_makes_it_done_when_it_was() {
    let t = day();
    let todo = t.todo(&t.work, "Pay");
    let done = t.services.todos_set_done(&todo.id, true).unwrap();
    t.clock.advance(hours(5));
    let open = t.write("todo_reopen", json!({"id": todo.id})).unwrap();
    assert_eq!(open["done"], false);
    // Open already: nothing to do and nothing in the log.
    t.write("todo_reopen", json!({"id": todo.id})).unwrap();
    assert_eq!(t.logged(), 1);
    t.undo().unwrap();
    let again = t.services.todos_snapshot(&todo.id).unwrap().todo;
    assert_eq!(again.done_at, done.done_at);
}

#[test]
fn opening_a_repeating_todo_and_undoing_it_leaves_one_next_occurrence() {
    let t = day();
    let todo = t.todo(&t.work, "Report");
    let rule = SeriesRule::Weekly {
        days: 0b111_1111,
        start: "2026-12-16".into(),
        end: None,
    };
    t.services.todos_set_repeat(&todo.id, Some(rule)).unwrap();
    t.services.todos_set_done(&todo.id, true).unwrap();
    let open = || titles(&t.read("todos_list", json!({})).unwrap()).len();
    assert_eq!(open(), 1);
    t.write("todo_reopen", json!({"id": todo.id})).unwrap();
    assert_eq!(open(), 1, "the next one is taken away again");
    t.undo().unwrap();
    assert_eq!(open(), 1);
    let done = t.read("todos_list", json!({"status": "done"})).unwrap();
    assert_eq!(done["items"][0]["id"], todo.id.as_str());
}

/// A daily todo in Work. Completing it makes the next one.
fn daily(t: &Day, title: &str) -> Todo {
    let todo = t.todo(&t.work, title);
    let rule = SeriesRule::Weekly {
        days: 0b111_1111,
        start: "2026-12-16".into(),
        end: None,
    };
    t.services.todos_set_repeat(&todo.id, Some(rule)).unwrap()
}

fn open_in(t: &Day, space: &str) -> Vec<Todo> {
    let mut todos = t
        .services
        .todos_list(&TodoQuery {
            space_id: Some(space.into()),
            view: TodoView::All,
            include_done: false,
        })
        .unwrap();
    todos.retain(|todo| todo.done_at.is_none());
    todos
}

/// The review of 22G: an old, done occurrence an agent sees must not pull a repeat out of a Space it does not see.
#[test]
fn moving_a_done_occurrence_leaves_its_repeat_where_it_is() {
    let t = day();
    let first = daily(&t, "Meds");
    let first = t.services.todos_set_done(&first.id, true).unwrap();
    let next = open_in(&t, &t.work).remove(0);
    t.services
        .todos_bulk(TodoBulk::Move {
            ids: vec![next.id.clone()],
            space_id: t.home.clone(),
        })
        .unwrap();
    t.clock.advance(hours(1));
    t.write(
        "todo_move",
        json!({"id": first.id, "space_id": t.side, "if_updated_at": first.updated_at}),
    )
    .unwrap();
    t.services.todos_set_done(&next.id, true).unwrap();
    assert_eq!(open_in(&t, &t.home).len(), 1);
    assert!(open_in(&t, &t.side).is_empty());
    t.undo().unwrap();
    let series = first.series_id.as_deref().unwrap();
    assert_eq!(t.services.series_get(series).unwrap().space_id, t.home);
}

#[test]
fn moving_the_open_occurrence_takes_its_repeat_along_and_undo_brings_both_back() {
    let t = day();
    let todo = daily(&t, "Report");
    let series = todo.series_id.clone().unwrap();
    let space = || t.services.series_get(&series).unwrap().space_id;
    t.write(
        "todo_move",
        json!({"id": todo.id, "space_id": t.side, "if_updated_at": todo.updated_at}),
    )
    .unwrap();
    assert_eq!(space(), t.side);
    t.undo().unwrap();
    assert_eq!(space(), t.work);
}

/// The review of 22G: opening an old occurrence deleted the present one, also in another Space and with the person's steps.
#[test]
fn opening_an_older_occurrence_removes_nothing() {
    let t = day();
    let first = daily(&t, "Meds");
    t.services.todos_set_done(&first.id, true).unwrap();
    let second = open_in(&t, &t.work).remove(0);
    t.services
        .todos_bulk(TodoBulk::Move {
            ids: vec![second.id.clone()],
            space_id: t.home.clone(),
        })
        .unwrap();
    t.clock.advance(hours(1));
    t.services.todos_set_done(&second.id, true).unwrap();
    let third = open_in(&t, &t.home).remove(0);
    t.write("todo_reopen", json!({"id": first.id})).unwrap();
    assert_eq!(open_in(&t, &t.home)[0].id, third.id);
    t.undo().unwrap();
    assert_eq!(open_in(&t, &t.home)[0].id, third.id);
}

#[test]
fn the_next_occurrence_stays_when_the_person_put_something_on_it() {
    let on_it: [fn(&Day, &str); 2] = [
        |t, id| drop(t.services.steps_add(id, "My own step").unwrap()),
        |t, id| drop(t.reminder(Some((TargetKind::Todo, id)), RepeatKind::None)),
    ];
    for add in on_it {
        let t = day();
        let first = daily(&t, "Report");
        t.services.todos_set_done(&first.id, true).unwrap();
        let next = open_in(&t, &t.work).remove(0);
        t.clock.advance(hours(1));
        add(&t, &next.id);
        t.write("todo_reopen", json!({"id": first.id})).unwrap();
        assert!(open_in(&t, &t.work).iter().any(|todo| todo.id == next.id));
    }
}

#[test]
fn undo_brings_a_reminder_back_also_while_its_todo_is_done() {
    for tool in ["reminder_complete", "reminder_update"] {
        let t = day();
        let todo = t.todo(&t.work, "Call");
        let reminder = t.reminder(Some((TargetKind::Todo, &todo.id)), RepeatKind::None);
        let mut input = json!({"id": reminder.id, "if_updated_at": reminder.updated_at});
        if tool == "reminder_update" {
            input["time"] = json!("11:30");
        }
        t.write(tool, input).unwrap();
        t.services.todos_set_done(&todo.id, true).unwrap();
        t.undo().unwrap();
        assert!(t.services.reminders_list(None).unwrap().is_empty());
        t.services.todos_set_done(&todo.id, false).unwrap();
        let back = t.services.reminders_list(None).unwrap();
        assert_eq!((back.len(), back[0].time.as_str()), (1, "09:00"), "{tool}");
    }
}

/// The largest todo there can be still fits in one answer, and so does a change of its steps.
#[test]
fn a_very_full_todo_is_read_with_its_note_cut() {
    let t = day();
    let todo = t.todo(&t.work, "Full");
    let bird = "\u{1f426}";
    t.services
        .todos_update(
            &todo.id,
            TodoPatch {
                notes: Some(bird.repeat(20_000)),
                ..TodoPatch::default()
            },
        )
        .unwrap();
    for _ in 0..100 {
        t.services.steps_add(&todo.id, &bird.repeat(500)).unwrap();
    }
    let read = t.read("todo_read", json!({"id": todo.id})).unwrap();
    assert_eq!(read["truncated"], true);
    assert_eq!(read["steps"].as_array().unwrap().len(), 100);
    let ticked = json!({"id": todo.id, "tick": [read["steps"][0]["id"]]});
    let changed = t.write("todo_steps", ticked).unwrap();
    for answer in [read, changed] {
        assert!(Answer::ok(answer).to_line().starts_with(r#"{"ok":true"#));
    }
}

#[test]
fn a_todo_moves_with_all_it_has_and_comes_back_to_its_place() {
    let t = day();
    let first = t.todo(&t.work, "First");
    t.todo(&t.work, "Second");
    t.todo(&t.side, "There");
    t.services.steps_add(&first.id, "Step").unwrap();
    let to = |space: &str, at: i64| json!({"id": first.id, "space_id": space, "if_updated_at": at});
    assert_eq!(
        t.write("todo_move", to(&t.side, first.updated_at - 1)),
        Err(ErrorCode::Conflict)
    );
    t.write("todo_move", to(&t.work, first.updated_at)).unwrap();
    assert_eq!(t.logged(), 0, "it is there already");
    t.write("todo_move", to(&t.side, first.updated_at)).unwrap();
    let list = |space: &str| t.read("todos_list", json!({"space_id": space})).unwrap();
    assert_eq!(titles(&list(&t.side)), ["There", "First"]);
    assert_eq!(t.steps(&first.id), [step("Step", false)]);
    t.undo().unwrap();
    assert_eq!(titles(&list(&t.work)), ["First", "Second"]);
}

#[test]
fn reminders_say_what_they_are_about_and_whether_they_are_due() {
    let t = day();
    let todo = t.todo(&t.work, "Call");
    let linked = t.reminder(Some((TargetKind::Todo, &todo.id)), RepeatKind::Weekdays);
    t.reminder(None, RepeatKind::None);
    let all = t.read("reminders_list", json!({})).unwrap();
    assert_eq!(all["items"].as_array().unwrap().len(), 2);
    let work = t
        .read("reminders_list", json!({"space_id": t.work}))
        .unwrap();
    assert_eq!(titles(&work), ["Call"]);
    let item = &work["items"][0];
    assert_eq!(item["state"], "coming");
    assert_eq!(item["target"], json!({"kind": "todo", "id": todo.id}));
    assert_eq!(item["repeat"], json!({"kind": "weekdays"}));
    assert_eq!(item["updated_at"], linked.updated_at);
    let soon = t
        .read("reminders_list", json!({"due_to": "2026-12-16"}))
        .unwrap();
    assert!(titles(&soon).is_empty());
    t.clock.advance(hours(24));
    t.services.reminders_fire_due().unwrap();
    let due = t.read("reminders_list", json!({})).unwrap();
    assert!(
        due["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["state"] == "due")
    );
}

#[test]
fn a_reminder_moves_and_comes_back_unless_it_rang_or_was_snoozed() {
    let t = day();
    let reminder = t.reminder(None, RepeatKind::Daily);
    let later = |at: i64| json!({"id": reminder.id, "time": "11:30", "if_updated_at": at});
    assert_eq!(
        t.write("reminder_update", later(reminder.updated_at - 1)),
        Err(ErrorCode::Conflict)
    );
    let moved = t
        .write("reminder_update", later(reminder.updated_at))
        .unwrap();
    assert_eq!(
        (&moved["date"], &moved["time"]),
        (&json!("2026-12-17"), &json!("11:30"))
    );
    assert_eq!(moved["repeat"]["kind"], "daily");
    t.undo().unwrap();
    let back = &t.services.reminders_list(None).unwrap()[0];
    assert_eq!(
        (back.time.as_str(), back.due_at),
        ("09:00", reminder.due_at)
    );

    t.write("reminder_update", later(back.updated_at)).unwrap();
    t.clock.advance(hours(26));
    assert_eq!(t.services.reminders_fire_due().unwrap().len(), 1);
    assert_eq!(t.undo(), Err(CHANGED), "it rang at the new time");
    t.services
        .reminders_snooze(&reminder.id, SnoozePreset::OneHour)
        .unwrap();
    assert_eq!(t.undo(), Err(CHANGED));
}

/// A reminder that rang and waits keeps that through a move and its Undo: it does not ring a second time.
#[test]
fn undo_of_a_move_does_not_ring_what_rang_before() {
    let t = day();
    let reminder = t.reminder(None, RepeatKind::None);
    t.clock.advance(hours(24));
    t.services.reminders_fire_due().unwrap();
    t.write(
        "reminder_update",
        json!({"id": reminder.id, "date": "2026-12-20", "if_updated_at": reminder.updated_at}),
    )
    .unwrap();
    t.undo().unwrap();
    assert!(t.services.reminders_fire_due().unwrap().is_empty());
    assert_eq!(
        t.services.reminders_list(None).unwrap()[0].date,
        "2026-12-17"
    );
}

#[test]
fn a_reminder_is_done_once_or_goes_to_its_next_time_and_undo_brings_it_back() {
    let t = day();
    let once = t.reminder(None, RepeatKind::None);
    let done = |of: &Reminder| {
        t.write(
            "reminder_complete",
            json!({"id": of.id, "if_updated_at": of.updated_at}),
        )
    };
    let answer = done(&once).unwrap();
    assert_eq!(
        (&answer["done"], &answer["next"]),
        (&json!(true), &Value::Null)
    );
    assert!(t.services.reminders_list(None).unwrap().is_empty());
    assert_eq!(done(&once), Err(ErrorCode::NotFound));
    t.undo().unwrap();
    assert_eq!(
        t.services.reminders_list(None).unwrap()[0].date,
        "2026-12-17"
    );
    t.services.reminders_delete(&once.id).unwrap();

    let daily = t.reminder(None, RepeatKind::Daily);
    t.clock.advance(hours(1));
    let answer = done(&daily).unwrap();
    assert_eq!(answer["done"], false);
    assert_eq!(answer["next"]["date"], "2026-12-18");
    // The same thing again would skip a day: it has to be read first.
    assert_eq!(done(&daily), Err(ErrorCode::Conflict));
    t.undo().unwrap();
    assert_eq!(
        t.services.reminders_list(None).unwrap()[0].date,
        "2026-12-17"
    );
}

#[test]
fn undo_does_not_give_a_todo_a_second_reminder() {
    let t = day();
    let todo = t.todo(&t.work, "Call");
    let old = t.reminder(Some((TargetKind::Todo, &todo.id)), RepeatKind::None);
    t.write(
        "reminder_complete",
        json!({"id": old.id, "if_updated_at": old.updated_at}),
    )
    .unwrap();
    t.reminder(Some((TargetKind::Todo, &todo.id)), RepeatKind::None);
    assert_eq!(t.undo(), Err(CHANGED));
    assert_eq!(t.services.reminders_list(None).unwrap().len(), 1);
}

#[test]
fn a_list_is_shared_only_after_the_person_saw_its_todos_and_said_yes() {
    let t = day();
    t.services.shares_set_enabled(true).unwrap();
    let (a, b) = (t.todo(&t.work, "Alpha"), t.todo(&t.work, "Beta"));
    let other = t.todo(&t.side, "Elsewhere");
    let ask = |ids: Value| {
        t.write(
            "share_create",
            json!({"kind": "todos", "id": t.work, "todo_ids": ids, "days": 1}),
        )
    };
    for bad in [json!([]), json!([a.id, a.id]), json!([a.id, other.id])] {
        assert_eq!(ask(bad.clone()), Err(ErrorCode::Invalid), "{bad}");
    }
    let asked = ask(json!([b.id, a.id])).unwrap();
    assert_eq!(asked["status"], "waiting");
    assert!(t.services.shares_list().unwrap().is_empty());
    let approval = t.services.agent_approvals().remove(0);
    assert_eq!(
        (approval.title.as_str(), &approval.todos[..]),
        ("Work", &["Beta".to_owned(), "Alpha".into()][..])
    );

    // A todo that changed before the answer is not what the person was asked about.
    t.services.todos_set_done(&a.id, true).unwrap();
    assert!(t.services.agent_approval_approve(&approval.id).is_err());
    assert!(t.services.shares_list().unwrap().is_empty());

    ask(json!([b.id])).unwrap();
    let approval = t.services.agent_approvals().remove(0);
    t.services.agent_approval_approve(&approval.id).unwrap();
    let shares = t.services.shares_list().unwrap();
    assert_eq!((shares[0].kind, shares[0].items), (ShareKind::Todos, 1));
    let status = t
        .read("share_status", json!({"request_id": approval.id}))
        .unwrap();
    assert_eq!(status["status"], "approved");
    t.undo().unwrap();
    assert!(
        t.services
            .shares_list()
            .unwrap()
            .iter()
            .all(|share| share.state != crate::domain::share::ShareState::Active)
    );
}

/// The calls of a helper from before 22G, as it would send them.
#[test]
fn the_calls_of_an_older_helper_still_work() {
    let t = day();
    let todo = t.todo(&t.work, "Call");
    let note = t
        .services
        .notes_create(NewNote {
            space_id: t.work.clone(),
            title: None,
            body: Some("text".into()),
        })
        .unwrap();
    for (tool, input) in [
        ("todos_list", json!({"status": "all", "limit": 5})),
        ("notes_list", json!({})),
        ("notes_search", json!({"query": "text"})),
        (
            "todo_update",
            json!({"id": todo.id, "if_updated_at": todo.updated_at, "starred": true}),
        ),
        ("note_append", json!({"id": note.id, "text": "more"})),
        (
            "reminder_add",
            json!({"title": "Tea", "date": "2026-12-20", "time": "16:00"}),
        ),
    ] {
        let answer = if AgentTool::parse(tool).is_some() {
            t.write(tool, input)
        } else {
            t.read(tool, input)
        };
        assert!(answer.is_ok(), "{tool}: {answer:?}");
    }
}

#[test]
fn a_note_that_becomes_private_takes_its_reminder_along() {
    let t = day();
    let note = t
        .services
        .notes_create(NewNote {
            space_id: t.work.clone(),
            title: Some("Salary".into()),
            body: None,
        })
        .unwrap();
    let reminder = t.reminder(Some((TargetKind::Note, &note.id)), RepeatKind::None);
    let list = || t.read("reminders_list", json!({})).unwrap();
    assert_eq!(titles(&list()), ["Salary"]);
    t.services.notes_set_private(&note.id, true, false).unwrap();
    assert!(titles(&list()).is_empty());
    assert_eq!(
        t.write(
            "reminder_update",
            json!({"id": reminder.id, "time": "10:00", "if_updated_at": reminder.updated_at})
        ),
        Err(ErrorCode::NotFound)
    );
    t.services
        .notes_update(
            &note.id,
            NotePatch {
                title: Some("Pay".into()),
                ..NotePatch::default()
            },
        )
        .unwrap();
    assert!(titles(&list()).is_empty());
}

#[test]
fn the_news_about_reading_more_is_told_once() {
    let t = day();
    assert!(!t.services.agents_news().unwrap());
    t.services.settings_set("agents.reads_more", "new").unwrap();
    assert!(t.services.agents_news().unwrap());
    t.services.agents_news_seen().unwrap();
    assert!(!t.services.agents_news().unwrap());
}
