use super::*;
use crate::domain::civil::{days, hours, minutes};
use crate::domain::clock::testing::FixedClock;
use crate::domain::model::{NewSpace, NewTodo};
use crate::services::testing::fixture;

// The fixture clock: Wednesday 16 December 2026, 10:00, in a zone that is UTC.

const MON_TO_THU: u8 = 0b0001111;

fn setup() -> (Services, std::sync::Arc<FixedClock>, String) {
    let (services, clock) = fixture();
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap();
    (services, clock, space.id)
}

fn standup(spaces: Vec<String>) -> NewTemplate {
    NewTemplate {
        name: "Daily standup".into(),
        days: MON_TO_THU,
        time: "09:00".into(),
        space_ids: spaces,
        sections: vec![
            Section::Done,
            Section::Plan,
            Section::Blockers,
            Section::Notes,
        ],
        format: Format::Markdown,
    }
}

fn todo(services: &Services, space: &str, title: &str, due: Option<&str>) -> String {
    services
        .todos_create(NewTodo {
            space_id: space.into(),
            title: title.into(),
            notes: None,
            due_date: due.map(str::to_owned),
            due_time: None,
        })
        .unwrap()
        .id
}

#[test]
fn a_template_is_checked_and_cleaned() {
    let (services, _, space) = setup();
    for (new, expected) in [
        (
            NewTemplate {
                name: "  ".into(),
                ..standup(vec![])
            },
            AppError::invalid(Field::Name, Reason::Empty),
        ),
        (
            NewTemplate {
                days: 0,
                ..standup(vec![])
            },
            AppError::invalid(Field::Repeat, Reason::Invalid),
        ),
        (
            NewTemplate {
                days: 128,
                ..standup(vec![])
            },
            AppError::invalid(Field::Repeat, Reason::Invalid),
        ),
        (
            NewTemplate {
                time: "25:00".into(),
                ..standup(vec![])
            },
            AppError::invalid(Field::Due, Reason::Invalid),
        ),
        (
            NewTemplate {
                sections: vec![],
                ..standup(vec![])
            },
            AppError::invalid(Field::Body, Reason::Empty),
        ),
        (
            standup(vec!["ghost".into()]),
            AppError::not_found(Entity::Space),
        ),
    ] {
        assert_eq!(services.checkin_templates_create(new), Err(expected));
    }
    let made = services
        .checkin_templates_create(NewTemplate {
            sections: vec![Section::Plan, Section::Plan, Section::Done],
            ..standup(vec![space])
        })
        .unwrap();
    assert_eq!(
        made.sections,
        [Section::Plan, Section::Done],
        "a section once"
    );
    assert_eq!(services.checkin_templates_list().unwrap(), [made]);
}

#[test]
fn a_new_template_waits_for_its_next_time_and_fires_once_per_day() {
    let (services, clock, _) = setup();
    services.checkin_templates_create(standup(vec![])).unwrap();
    // Wednesday 10:00: today's 09:00 has passed, and does not count.
    assert!(services.checkins_fire_due().unwrap().is_empty());
    assert_eq!(
        services.checkins_next_due().unwrap(),
        Some(clock.now_ms_for_test() + hours(23).as_secs() * 1000)
    );

    clock.advance(hours(23)); // Thursday 09:00
    let made = services.checkins_fire_due().unwrap();
    assert_eq!(made.len(), 1);
    assert!(!made[0].late);
    assert!(services.checkins_fire_due().unwrap().is_empty(), "once");

    // Friday and the weekend do not run.
    clock.advance(days(1));
    clock.advance(days(2));
    assert!(services.checkins_fire_due().unwrap().is_empty());
    // Monday 09:00 does; the unsaved Thursday draft is replaced, not piled up.
    clock.advance(days(1));
    assert_eq!(services.checkins_fire_due().unwrap().len(), 1);
    assert_eq!(services.checkins_overview().unwrap().pending.len(), 1);
}

#[test]
fn an_occurrence_missed_while_asleep_fires_once_and_is_marked_late() {
    let (services, clock, _) = setup();
    services.checkin_templates_create(standup(vec![])).unwrap();
    // The Mac sleeps from Wednesday evening to Thursday 15:00: the 09:00 was missed.
    clock.advance(hours(29));
    let made = services.checkins_fire_due().unwrap();
    assert_eq!(made.len(), 1);
    assert!(made[0].late);
}

