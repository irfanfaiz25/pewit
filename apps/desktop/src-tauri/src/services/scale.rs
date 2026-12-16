//! The data side of the performance budget (`docs/PRODUCT.md`, 10J): a Space with 5,000 todos must
//! load, count and change in bulk well inside a frame budget on the author's Mac. Timings are
//! asserted loosely (debug builds on a shared CI runner are slow); the release numbers are in
//! `docs/PERFORMANCE.md`.

use std::time::{Duration, Instant};

use super::Services;
use super::testing::fixture;
use crate::domain::model::{NewSpace, NewTodo, TodoBulk, TodoQuery, TodoView};
use crate::domain::validation::MAX_BULK;

const TODOS: usize = 5_000;

// ⌘A on the whole list must fit in one bulk change.
const _: () = assert!(MAX_BULK >= TODOS);
/// Generous on purpose: a debug build is about ten times slower than a release one.
const BUDGET: Duration = Duration::from_millis(1_500);

fn timed<T>(label: &str, work: impl FnOnce() -> T) -> T {
    let started = Instant::now();
    let value = work();
    let took = started.elapsed();
    eprintln!("{label}: {} ms", took.as_millis());
    assert!(took < BUDGET, "{label} took {} ms", took.as_millis());
    value
}

fn seeded() -> (Services, String, Vec<String>) {
    let (services, _) = fixture();
    let space = services
        .spaces_create(NewSpace {
            name: "Big".into(),
            color: None,
        })
        .unwrap()
        .id;
    let ids = (0..TODOS)
        .map(|n| {
            services
                .todos_create(NewTodo {
                    space_id: space.clone(),
                    title: format!("Task {n:04}"),
                    notes: None,
                    due_date: (n % 3 == 0).then(|| "2026-12-20".into()),
                    due_time: None,
                })
                .unwrap()
                .id
        })
        .collect();
    (services, space, ids)
}

#[test]
fn five_thousand_todos_load_count_and_change_together_in_time() {
    let (services, space, ids) = seeded();
    let query = TodoQuery {
        space_id: Some(space.clone()),
        view: TodoView::All,
        include_done: true,
    };

    let listed = timed("list 5,000", || services.todos_list(&query).unwrap());
    assert_eq!(listed.len(), TODOS);
    timed("counts", || services.todos_counts(Some(&space)).unwrap());
    timed("steps counts", || {
        services.steps_counts(Some(&space)).unwrap()
    });
    timed("series badges", || {
        services.series_badges(Some(&space)).unwrap()
    });

    // ⌘A then complete: every todo on screen in one change, one undo.
    let before = timed("complete 5,000", || {
        services
            .todos_bulk(TodoBulk::SetDone {
                ids: ids.clone(),
                done: true,
            })
            .unwrap()
    });
    assert_eq!(before.len(), TODOS);
    assert_eq!(
        services.todos_counts(Some(&space)).unwrap().done,
        TODOS as i64
    );
    timed("undo 5,000", || {
        services
            .todos_bulk(TodoBulk::SetDone { ids, done: false })
            .unwrap()
    });
    assert_eq!(
        services.todos_counts(Some(&space)).unwrap().open,
        TODOS as i64
    );
}
