//! Spaces: create, rename, recolor, reorder, archive.

use super::Services;
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{NewSpace, Space, SpaceColor, SpacePatch};
use crate::domain::ordering::{MovePlan, STEP, plan_move, position_between};
use crate::domain::validation;
use crate::store::spaces as store;

/// The first color no active Space uses yet, so new Spaces look different from each other.
fn next_color(active: &[Space]) -> SpaceColor {
    SpaceColor::ALL
        .into_iter()
        .find(|color| active.iter().all(|space| space.color != *color))
        .unwrap_or_else(|| SpaceColor::ALL[active.len() % SpaceColor::ALL.len()])
}

fn existing(tx: &rusqlite::Connection, id: &str) -> Result<Space, AppError> {
    store::get(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Space))
}

impl Services {
    pub fn spaces_list(&self, include_archived: bool) -> Result<Vec<Space>, AppError> {
        self.read(|conn, _| Ok(store::list(conn, include_archived)?))
    }

    pub fn spaces_create(&self, new: NewSpace) -> Result<Space, AppError> {
        let name = validation::space_name(&new.name)?;
        self.write(|tx, moment, ids| {
            let color = match new.color {
                Some(color) => color,
                None => next_color(&store::list(tx, false)?),
            };
            let position = position_between(store::max_position(tx)?, None).unwrap_or(STEP);
            let space = Space {
                id: ids.new_id(),
                name,
                color,
                position,
                archived: false,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            };
            store::insert(tx, &space)?;
            Ok(space)
        })
    }

    pub fn spaces_update(&self, id: &str, patch: SpacePatch) -> Result<Space, AppError> {
        let name = patch
            .name
            .as_deref()
            .map(validation::space_name)
            .transpose()?;
        self.write(|tx, moment, _| {
            let mut space = existing(tx, id)?;
            if let Some(name) = name {
                space.name = name;
            }
            if let Some(color) = patch.color {
                space.color = color;
            }
            space.updated_at = moment.now_ms;
            store::update(tx, id, &space.name, space.color, moment.now_ms)?;
            Ok(space)
        })
    }

    /// Puts the Space right after `after` (or first when `after` is `None`) among the active ones.
    pub fn spaces_move(&self, id: &str, after: Option<&str>) -> Result<Space, AppError> {
        self.write(|tx, moment, _| {
            existing(tx, id)?;
            let plan = plan_move(&store::active_positions(tx)?, id, after)
                .ok_or_else(|| AppError::invalid(Field::Position, Reason::Invalid))?;
            match plan {
                MovePlan::Set(position) => store::set_position(tx, id, position, moment.now_ms)?,
                MovePlan::Renumber(all) => {
                    for (space_id, position) in all {
                        store::set_position(tx, &space_id, position, moment.now_ms)?;
                    }
                }
            }
            existing(tx, id)
        })
    }

    /// Archiving hides a Space but keeps everything in it. The last active Space cannot go.
    pub fn spaces_set_archived(&self, id: &str, archived: bool) -> Result<Space, AppError> {
        self.write(|tx, moment, _| {
            let space = existing(tx, id)?;
            if archived && !space.archived && store::active_positions(tx)?.len() <= 1 {
                return Err(AppError::invalid(Field::Space, Reason::LastOne));
            }
            store::set_archived(tx, id, archived.then_some(moment.now_ms), moment.now_ms)?;
            existing(tx, id)
        })
    }

