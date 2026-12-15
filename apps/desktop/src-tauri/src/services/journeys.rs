//! The core flows of `docs/TESTING.md`, each as one test that does what a person does, in order,
//! against the real thing: SQLite, the docs folder on disk, and the `Services` that every IPC command
//! calls (D-042). A change that breaks a flow between two features, where each feature's own tests
//! still pass, fails here.

use std::fs;

use chrono::Duration;

use super::Services;
use super::testing::docs_fixture;
use crate::domain::error::{AppError, Entity};
use crate::domain::model::{
    NewNote, NewReminder, NewSpace, NewTodo, ReminderState, ReminderTarget, RepeatKind,
    SnoozePreset, TargetKind, Todo, TodoQuery, TodoView,
};
use crate::store::docfiles::testing::TempDocs;

// The fixture clock is Wednesday 16 December 2026, 10:00 local time.

fn todos(services: &Services, view: TodoView, include_done: bool) -> Vec<Todo> {
    services
        .todos_list(&TodoQuery {
            space_id: None,
            view,
            include_done,
        })
        .unwrap()
}

fn titles(items: &[Todo]) -> Vec<&str> {
    items.iter().map(|todo| todo.title.as_str()).collect()
}

fn services() -> (
    Services,
    std::sync::Arc<crate::domain::clock::testing::FixedClock>,
    TempDocs,
) {
    docs_fixture()
}

/// Flow 1: first run -> a Space -> add a todo -> complete it -> undo.
#[test]
fn first_run_then_add_complete_and_undo_a_todo() {
    let (services, _, _docs) = services();

    // The first run makes two Spaces, once.
    let spaces = services.ensure_default_spaces("en-US").unwrap();
    assert_eq!(
        spaces.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
        ["Personal", "Work"]
    );
    assert!(
        services.ensure_default_spaces("en-US").unwrap().is_empty(),
        "never twice"
    );
    let personal = spaces[0].id.clone();

    // The setup renames the first Space.
    services
        .spaces_update(
            &personal,
            crate::domain::model::SpacePatch {
                name: Some("Home".into()),
                color: None,
            },
        )
        .unwrap();

    let todo = services
        .todos_create(NewTodo {
            space_id: personal.clone(),
            title: "  buy   milk ".into(),
            notes: None,
            due_date: None,
            due_time: None,
        })
        .unwrap();
    assert_eq!(todo.title, "buy milk");
    assert_eq!(
        titles(&todos(&services, TodoView::All, false)),
        ["buy milk"]
    );
    assert_eq!(services.todos_counts(Some(&personal)).unwrap().open, 1);

    services.todos_set_done(&todo.id, true).unwrap();
    assert!(
        todos(&services, TodoView::All, false).is_empty(),
        "done is out of the open list"
    );
    assert_eq!(titles(&todos(&services, TodoView::All, true)), ["buy milk"]);
    let counts = services.todos_counts(Some(&personal)).unwrap();
    assert_eq!((counts.open, counts.done), (0, 1));

    // Undo the completion, then delete it and undo that too.
    services.todos_set_done(&todo.id, false).unwrap();
    assert_eq!(
        titles(&todos(&services, TodoView::All, false)),
        ["buy milk"]
    );
    services.todos_delete(&todo.id).unwrap();
    assert!(todos(&services, TodoView::All, true).is_empty());
    services.todos_restore(&todo.id).unwrap();
    assert_eq!(
        titles(&todos(&services, TodoView::All, false)),
        ["buy milk"]
    );
}