#[test]
fn a_disabled_template_stays_quiet_and_waking_it_does_not_fire_for_the_past() {
    let (services, clock, _) = setup();
    let template = services.checkin_templates_create(standup(vec![])).unwrap();
    services
        .checkin_templates_update(
            &template.id,
            TemplatePatch {
                enabled: Some(false),
                ..TemplatePatch::default()
            },
        )
        .unwrap();
    clock.advance(hours(23));
    assert!(services.checkins_fire_due().unwrap().is_empty());
    assert_eq!(services.checkins_next_due().unwrap(), None);
    services
        .checkin_templates_update(
            &template.id,
            TemplatePatch {
                enabled: Some(true),
                ..TemplatePatch::default()
            },
        )
        .unwrap();
    assert!(
        services.checkins_fire_due().unwrap().is_empty(),
        "09:00 already passed"
    );
}

#[test]
fn monday_covers_what_was_done_since_the_last_saved_checkin() {
    let (services, clock, space) = setup();
    services.checkin_templates_create(standup(vec![])).unwrap();
    let early = todo(&services, &space, "Before the standup", None);
    let late_thu = todo(&services, &space, "Thursday afternoon", None);
    let fri = todo(&services, &space, "Friday job", None);
    let sat = todo(&services, &space, "Weekend job", None);

    clock.advance(hours(23)); // Thursday 09:00
    services.todos_set_done(&early, true).unwrap(); // done at 09:00, before the check-in at 09:01
    clock.advance(minutes(1));
    let thursday = services.checkins_fire_due().unwrap().remove(0);
    assert_eq!(thursday.draft.done, ["Before the standup"]);
    services.checkins_save(&thursday.id, "en").unwrap();

    clock.advance(hours(6));
    services.todos_set_done(&late_thu, true).unwrap();
    clock.advance(days(1));
    services.todos_set_done(&fri, true).unwrap();
    clock.advance(days(1));
    services.todos_set_done(&sat, true).unwrap();
    clock.advance(days(2)); // Monday 15:00 (the 09:00 was missed)

    let monday = services.checkins_fire_due().unwrap().remove(0);
    assert_eq!(
        monday.draft.done,
        ["Thursday afternoon", "Friday job", "Weekend job"]
    );
    assert_eq!(monday.period_start, thursday.period_end);
}

#[test]
fn the_first_checkin_looks_back_to_the_last_working_day_only() {
    let (services, clock, space) = setup();
    let old = todo(&services, &space, "Long ago", None);
    services.todos_set_done(&old, true).unwrap(); // Wednesday 10:00
    clock.advance(days(5)); // Monday 21 Dec 10:00
    let template = services.checkin_templates_create(standup(vec![])).unwrap();
    let draft = services.checkins_start(&template.id).unwrap();
    // The last day it runs on before Monday is Thursday 17 Dec, so Wednesday's work is not in it.
    assert!(draft.draft.done.is_empty());
    assert_eq!(
        draft.period_start,
        clock.now_ms_for_test() - days(4).as_secs() * 1000 - hours(10).as_secs() * 1000
    );
}

