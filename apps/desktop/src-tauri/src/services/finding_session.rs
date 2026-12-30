//! The testing session (21I, D-190): the Space and project the next findings go to, kept as one setting.

use rusqlite::Connection;

use super::{Moment, Services};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::session::{Stored, TestingSession};
use crate::store::{findings, projects, settings, spaces};

const KEY: &str = "testing_session";

/// The names of its Space and project, or `None` when one of them is not there any more.
fn names(
    conn: &Connection,
    session: &Stored,
) -> Result<Option<(String, Option<String>)>, AppError> {
    let live = spaces::list(conn, false)?;
    let Some(space) = live.into_iter().find(|one| one.id == session.space_id) else {
        return Ok(None);
    };
    let Some(id) = &session.project_id else {
        return Ok(Some((space.name, None)));
    };
    Ok(projects::get(conn, id)?
        .filter(|project| project.space_id == session.space_id)
        .map(|project| (space.name, Some(project.name))))
}

/// What is stored. Something nobody can read is no session.
fn stored(conn: &Connection) -> Result<Option<Stored>, AppError> {
    Ok(settings::get(conn, KEY)?.and_then(|text| serde_json::from_str(&text).ok()))
}

fn keep(conn: &Connection, session: Option<&Stored>) -> Result<(), AppError> {
    match session {
        Some(session) => {
            let text = serde_json::to_string(session).map_err(AppError::storage)?;
            settings::set(conn, KEY, &text)?;
        }
        None => settings::remove(conn, KEY)?,
    }
    Ok(())
}

/// The session as it is now: over when it was quiet for too long, gone when its place is, or when there is nothing to
/// tell about its end.
fn current(
    conn: &Connection,
    now: i64,
    card_open: bool,
) -> Result<Option<(Stored, TestingSession)>, AppError> {
    let Some(session) = stored(conn)? else {
        return Ok(None);
    };
    let names = names(conn, &session)?;
    let Some(session) = session.settled(now, card_open, names.is_some()) else {
        return Ok(None);
    };
    let Some((space_name, project_name)) = names else {
        return Ok(None);
    };
    shown(conn, session, space_name, project_name)
}

fn shown(
    conn: &Connection,
    session: Stored,
    space_name: String,
    project_name: Option<String>,
) -> Result<Option<(Stored, TestingSession)>, AppError> {
    let tally = findings::tally(
        conn,
        &session.space_id,
        session.project_id.as_deref(),
        session.started_at,
        session.ended_at,
    )?;
    if !session.is_on() && tally.is_empty() {
        return Ok(None);
    }
    let view = TestingSession {
        space_id: session.space_id.clone(),
        space_name,
        project_id: session.project_id.clone(),
        project_name,
        started_at: session.started_at,
        ended_at: session.ended_at,
        findings: tally.findings,
        urgent: tally.urgent,
        drafts: tally.drafts,
    };
    Ok(Some((session, view)))
}

/// Where a new finding goes because of a session that is on, which it keeps on.
pub(super) fn place_for_new(
    conn: &Connection,
    moment: &Moment,
) -> Result<Option<(String, Option<String>)>, AppError> {
    if stored(conn)?.is_none() {
        return Ok(None);
    }
    let mut session = current(conn, moment.now_ms, false)?.map(|(session, _)| session);
    if let Some(on) = session.as_mut().filter(|one| one.is_on()) {
        on.last_at = moment.now_ms;
    }
    // Its end is written too, so that the finding that comes now is not counted with it.
    keep(conn, session.as_ref())?;
    Ok(session
        .filter(Stored::is_on)
        .map(|one| (one.space_id, one.project_id)))
}

impl Services {
    /// The session, or the end of the last one. Stores what has become of it, but writes only when that is something new.
    pub fn testing_session(&self, card_open: bool) -> Result<Option<TestingSession>, AppError> {
        let (same, view) = self.read(|conn, moment| {
            let before = settings::get(conn, KEY)?;
            let (session, view) = current(conn, moment.now_ms, card_open)?.unzip();
            let same = match &session {
                Some(session) => stored(conn)?.as_ref() == Some(session),
                None => before.is_none(),
            };
            Ok((same, view))
        })?;
        if same {
            return Ok(view);
        }
        self.write(|tx, moment, _| {
            let (session, view) = current(tx, moment.now_ms, card_open)?.unzip();
            keep(tx, session.as_ref())?;
            Ok(view)
        })
    }

    /// Whether there is one, or the end of one, to show. Changes nothing.
    pub(super) fn testing_shows(&self) -> Result<bool, AppError> {
        // Whether it is over does not matter here, so a card counts as open.
        self.read(|conn, moment| Ok(current(conn, moment.now_ms, true)?.is_some()))
    }

    /// Whether new findings go somewhere because of a session (the menu bar).
    pub fn testing_is_on(&self, card_open: bool) -> Result<bool, AppError> {
        Ok(self
            .testing_session(card_open)?
            .is_some_and(|session| session.ended_at.is_none()))
    }