/// Flow 2: quick add with a natural date, in English and Indonesian -> the right view.
#[test]
fn quick_add_lands_in_today_and_upcoming_in_both_languages() {
    let (services, clock, _docs) = services();
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;

    let add = |text: &str| services.todos_quick_add(&space, text).unwrap();
    let today_en = add("pay rent today 5pm");
    let tomorrow_en = add("call vendor tomorrow 9am");
    let tomorrow_id = add("telepon vendor besok jam 9");
    let evening_id = add("besok malam nonton");
    let plain = add("just a todo");

    assert_eq!(today_en.title, "pay rent");
    assert_eq!(
        (today_en.due_date.as_deref(), today_en.due_time.as_deref()),
        (Some("2026-12-16"), Some("17:00"))
    );
    assert_eq!(tomorrow_en.title, "call vendor");
    assert_eq!(tomorrow_id.title, "telepon vendor");
    assert_eq!(tomorrow_id.due_date.as_deref(), Some("2026-12-17"));
    assert_eq!(tomorrow_id.due_time.as_deref(), Some("09:00"));
    assert_eq!(evening_id.due_time.as_deref(), Some("20:00"));
    assert!(plain.due_date.is_none());

    assert_eq!(
        titles(&todos(&services, TodoView::Today, false)),
        ["pay rent"]
    );
    let upcoming = todos(&services, TodoView::Upcoming, false);
    assert_eq!(
        titles(&upcoming),
        ["call vendor", "telepon vendor", "nonton"],
        "by date, then time"
    );
    assert_eq!(titles(&todos(&services, TodoView::All, false)).len(), 5);

    // Tomorrow becomes today when the day turns, and an old one is overdue but still Today.
    clock.advance(Duration::days(1));
    assert_eq!(
        titles(&todos(&services, TodoView::Today, false)),
        ["pay rent", "call vendor", "telepon vendor", "nonton"]
    );
    let counts = services.todos_counts(None).unwrap();
    assert_eq!((counts.today, counts.upcoming), (4, 0));
}

/// Flow 3: a note -> promoted to a doc -> edited -> the file on disk has the same content.
#[test]
fn a_note_becomes_a_doc_that_is_edited_and_is_a_real_file() {
    let (services, _, docs) = services();
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;
    let note = services
        .notes_create(NewNote {
            space_id: space.clone(),
            title: Some("Launch plan".into()),
            body: Some("- write the post\n- ship it".into()),
        })
        .unwrap();

    let promoted = services.notes_promote(&note.id).unwrap();
    assert!(
        services.notes_list(Some(&space)).unwrap().is_empty(),
        "the note is gone"
    );
    let (folder, file) = promoted.doc.path.split_once('/').unwrap();
    let on_disk =
        |docs: &TempDocs| fs::read_to_string(docs.files.path(folder, file).unwrap()).unwrap();
    assert_eq!(
        on_disk(&docs),
        "# Launch plan\n\n- write the post\n- ship it\n"
    );

    // Edit and save with the hash from the read, as the editor does.
    let opened = services.docs_read(&promoted.doc.id).unwrap();
    let edited = format!("{}- celebrate\n", opened.content);
    let saved = services
        .docs_save(&promoted.doc.id, &edited, &opened.doc.content_hash)
        .unwrap();
    assert_eq!(on_disk(&docs), edited, "the file has what the editor saved");
    assert_eq!(
        saved.content_hash,
        crate::store::docfiles::hash(edited.as_bytes())
    );
    // And it is found by search.
    assert_eq!(services.search("celebrate", None).unwrap().len(), 1);

    // Going back: the doc goes to the trash and the note returns.
    let back = services
        .notes_unpromote(&note.id, &promoted.doc.id)
        .unwrap();
    assert_eq!(back.title, "Launch plan");
    assert!(services.docs_list(Some(&space)).unwrap().is_empty());
}

/// Flow 4: someone else edits the file while the doc is open -> a conflict, and no data is lost.
#[test]
fn an_edit_from_another_program_is_never_overwritten() {
    let (services, _, docs) = services();
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;
    let doc = services
        .docs_create(crate::domain::model::NewDoc {
            space_id: space,
            title: "Notes".into(),
            content: Some("# Notes\n\noriginal\n".into()),
        })
        .unwrap();
    let opened = services.docs_read(&doc.id).unwrap();

    // Another editor saves the file.
    let (folder, file) = doc.path.split_once('/').unwrap();
    docs.files
        .write_atomic(folder, file, b"# Notes\n\nwritten elsewhere\n")
        .unwrap();

    let refused = services.docs_save(&doc.id, "# Notes\n\nmy edit\n", &opened.doc.content_hash);
    assert_eq!(
        refused,
        Err(AppError::Conflict {
            entity: Entity::Doc
        })
    );
    assert_eq!(
        fs::read_to_string(docs.files.path(folder, file).unwrap()).unwrap(),
        "# Notes\n\nwritten elsewhere\n",
        "their text is still there"
    );

    // Reloading gives the new text and a hash that saves again.
    let reloaded = services.docs_read(&doc.id).unwrap();
    assert!(reloaded.content.contains("written elsewhere"));
    services
        .docs_save(
            &doc.id,
            "# Notes\n\nmerged by hand\n",
            &reloaded.doc.content_hash,
        )
        .unwrap();
}