#[test]
fn the_plan_has_what_is_due_overdue_or_up_next_and_blocked_work_goes_to_blockers() {
    let (services, clock, space) = setup();
    let other = services
        .spaces_create(NewSpace {
            name: "Home".into(),
            color: None,
        })
        .unwrap()
        .id;
    let today = todo(&services, &space, "Due today", Some("2026-12-16"));
    todo(&services, &space, "Overdue", Some("2026-12-10"));
    todo(&services, &space, "Later", Some("2026-12-30"));
    let next = todo(&services, &space, "Up next", None);
    services
        .todos_set_flags(
            &next,
            crate::domain::model::TodoFlags {
                up_next: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    let stuck = todo(&services, &space, "Waiting on legal", Some("2026-12-16"));
    services
        .todos_set_flags(
            &stuck,
            crate::domain::model::TodoFlags {
                blocked: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    todo(&services, &other, "Pay bill", Some("2026-12-16"));
    let finished = todo(&services, &space, "Finished", Some("2026-12-16"));
    services.todos_set_done(&finished, true).unwrap();
    let _ = today;
    // A period ends before the moment it is made, so what was done a minute ago is in it.
    clock.advance(minutes(1));

    // One Space: titles only.
    let work = services
        .checkin_templates_create(standup(vec![space.clone()]))
        .unwrap();
    let draft = services.checkins_start(&work.id).unwrap().draft;
    assert_eq!(draft.plan, ["Up next", "Overdue", "Due today"]);
    assert_eq!(draft.blockers, ["Waiting on legal"]);
    assert_eq!(draft.done, ["Finished"]);

    // All Spaces: lines say where they come from.
    let all = services.checkin_templates_create(standup(vec![])).unwrap();
    let draft = services.checkins_start(&all.id).unwrap().draft;
    assert!(draft.plan.contains(&"Pay bill (Home)".to_owned()));
    assert!(draft.plan.contains(&"Due today (Work)".to_owned()));
}

#[test]
fn editing_saving_and_the_history() {
    let (services, clock, space) = setup();
    let template = services.checkin_templates_create(standup(vec![])).unwrap();
    todo(&services, &space, "Write docs", Some("2026-12-16"));
    let draft = services.checkins_start(&template.id).unwrap();

    let edited = services
        .checkins_update_draft(
            &draft.id,
            Draft {
                done: vec!["  Shipped   it ".into(), "   ".into()],
                plan: vec!["Write docs".into()],
                blockers: vec![],
                notes: "Out on Friday".into(),
            },
        )
        .unwrap();
    assert_eq!(edited.draft.done, ["Shipped it"], "blank lines go");

    let text = services
        .checkins_render(&draft.id, Some(Format::Slack), "en")
        .unwrap();
    assert!(text.starts_with("*Done*\n• Shipped it"));
    assert!(text.contains("*Blockers*\n• Nothing"));

    clock.advance(minutes(5));
    let saved = services.checkins_save(&draft.id, "en").unwrap();
    assert!(saved.saved && saved.saved_at.is_some());
    assert!(saved.body.starts_with("## Done\n- Shipped it"));
    // Saving twice keeps the first; a saved check-in is not edited.
    assert_eq!(
        services.checkins_save(&draft.id, "en").unwrap().body,
        saved.body
    );
    assert_eq!(
        services.checkins_update_draft(&draft.id, Draft::default()),
        Err(AppError::Conflict {
            entity: Entity::Checkin
        })
    );

    let overview = services.checkins_overview().unwrap();
    assert!(overview.pending.is_empty());
    assert_eq!(overview.history.len(), 1);
    assert_eq!(overview.history[0].template_name, "Daily standup");
}

#[test]
fn a_discarded_draft_leaves_the_period_open_and_a_deleted_template_keeps_its_history() {
    let (services, clock, _) = setup();
    let template = services.checkin_templates_create(standup(vec![])).unwrap();
    let first = services.checkins_start(&template.id).unwrap();
    services.checkins_discard(&first.id).unwrap();
    clock.advance(minutes(10));
    let second = services.checkins_start(&template.id).unwrap();
    assert_eq!(
        second.period_start, first.period_start,
        "nothing was saved in between"
    );

    services.checkins_save(&second.id, "en").unwrap();
    let pending = services.checkins_start(&template.id).unwrap();
    services.checkin_templates_delete(&template.id).unwrap();
    let overview = services.checkins_overview().unwrap();
    assert!(overview.pending.iter().all(|item| item.id != pending.id));
    assert_eq!(overview.history.len(), 1, "saved ones stay");
    assert_eq!(
        services.checkins_start(&template.id),
        Err(AppError::not_found(Entity::Checkin))
    );
}

#[test]
fn the_checkin_counts_a_task_not_its_steps() {
    let (services, clock, space) = setup();
    let template = services.checkin_templates_create(standup(vec![])).unwrap();
    let launch = todo(&services, &space, "Launch", None);
    let first = services.steps_add(&launch, "write notes").unwrap();
    services.steps_add(&launch, "tag release").unwrap();

    // A ticked step is not work done, and the steps never show as lines of their own.
    services.steps_set_done(&first.id, true).unwrap();
    let draft = services.checkins_start(&template.id).unwrap();
    assert!(draft.draft.done.is_empty());
    services.checkins_discard(&draft.id).unwrap();

    services.todos_set_done(&launch, true).unwrap();
    clock.advance(minutes(1));
    let draft = services.checkins_start(&template.id).unwrap();
    assert_eq!(draft.draft.done, ["Launch"]);
}