    /// Starts one, in place of the one there is.
    pub fn testing_start(
        &self,
        space_id: String,
        project_id: Option<String>,
    ) -> Result<TestingSession, AppError> {
        self.write(|tx, moment, _| {
            let session = Stored::new(space_id, project_id, moment.now_ms);
            let Some((space, project)) = names(tx, &session)? else {
                let here = spaces::list(tx, false)?;
                return Err(if here.iter().any(|one| one.id == session.space_id) {
                    AppError::invalid(Field::Project, Reason::Invalid)
                } else {
                    AppError::not_found(Entity::Space)
                });
            };
            keep(tx, Some(&session))?;
            shown(tx, session, space, project)?
                .map(|(_, view)| view)
                .ok_or_else(|| AppError::not_found(Entity::Finding))
        })
    }

    /// Ends the session and returns what it found, or nothing when it found nothing. Doing it twice changes nothing.
    pub fn testing_finish(&self) -> Result<Option<TestingSession>, AppError> {
        self.write(|tx, moment, _| {
            if let Some(mut session) = stored(tx)?
                && session.is_on()
            {
                session.ended_at = Some(moment.now_ms);
                keep(tx, Some(&session))?;
            }
            let (session, view) = current(tx, moment.now_ms, false)?.unzip();
            keep(tx, session.as_ref())?;
            Ok(view)
        })
    }

    /// Puts the end of a session away. One that is on stays.
    pub fn testing_close(&self) -> Result<(), AppError> {
        self.write(|tx, _, _| match stored(tx)? {
            Some(session) if session.is_on() => Ok(()),
            _ => keep(tx, None),
        })
    }

    /// Ends the session when it was quiet for too long. Says whether it did.
    pub fn testing_fire_due(&self, card_open: bool) -> Result<bool, AppError> {
        let was_on = self.read(|conn, _| Ok(stored(conn)?.is_some_and(|one| one.is_on())))?;
        Ok(was_on && !self.testing_is_on(card_open)?)
    }

    pub fn testing_next_due(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, _| Ok(stored(conn)?.and_then(|one| one.due_at())))
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::domain::civil::SignedDuration;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::findings::page::Seen;
    use crate::domain::findings::session::{QUIET_MS, SHOW_END_MS};
    use crate::domain::findings::{Finding, FindingInput, FindingKind};
    use crate::domain::model::NewSpace;
    use crate::services::testing::fixture;

    struct World {
        services: Services,
        clock: Arc<FixedClock>,
        office: String,
        home: String,
        checkout: String,
    }

    fn world() -> World {
        let (services, clock) = fixture();
        let [office, home] = ["Office", "Home"].map(|name| {
            let new = NewSpace {
                name: name.into(),
                color: None,
            };
            services.spaces_create(new).unwrap().id
        });
        let checkout = services
            .projects_create(&office, "Checkout baru")
            .unwrap()
            .id;
        World {
            services,
            clock,
            office,
            home,
            checkout,
        }
    }

    impl World {
        fn start(&self) -> TestingSession {
            self.services
                .testing_start(self.office.clone(), Some(self.checkout.clone()))
                .unwrap()
        }

        fn wait(&self, ms: i64) {
            self.clock.advance(SignedDuration::from_millis(ms));
        }

        /// While the panel shows the other Space.
        fn draft(&self) -> Finding {
            self.services
                .findings_draft(Some(&self.home), Seen::default(), None)
                .unwrap()
        }

        fn save(&self, draft: &Finding, change: impl FnOnce(&mut FindingInput)) {
            let mut input = FindingInput {
                space_id: draft.space_id.clone(),
                project_id: draft.project_id.clone(),
                kind: FindingKind::Issue,
                urgent: false,
                title: "Total".into(),
                expected: String::new(),
                address: String::new(),
                page_title: String::new(),
                system: String::new(),
                pictures: vec![],
                draft: false,
            };
            change(&mut input);
            self.services.findings_save(&draft.id, input).unwrap();
        }

        fn now(&self) -> Option<TestingSession> {
            self.services.testing_session(false).unwrap()
        }
    }

    #[test]
    fn every_new_finding_goes_there_until_it_ends() {
        let w = world();
        let started = w.start();
        assert_eq!(started.project_name.as_deref(), Some("Checkout baru"));
        assert_eq!(
            (started.space_name.as_str(), started.findings),
            ("Office", 0)
        );
        for _ in 0..10 {
            let draft = w.draft();
            assert_eq!(draft.project_id.as_deref(), Some(w.checkout.as_str()));
            w.save(&draft, |_| {});
            w.wait(1000);
        }
        assert_eq!(w.now().unwrap().findings, 10);
        let end = w.services.testing_finish().unwrap().unwrap();
        assert_eq!((end.findings, end.ended_at.is_some()), (10, true));
        assert_eq!(w.draft().space_id, w.home, "as without a session");
        assert_eq!(w.now().unwrap().findings, 10, "a later one does not count");
    }

    #[test]
    fn a_session_can_have_no_project() {
        let w = world();
        w.save(&w.draft(), |_| {});
        w.services.testing_start(w.home.clone(), None).unwrap();
        let project = w.services.projects_create(&w.home, "House").unwrap().id;
        w.save(&w.draft(), |input| input.project_id = Some(project));
        assert_eq!(
            w.draft().project_id,
            None,
            "not the project of the last one"
        );
    }