    /// On the very first run: "Personal" and "Work" (in Indonesian when the language is).
    pub fn ensure_default_spaces(&self, language: &str) -> Result<Vec<Space>, AppError> {
        if self.read(|conn, _| Ok(store::count_all(conn)?))? > 0 {
            return Ok(Vec::new());
        }
        let names: [(&str, SpaceColor); 2] = if language.to_lowercase().starts_with("id") {
            [("Pribadi", SpaceColor::Butter), ("Kerja", SpaceColor::Sage)]
        } else {
            [("Personal", SpaceColor::Butter), ("Work", SpaceColor::Sage)]
        };
        names
            .into_iter()
            .map(|(name, color)| {
                self.spaces_create(NewSpace {
                    name: name.to_owned(),
                    color: Some(color),
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::testing::fixture;

    fn new(name: &str) -> NewSpace {
        NewSpace {
            name: name.into(),
            color: None,
        }
    }

    fn names(spaces: &[Space]) -> Vec<&str> {
        spaces.iter().map(|space| space.name.as_str()).collect()
    }

    #[test]
    fn a_new_space_is_cleaned_ordered_and_given_a_free_color() {
        let (services, clock) = fixture();
        let work = services.spaces_create(new("  Work \n ")).unwrap();
        let home = services.spaces_create(new("Home")).unwrap();

        assert_eq!(work.name, "Work");
        assert_eq!(work.id, "id-1");
        assert_ne!(
            work.color, home.color,
            "each new Space gets a color nobody uses"
        );
        assert!(work.position < home.position);
        assert_eq!(work.created_at, clock.now_ms_for_test());
        assert_eq!(
            names(&services.spaces_list(false).unwrap()),
            ["Work", "Home"]
        );
    }

    #[test]
    fn a_bad_name_is_refused_with_the_field_named() {
        let (services, _) = fixture();
        assert_eq!(
            services.spaces_create(new("   ")),
            Err(AppError::invalid(Field::Name, Reason::Empty))
        );
        assert_eq!(
            services.spaces_create(new(&"x".repeat(61))),
            Err(AppError::invalid(Field::Name, Reason::TooLong))
        );
        assert!(
            services.spaces_list(true).unwrap().is_empty(),
            "nothing was saved"
        );
    }

    #[test]
    fn rename_and_recolor_change_only_what_is_asked() {
        let (services, clock) = fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: Some(SpaceColor::Sage),
            })
            .unwrap();
        clock.advance(crate::domain::civil::minutes(5));

        let renamed = services
            .spaces_update(
                &space.id,
                SpacePatch {
                    name: Some(" Office ".into()),
                    color: None,
                },
            )
            .unwrap();
        assert_eq!(
            (renamed.name.as_str(), renamed.color),
            ("Office", SpaceColor::Sage)
        );
        assert!(renamed.updated_at > space.updated_at);

        let recolored = services
            .spaces_update(
                &space.id,
                SpacePatch {
                    name: None,
                    color: Some(SpaceColor::Rose),
                },
            )
            .unwrap();
        assert_eq!(
            (recolored.name.as_str(), recolored.color),
            ("Office", SpaceColor::Rose)
        );
    }

    #[test]
    fn updating_a_missing_space_or_with_a_bad_name_fails_cleanly() {
        let (services, _) = fixture();
        assert_eq!(
            services.spaces_update("nope", SpacePatch::default()),
            Err(AppError::not_found(Entity::Space))
        );
        let space = services.spaces_create(new("A")).unwrap();
        assert_eq!(
            services.spaces_update(
                &space.id,
                SpacePatch {
                    name: Some(String::new()),
                    color: None
                }
            ),
            Err(AppError::invalid(Field::Name, Reason::Empty))
        );
        assert_eq!(services.spaces_list(false).unwrap()[0].name, "A");
    }

    #[test]
    fn spaces_can_be_reordered() {
        let (services, _) = fixture();
        let a = services.spaces_create(new("A")).unwrap();
        let b = services.spaces_create(new("B")).unwrap();
        let c = services.spaces_create(new("C")).unwrap();

        services.spaces_move(&c.id, None).unwrap();
        assert_eq!(
            names(&services.spaces_list(false).unwrap()),
            ["C", "A", "B"]
        );
        services.spaces_move(&c.id, Some(&a.id)).unwrap();
        assert_eq!(
            names(&services.spaces_list(false).unwrap()),
            ["A", "C", "B"]
        );
        services.spaces_move(&a.id, Some(&b.id)).unwrap();
        assert_eq!(
            names(&services.spaces_list(false).unwrap()),
            ["C", "B", "A"]
        );
    }

    #[test]
    fn moving_many_times_to_the_same_spot_renumbers_instead_of_failing() {
        let (services, _) = fixture();
        let first = services.spaces_create(new("first")).unwrap();
        let spaces: Vec<Space> = (0..12)
            .map(|i| services.spaces_create(new(&format!("s{i}"))).unwrap())
            .collect();
        // Squeeze every other Space between "first" and the one that follows it, again and again.
        for space in &spaces {
            services.spaces_move(&space.id, Some(&first.id)).unwrap();
        }
        let listed = services.spaces_list(false).unwrap();
        assert_eq!(listed.len(), 13);
        assert_eq!(listed[0].name, "first");
        assert_eq!(
            listed[1].name, "s11",
            "the last one moved is right after the anchor"
        );
        let positions: Vec<i64> = listed.iter().map(|s| s.position).collect();
        assert!(
            positions.windows(2).all(|pair| pair[0] < pair[1]),
            "positions stay strictly increasing"
        );
    }

    #[test]
    fn nonsense_moves_are_refused() {
        let (services, _) = fixture();
        let a = services.spaces_create(new("A")).unwrap();
        assert_eq!(
            services.spaces_move(&a.id, Some("ghost")),
            Err(AppError::invalid(Field::Position, Reason::Invalid))
        );
        assert_eq!(
            services.spaces_move("ghost", None),
            Err(AppError::not_found(Entity::Space))
        );
    }

    #[test]
    fn archiving_hides_a_space_and_the_last_one_cannot_be_archived() {
        let (services, _) = fixture();
        let a = services.spaces_create(new("A")).unwrap();
        let b = services.spaces_create(new("B")).unwrap();

        let archived = services.spaces_set_archived(&a.id, true).unwrap();
        assert!(archived.archived);
        assert_eq!(names(&services.spaces_list(false).unwrap()), ["B"]);
        assert_eq!(names(&services.spaces_list(true).unwrap()), ["A", "B"]);

        assert_eq!(
            services.spaces_set_archived(&b.id, true),
            Err(AppError::invalid(Field::Space, Reason::LastOne))
        );
        assert!(!services.spaces_set_archived(&a.id, false).unwrap().archived);
        assert_eq!(names(&services.spaces_list(false).unwrap()), ["A", "B"]);
    }

    #[test]
    fn default_spaces_are_made_once_in_the_users_language() {
        let (services, _) = fixture();
        let made = services.ensure_default_spaces("id-ID").unwrap();
        assert_eq!(names(&made), ["Pribadi", "Kerja"]);
        assert!(
            services.ensure_default_spaces("en").unwrap().is_empty(),
            "never twice"
        );

        let (english, _) = fixture();
        assert_eq!(
            names(&english.ensure_default_spaces("en-US").unwrap()),
            ["Personal", "Work"]
        );
    }

    #[test]
    fn default_spaces_are_not_made_when_the_user_already_has_spaces() {
        let (services, _) = fixture();
        let own = services.spaces_create(new("Mine")).unwrap();
        services.spaces_set_archived(&own.id, false).unwrap();
        assert!(services.ensure_default_spaces("en").unwrap().is_empty());
        assert_eq!(names(&services.spaces_list(true).unwrap()), ["Mine"]);
    }
}
