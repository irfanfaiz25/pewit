//! Manual ordering with integer positions that leave gaps, so moving one item rewrites one row.

/// Distance between neighbours when positions are (re)assigned.
pub const STEP: i64 = 1024;

/// A position between two neighbours, or `None` when there is no room left between them and the
/// list has to be renumbered first (`rebalanced`).
pub fn position_between(previous: Option<i64>, next: Option<i64>) -> Option<i64> {
    match (previous, next) {
        (None, None) => Some(STEP),
        (Some(previous), None) => previous.checked_add(STEP),
        (None, Some(next)) => next.checked_sub(STEP),
        (Some(previous), Some(next)) => {
            let gap = next.checked_sub(previous)?;
            (gap >= 2).then(|| previous + gap / 2)
        }
    }
}

/// Fresh, evenly spaced positions for a list of `count` items.
pub fn rebalanced(count: usize) -> Vec<i64> {
    (1..=count)
        .map(|index| i64::try_from(index).map_or(i64::MAX, |index| index.saturating_mul(STEP)))
        .collect()
}

/// What it takes to move one item in an ordered list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MovePlan {
    /// Only the moved item changes: it gets this position.
    Set(i64),
    /// There was no room: every item gets a new position, in the new order.
    Renumber(Vec<(String, i64)>),
}

/// Plans moving `moving` so that it comes right after `after` (or first when `after` is `None`).
/// `items` are the current items with their positions, in order. Returns `None` when `moving` or
/// `after` is not in the list, or when an item is asked to go after itself.
pub fn plan_move(items: &[(String, i64)], moving: &str, after: Option<&str>) -> Option<MovePlan> {
    if after == Some(moving) || !items.iter().any(|(id, _)| id == moving) {
        return None;
    }
    let others: Vec<&(String, i64)> = items.iter().filter(|(id, _)| id != moving).collect();
    // Index in `others` of the item that will be in front of the moved one.
    let previous_index = match after {
        Some(after) => Some(others.iter().position(|(id, _)| id == after)?),
        None => None,
    };
    let previous = previous_index.map(|index| others[index].1);
    let next = others
        .get(previous_index.map_or(0, |index| index + 1))
        .map(|(_, position)| *position);
    if let Some(position) = position_between(previous, next) {
        return Some(MovePlan::Set(position));
    }

    let insert_at = previous_index.map_or(0, |index| index + 1);
    let mut order: Vec<String> = others.iter().map(|(id, _)| id.clone()).collect();
    order.insert(insert_at, moving.to_owned());
    Some(MovePlan::Renumber(
        order.into_iter().zip(rebalanced(items.len())).collect(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(items: &[(&str, i64)]) -> Vec<(String, i64)> {
        items
            .iter()
            .map(|(id, position)| ((*id).to_owned(), *position))
            .collect()
    }

    #[test]
    fn moving_to_the_front_goes_before_the_first_item() {
        let items = list(&[("a", 1024), ("b", 2048), ("c", 3072)]);
        assert_eq!(plan_move(&items, "c", None), Some(MovePlan::Set(0)));
    }

    #[test]
    fn moving_after_an_item_goes_between_it_and_the_next() {
        let items = list(&[("a", 1024), ("b", 2048), ("c", 3072)]);
        assert_eq!(plan_move(&items, "a", Some("b")), Some(MovePlan::Set(2560)));
        assert_eq!(plan_move(&items, "a", Some("c")), Some(MovePlan::Set(4096)));
    }

    #[test]
    fn the_moved_item_is_ignored_when_looking_for_neighbours() {
        let items = list(&[("a", 1024), ("b", 2048), ("c", 3072)]);
        // After "a", "b" is the moved one, so the neighbour is "c": between 1024 and 3072.
        assert_eq!(plan_move(&items, "b", Some("a")), Some(MovePlan::Set(2048)));
    }

    #[test]
    fn no_room_renumbers_everything_in_the_new_order() {
        let items = list(&[("a", 10), ("b", 11), ("c", 12)]);
        assert_eq!(
            plan_move(&items, "c", Some("a")),
            Some(MovePlan::Renumber(vec![
                ("a".into(), 1024),
                ("c".into(), 2048),
                ("b".into(), 3072),
            ]))
        );
        assert_eq!(
            plan_move(&items, "c", None),
            Some(MovePlan::Set(10 - STEP)),
            "room in front"
        );
    }

    #[test]
    fn nonsense_requests_give_no_plan() {
        let items = list(&[("a", 1024), ("b", 2048)]);
        assert_eq!(plan_move(&items, "x", None), None, "unknown item");
        assert_eq!(plan_move(&items, "a", Some("x")), None, "unknown anchor");
        assert_eq!(plan_move(&items, "a", Some("a")), None, "after itself");
        assert_eq!(plan_move(&[], "a", None), None, "empty list");
    }

    #[test]
    fn a_single_item_can_be_moved_to_the_front() {
        let items = list(&[("a", 1024)]);
        assert_eq!(plan_move(&items, "a", None), Some(MovePlan::Set(STEP)));
    }

    #[test]
    fn an_empty_list_starts_at_one_step() {
        assert_eq!(position_between(None, None), Some(STEP));
    }

    #[test]
    fn appending_and_prepending_use_a_step() {
        assert_eq!(position_between(Some(2048), None), Some(2048 + STEP));
        assert_eq!(position_between(None, Some(1024)), Some(0));
    }

    #[test]
    fn between_two_neighbours_takes_the_middle() {
        assert_eq!(position_between(Some(1024), Some(2048)), Some(1536));
        assert_eq!(position_between(Some(10), Some(12)), Some(11));
    }

    #[test]
    fn no_room_means_the_list_must_be_renumbered() {
        assert_eq!(position_between(Some(10), Some(11)), None);
        assert_eq!(position_between(Some(10), Some(10)), None);
        assert_eq!(position_between(Some(10), Some(9)), None);
    }

    #[test]
    fn extreme_values_do_not_overflow() {
        assert_eq!(position_between(Some(i64::MAX), None), None);
        assert_eq!(position_between(None, Some(i64::MIN)), None);
        assert_eq!(position_between(Some(i64::MIN), Some(i64::MAX)), None);
    }

    #[test]
    fn renumbering_spaces_items_evenly_and_in_order() {
        assert_eq!(rebalanced(3), [1024, 2048, 3072]);
        assert!(rebalanced(0).is_empty());
    }

    #[test]
    fn repeated_inserts_at_the_same_spot_eventually_ask_for_a_renumber() {
        let (previous, mut next) = (Some(0), 1024);
        let mut steps = 0;
        while let Some(position) = position_between(previous, Some(next)) {
            next = position;
            steps += 1;
            assert!(steps < 64, "must terminate");
        }
        assert!(
            steps >= 9,
            "a gap of 1024 allows several inserts, got {steps}"
        );
    }
}