    #[test]
    fn the_end_counts_what_is_there() {
        let w = world();
        w.save(&w.draft(), |_| {});
        w.wait(1000);
        w.start();
        w.save(&w.draft(), |input| input.urgent = true);
        w.save(&w.draft(), |_| {});
        let moved = w.draft();
        w.save(&moved, |input| input.project_id = None);
        let deleted = w.draft();
        w.save(&deleted, |_| {});
        w.services.findings_delete(&deleted.id).unwrap();
        w.services.findings_discard(&w.draft().id).unwrap();
        w.draft();
        w.wait(1);
        let end = w.services.testing_finish().unwrap().unwrap();
        assert_eq!((end.findings, end.urgent, end.drafts), (2, 1, 1));
        assert_eq!(w.services.testing_finish().unwrap(), Some(end), "twice");
        w.services.testing_close().unwrap();
        assert_eq!(w.now(), None);
    }

    #[test]
    fn one_that_found_nothing_just_ends() {
        let w = world();
        w.start();
        assert_eq!(w.services.testing_finish().unwrap(), None);
        assert_eq!(w.now(), None);
        assert!(!w.services.findings_any().unwrap());
    }

    #[test]
    fn it_ends_by_itself_when_it_is_quiet() {
        let w = world();
        w.start();
        w.wait(QUIET_MS - 1);
        w.save(&w.draft(), |_| {});
        assert_eq!(
            w.services.testing_next_due().unwrap(),
            Some(w.clock.now_ms_for_test() + QUIET_MS)
        );
        w.wait(QUIET_MS - 1);
        assert!(!w.services.testing_fire_due(false).unwrap());
        w.wait(1);
        assert!(
            !w.services.testing_fire_due(true).unwrap(),
            "a card is open"
        );
        w.wait(QUIET_MS);
        assert!(w.services.testing_fire_due(false).unwrap());
        assert!(!w.services.testing_fire_due(false).unwrap(), "told once");
        assert_eq!(w.services.testing_next_due().unwrap(), None);
        assert_eq!(w.now().unwrap().findings, 1);
        assert_eq!(w.draft().space_id, w.home);
        w.wait(SHOW_END_MS);
        assert_eq!(w.now(), None);
    }

    #[test]
    fn a_finding_after_a_quiet_time_does_not_go_there() {
        let w = world();
        w.start();
        w.wait(QUIET_MS);
        let late = w.draft();
        assert_eq!(late.space_id, w.home, "though nobody looked meanwhile");
        assert_eq!(w.now(), None, "it had found nothing");
    }

    #[test]
    fn a_finding_after_the_end_is_not_counted_though_it_lands_in_the_same_place() {
        let w = world();
        w.start();
        w.save(&w.draft(), |_| {});
        w.wait(QUIET_MS);
        let late = w
            .services
            .findings_draft(Some(&w.office), Seen::default(), None)
            .unwrap();
        assert_eq!(late.project_id.as_deref(), Some(w.checkout.as_str()));
        w.wait(1);
        let end = w.now().unwrap();
        assert_eq!((end.findings, end.drafts), (1, 0));
    }

    #[test]
    fn it_goes_with_its_project_or_space() {
        let w = world();
        w.start();
        w.services.projects_rename(&w.checkout, "Checkout").unwrap();
        assert_eq!(w.now().unwrap().project_name.as_deref(), Some("Checkout"));
        w.services.projects_delete(&w.checkout).unwrap();
        assert_eq!(w.draft().space_id, w.home);
        assert_eq!(w.now(), None);
        w.services.testing_start(w.office.clone(), None).unwrap();
        w.services.spaces_set_archived(&w.office, true).unwrap();
        assert_eq!(w.now(), None);
        w.services.spaces_set_archived(&w.office, false).unwrap();
        assert_eq!(w.now(), None, "it does not come back");
    }

    #[test]
    fn it_needs_a_place_that_exists() {
        let w = world();
        assert_eq!(
            w.services.testing_start("nowhere".into(), None),
            Err(AppError::not_found(Entity::Space))
        );
        assert_eq!(
            w.services
                .testing_start(w.home.clone(), Some(w.checkout.clone())),
            Err(AppError::invalid(Field::Project, Reason::Invalid))
        );
        assert_eq!(w.now(), None);
    }

    #[test]
    fn closing_leaves_one_that_is_on() {
        let w = world();
        w.start();
        w.services.testing_close().unwrap();
        assert!(w.services.testing_is_on(false).unwrap());
        assert!(w.services.findings_any().unwrap(), "its tab shows");
    }

    #[test]
    fn what_cannot_be_read_is_no_session() {
        let w = world();
        w.services
            .write(|tx, _, _| Ok(settings::set(tx, KEY, "{\"old\":1}")?))
            .unwrap();
        assert_eq!(w.now(), None);
        assert_eq!(w.draft().space_id, w.home);
        assert_eq!(
            w.services.read(|conn, _| Ok(settings::get(conn, KEY)?)),
            Ok(None),
            "and it is cleaned up"
        );
    }
}