/// Flow 5: a reminder fires -> it waits -> snooze -> it fires again -> done.
#[test]
fn a_reminder_fires_waits_is_snoozed_fires_again_and_is_done() {
    let (services, clock, _docs) = services();
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;
    let todo = services
        .todos_create(NewTodo {
            space_id: space,
            title: "send invoice".into(),
            notes: None,
            due_date: None,
            due_time: None,
        })
        .unwrap();
    let reminder = services
        .reminders_create(NewReminder {
            target: Some(ReminderTarget {
                kind: TargetKind::Todo,
                id: todo.id.clone(),
            }),
            title: None,
            date: "2026-12-16".into(),
            time: "10:30".into(),
            repeat: RepeatKind::None,
            repeat_days: 0,
        })
        .unwrap();
    assert_eq!(reminder.title, "send invoice");

    assert!(services.reminders_fire_due().unwrap().is_empty(), "not yet");
    clock.advance(Duration::minutes(30));
    let fired = services.reminders_fire_due().unwrap();
    assert_eq!((fired.len(), fired[0].late), (1, false));
    assert!(
        services.reminders_fire_due().unwrap().is_empty(),
        "only once"
    );
    assert_eq!(
        services.reminders_list(None).unwrap()[0].state,
        ReminderState::Notified
    );

    // Snooze for an hour: quiet, then it fires again.
    services
        .reminders_snooze(&reminder.id, SnoozePreset::OneHour)
        .unwrap();
    clock.advance(Duration::minutes(59));
    assert!(services.reminders_fire_due().unwrap().is_empty());
    clock.advance(Duration::minutes(2));
    assert_eq!(services.reminders_fire_due().unwrap().len(), 1);

    // Completing the todo silences the reminder; reopening brings it back; done ends it.
    services.todos_set_done(&todo.id, true).unwrap();
    assert!(services.reminders_list(None).unwrap().is_empty());
    services.todos_set_done(&todo.id, false).unwrap();
    assert_eq!(services.reminders_list(None).unwrap().len(), 1);
    assert_eq!(services.reminders_done(&reminder.id).unwrap(), None);
    assert!(services.reminders_list(None).unwrap().is_empty());
}

/// Flow 6: export everything -> wipe -> import -> the same data.
#[test]
fn export_wipe_import_gives_the_same_data_and_search_still_works() {
    let (source, _, _source_docs) = services();
    let space = source
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;
    source
        .todos_quick_add(&space, "call vendor tomorrow 9am")
        .unwrap();
    source
        .notes_create(NewNote {
            space_id: space.clone(),
            title: Some("Ideas".into()),
            body: Some("café ☕".into()),
        })
        .unwrap();
    source
        .docs_create(crate::domain::model::NewDoc {
            space_id: space.clone(),
            title: "Plan".into(),
            content: Some("# Plan\r\n\r\nunique-needle\r\n".into()),
        })
        .unwrap();

    let parent = std::env::temp_dir().join(format!("pewit-journey-{}", std::process::id()));
    fs::create_dir_all(&parent).unwrap();
    let exported = source.export_all(&parent).unwrap();
    assert_eq!((exported.todos, exported.notes, exported.docs), (1, 1, 1));

    // "Wipe": a brand new Pewit with nothing in it.
    let (fresh, _, _fresh_docs) = services();
    let folder = fs::read_dir(&parent)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let summary = fresh.import_from(&folder, true).unwrap();
    assert_eq!(
        (summary.todos.added, summary.notes.added, summary.docs.added),
        (1, 1, 1)
    );

    assert_eq!(
        source
            .todos_list(&TodoQuery {
                space_id: None,
                view: TodoView::All,
                include_done: true
            })
            .unwrap(),
        fresh
            .todos_list(&TodoQuery {
                space_id: None,
                view: TodoView::All,
                include_done: true
            })
            .unwrap()
    );
    assert_eq!(
        source.notes_list(None).unwrap(),
        fresh.notes_list(None).unwrap()
    );
    let doc = fresh.docs_list(None).unwrap().remove(0);
    assert_eq!(
        fresh.docs_read(&doc.id).unwrap().content,
        "# Plan\r\n\r\nunique-needle\r\n"
    );
    assert_eq!(fresh.search("unique-needle", None).unwrap().len(), 1);
    fs::remove_dir_all(parent).unwrap();
}
