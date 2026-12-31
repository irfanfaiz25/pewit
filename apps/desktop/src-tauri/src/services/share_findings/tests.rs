use std::sync::Arc;

use super::*;
use crate::domain::clock::testing::FixedClock;
use crate::domain::findings::marks::{Mark, MarkKind};
use crate::domain::findings::page::Seen;
use crate::domain::findings::state::FindingAction;
use crate::domain::findings::{Finding, FindingInput, FindingKind, PictureInput, Project};
use crate::domain::model::NewSpace;
use crate::domain::share::{DAY_MS, parse_link};
use crate::native::movie::Movie;
use crate::native::picture::Format;
use crate::native::picture::testing::sample;
use crate::services::share::testing::FakeService;
use crate::services::testing::fixture;
use crate::store::finding_pictures;
use crate::store::pictures::testing::TempPictures;

pub(in crate::services) const UNTIL_DONE: FindingsLink = FindingsLink {
    days: None,
    answers: true,
    writing: false,
};

pub(in crate::services) struct World {
    pub(in crate::services) services: Services,
    pub(in crate::services) service: Arc<FakeService>,
    pub(in crate::services) clock: Arc<FixedClock>,
    pub(in crate::services) temp: TempPictures,
    pub(in crate::services) space: String,
    pub(in crate::services) project: Project,
}

pub(in crate::services) fn world() -> World {
    let (services, clock) = fixture();
    let temp = TempPictures::new();
    let service = FakeService::new(clock.now_ms_for_test());
    let services = services
        .with_pictures(temp.files.clone())
        .with_share_transport(service.clone());
    let space = services
        .spaces_create(NewSpace {
            name: "Office".into(),
            color: None,
        })
        .unwrap()
        .id;
    let project = services.projects_create(&space, "Checkout").unwrap();
    World {
        services,
        service,
        clock,
        temp,
        space,
        project,
    }
}

/// What a reader sees at the service now: the list, checked to name only pictures that are there and open.
pub(in crate::services) struct Seen4 {
    pub(in crate::services) titles: Vec<String>,
    pub(in crate::services) states: Vec<String>,
    pub(in crate::services) pictures: Vec<Vec<u8>>,
    /// The recordings, each with its pieces joined.
    pub(in crate::services) recordings: Vec<Vec<u8>>,
    pub(in crate::services) preparing: bool,
    pub(in crate::services) raw: serde_json::Value,
}

impl World {
    pub(in crate::services) fn input(
        &self,
        finding: &Finding,
        title: &str,
        marks: &[Mark],
    ) -> FindingInput {
        FindingInput {
            space_id: self.space.clone(),
            project_id: Some(self.project.id.clone()),
            kind: FindingKind::Issue,
            urgent: false,
            title: title.into(),
            expected: String::new(),
            address: "https://shop.test/cart".into(),
            page_title: String::new(),
            system: String::new(),
            pictures: finding.pictures_with(marks),
            draft: false,
        }
    }

    pub(in crate::services) fn finding(&self, title: &str) -> Finding {
        // Each a moment later, so the order is theirs.
        self.tick(jiff::SignedDuration::from_secs(1));
        let draft = self
            .services
            .findings_draft(
                Some(&self.space),
                Seen::default(),
                Some(sample(60, 40, Format::Png)),
            )
            .unwrap();
        self.save(&draft.id, title, vec![])
    }

    pub(in crate::services) fn words_only(&self, title: &str) -> Finding {
        self.tick(jiff::SignedDuration::from_secs(1));
        let draft = self
            .services
            .findings_draft(Some(&self.space), Seen::default(), None)
            .unwrap();
        self.save(&draft.id, title, vec![])
    }

    pub(in crate::services) fn save(&self, id: &str, title: &str, marks: Vec<Mark>) -> Finding {
        let now = self.services.findings_get(id).unwrap();
        self.services
            .findings_save(id, self.input(&now, title, &marks))
            .unwrap()
    }

    pub(in crate::services) fn act(&self, finding: &Finding, action: FindingAction) {
        self.services.findings_act(&finding.id, &action).unwrap();
    }

    pub(in crate::services) fn create(&self) -> Result<Share, AppError> {
        self.services.share_findings_create(
            ShareKind::Project,
            &self.project.id,
            UNTIL_DONE,
            &|_, _| {},
        )
    }

    pub(in crate::services) fn pass(&self) -> FindingsReport {
        self.services.share_findings_pass().unwrap()
    }

    pub(in crate::services) fn later(&self, days: i64) {
        self.tick(jiff::SignedDuration::from_hours(24 * days));
    }

    /// Time goes on, here and at the service.
    pub(in crate::services) fn tick(&self, by: jiff::SignedDuration) {
        self.clock.advance(by);
        self.service.now_ms.store(
            self.clock.now_ms_for_test(),
            std::sync::atomic::Ordering::SeqCst,
        );
    }

    pub(in crate::services) fn rows(&self) -> Vec<ShareRow> {
        self.services
            .read(|conn, _| Ok(shares::list(conn)?))
            .unwrap()
    }

    pub(in crate::services) fn seen(&self, id: &str) -> Seen4 {
        let row = self.services.read(|conn, _| existing(conn, id)).unwrap();
        let key = share_crypto::from_base64url(&row.key).unwrap();
        self.seen_with(id, &key)
    }

    pub(in crate::services) fn seen_with(&self, id: &str, key: &[u8]) -> Seen4 {
        let plain = share_crypto::open(key, &self.service.blob(id).unwrap()).unwrap();
        let raw: serde_json::Value = serde_json::from_slice(&plain).unwrap();
        let items = raw["items"].as_array().unwrap();
        let text = |name: &str| {
            items
                .iter()
                .map(|item| item[name].as_str().unwrap().to_owned())
                .collect::<Vec<_>>()
        };
        let open = |file: &serde_json::Value| {
            let file = file.as_str().unwrap();
            let blob = self
                .service
                .file(id, file)
                .unwrap_or_else(|| panic!("the list names a file that is not there"));
            share_crypto::open_as(key, &blob, &file_aad(file)).unwrap()
        };
        let shown: Vec<_> = items
            .iter()
            .flat_map(|item| {
                let more = item["more"].as_array().into_iter().flatten();
                std::iter::once(&item["picture"]).chain(more)
            })
            .filter(|picture| !picture.is_null())
            .collect();
        let pictures = shown.iter().map(|one| open(&one["file"])).collect();
        let recordings = shown
            .iter()
            .filter(|one| !one["video"].is_null())
            .map(|one| {
                let parts = one["video"]["parts"].as_array().unwrap();
                let whole: Vec<u8> = parts.iter().flat_map(open).collect();
                assert_eq!(Some(whole.len() as u64), one["video"]["bytes"].as_u64());
                whole
            })
            .collect();
        Seen4 {
            titles: text("title"),
            states: text("state"),
            pictures,
            recordings,
            preparing: raw["preparing"].as_bool().unwrap_or(false),
            raw,
        }
    }

    /// The copy of a finding that may leave.
    pub(in crate::services) fn drawn(&self, id: &str) -> Vec<u8> {
        self.services
            .findings_picture(id, crate::services::finding_pictures::PictureSize::Shared)
            .unwrap()
    }
}

fn cover(x: f64) -> Mark {
    Mark {
        kind: MarkKind::Cover,
        x1: x,
        y1: 0.1,
        x2: x + 0.2,
        y2: 0.6,
        number: None,
        text: None,
    }
}

pub(in crate::services) fn back(note: &str) -> FindingAction {
    FindingAction::Return { note: note.into() }
}

#[test]
fn a_link_is_prepared_then_gets_its_pictures_then_its_list() {
    let w = world();
    w.finding("Total is wrong");
    w.words_only("Remember the address");
    w.finding("Button is cut off");
    let heard = Mutex::new(Vec::new());
    let share = w
        .services
        .share_findings_create(
            ShareKind::Project,
            &w.project.id,
            UNTIL_DONE,
            &|done, all| {
                heard.lock().unwrap().push((done, all));
            },
        )
        .unwrap();

    assert_eq!(
        w.service.calls(),
        ["create", "put_file", "put_file", "update"]
    );
    let mut heard = heard.into_inner().unwrap();
    heard.sort_unstable();
    assert_eq!(heard, [(0, 2), (1, 2), (2, 2)]);
    assert_eq!(share.title, "Checkout");
    assert_eq!(
        (share.items, share.answers, share.until_done),
        (3, true, true)
    );
    assert_eq!(share.state, ShareState::Active);
    assert!(!share.changed && !share.waiting);
    assert_eq!(share.expires_at, w.clock.now_ms_for_test() + 30 * DAY_MS);

    let seen = w.seen(&share.id);
    assert_eq!(
        seen.titles,
        [
            "Total is wrong",
            "Remember the address",
            "Button is cut off"
        ]
    );
    assert!(!seen.preparing);
    assert_eq!(seen.raw["v"], 4);
    assert_eq!(seen.raw["answers"], true);
    assert_eq!(seen.raw["items"][0]["project"], "Checkout");
    assert_eq!(seen.raw["items"][0]["address"], "https://shop.test/cart");

    // The service knows the hash of the token the page makes from the key, and not the key.
    let (_, key) = parse_link(&w.services.share_link(&share.id).unwrap()).unwrap();
    let token = mark_token(&share_crypto::from_base64url(&key).unwrap()).unwrap();
    assert_eq!(w.service.mark_hash(&share.id), Some(mark_hash(&token)));
}

#[test]
fn only_the_drawn_copy_ever_leaves() {
    let w = world();
    let hidden = w.finding("Shows a password");
    w.save(&hidden.id, "Shows a password", vec![cover(0.1)]);
    let share = w.create().unwrap();
    let original = std::fs::read(w.temp.files.path(&hidden.id, "original.png").unwrap()).unwrap();
    let seen = w.seen(&share.id);
    assert_eq!(seen.pictures, [w.drawn(&hidden.id)]);
    assert!(seen.pictures.iter().all(|bytes| *bytes != original));
}

#[test]
fn a_link_that_fails_at_any_call_leaves_nothing_and_the_next_try_works() {
    for answer_lost in [false, true] {
        for call in 0.. {
            let w = world();
            w.finding("One");
            w.finding("Two");
            w.service.fail_at(call, answer_lost);
            let made = w.create();
            if w.service.never_failed() {
                made.unwrap();
                assert_eq!(call, 4, "create, two pictures, the list");
                break;
            }
            assert_eq!(made, Err(AppError::Offline), "call {call}");
            assert!(w.services.shares_list().unwrap().is_empty());
            // A create whose answer was lost cannot be taken back: it says "being prepared" and ends within a day.
            let lost = answer_lost && call == 0;
            assert_eq!(w.service.stored_ids().len(), usize::from(lost));
            assert!(w.rows().is_empty());

            let share = w.create().unwrap();
            assert_eq!(w.seen(&share.id).titles, ["One", "Two"]);
        }
    }
}

#[test]
fn what_cannot_be_taken_back_at_once_is_taken_back_later() {
    let w = world();
    w.finding("One");
    // The picture fails, and then the connection is gone for good.
    struct Dying(Arc<FakeService>);
    impl crate::services::ShareTransport for Dying {
        fn create(
            &self,
            blob: &[u8],
            days: u32,
            mark: Option<&str>,
        ) -> Result<crate::services::share::Created, TransportError> {
            let made = self.0.create(blob, days, mark);
            self.0.set_online(false);
            made
        }
        fn update(
            &self,
            id: &str,
            token: &str,
            blob: &[u8],
            terms: Terms<'_>,
        ) -> Result<Option<i64>, TransportError> {
            self.0.update(id, token, blob, terms)
        }
        fn extend(&self, id: &str, token: &str, days: u32) -> Result<i64, TransportError> {
            self.0.extend(id, token, days)
        }
        fn delete(&self, id: &str, token: &str) -> Result<(), TransportError> {
            self.0.delete(id, token)
        }
        fn put_file(
            &self,
            id: &str,
            token: &str,
            file: &str,
            blob: &[u8],
        ) -> Result<(), TransportError> {
            self.0.put_file(id, token, file, blob)
        }
        fn delete_file(&self, id: &str, token: &str, file: &str) -> Result<(), TransportError> {
            self.0.delete_file(id, token, file)
        }
        fn read_marks(
            &self,
            id: &str,
            tag: Option<&str>,
        ) -> Result<crate::services::share::Marks, TransportError> {
            self.0.read_marks(id, tag)
        }
        fn delete_mark(&self, id: &str, token: &str, key: &str) -> Result<(), TransportError> {
            self.0.delete_mark(id, token, key)
        }
    }
    let World {
        services,
        service,
        project,
        temp: _temp,
        ..
    } = w;
    let services = services.with_share_transport(Arc::new(Dying(service.clone())));
    let made =
        services.share_findings_create(ShareKind::Project, &project.id, UNTIL_DONE, &|_, _| {});
    assert_eq!(made, Err(AppError::Offline));
    assert_eq!(service.stored_ids().len(), 1);
    let left = services.shares_list().unwrap();
    assert_eq!(left[0].state, ShareState::Removing);

    service.set_online(true);
    assert_eq!(services.shares_flush().unwrap(), 0);
    assert!(service.stored_ids().is_empty());
    assert!(services.shares_list().unwrap().is_empty());
}

#[test]
fn a_link_that_was_being_prepared_when_pewit_stopped_is_taken_back() {
    let w = world();
    w.finding("One");
    let share = w.create().unwrap();
    w.services
        .write(|tx, _, _| Ok(tx.execute("UPDATE shares SET state = 'preparing'", [])?))
        .unwrap();
    assert!(w.services.shares_list().unwrap().is_empty(), "never shown");
    assert!(w.services.share_link(&share.id).is_err());

    // While a link is being made, its row is not an interrupted one.
    let making = w.services.share_lock();
    w.services.shares_flush().unwrap();
    assert_eq!(w.rows()[0].stored, Stored::Preparing);
    drop(making);

    assert_eq!(w.services.shares_flush().unwrap(), 0);
    assert!(w.service.stored_ids().is_empty());
    assert!(w.rows().is_empty());
}

#[test]
fn an_update_that_fails_at_any_call_never_shows_a_missing_picture_and_is_finished_later() {
    for answer_lost in [false, true] {
        for call in 0.. {
            let w = world();
            let first = w.finding("One");
            let second = w.finding("Two");
            let share = w.create().unwrap();
            // An edit, a new picture, a new finding, and one that goes.
            w.save(&first.id, "One, better", vec![cover(0.1)]);
            w.finding("Three");
            w.services.findings_delete(&second.id).unwrap();
            assert!(w.services.shares_list().unwrap()[0].changed);

            w.service.forget_calls();
            w.service.fail_at(call, answer_lost);
            let updated = w.services.share_update(&share.id);
            // Whatever happened, what readers see is whole.
            w.seen(&share.id);
            if w.service.never_failed() {
                updated.unwrap();
                break;
            }
            w.pass();
            w.seen(&share.id);
            let sent_before = w
                .service
                .calls()
                .iter()
                .filter(|c| *c == "put_file")
                .count();
            let updated = w.services.share_update(&share.id).unwrap();
            assert!(!updated.changed && !updated.waiting, "call {call}");
            let seen = w.seen(&share.id);
            assert_eq!(seen.titles, ["One, better", "Three"]);
            assert_eq!(
                w.service.file_ids(&share.id).len(),
                2,
                "nothing is left over"
            );
            let sent = w
                .service
                .calls()
                .iter()
                .filter(|c| *c == "put_file")
                .count();
            assert!(sent <= sent_before + 2);
        }
    }
}

#[test]
fn pictures_that_arrived_are_not_sent_again_after_a_failure() {
    let w = world();
    w.finding("One");
    let share = w.create().unwrap();
    for title in ["Two", "Three", "Four"] {
        w.finding(title);
    }
    w.service.forget_calls();
    // The three pictures arrive, the list does not.
    w.service.fail_at(3, false);
    assert_eq!(w.services.share_update(&share.id), Err(AppError::Offline));
    // The person asked for it, so the pass finishes it.
    assert!(w.services.shares_list().unwrap()[0].waiting);
    let report = w.pass();
    assert_eq!(report.touched, [share.id.as_str()]);
    assert_eq!(w.seen(&share.id).titles.len(), 4);
    let puts = w
        .service
        .calls()
        .iter()
        .filter(|c| *c == "put_file")
        .count();
    assert_eq!(puts, 3);
}

#[test]
fn a_state_goes_out_by_itself_but_an_edit_waits_for_update_link() {
    let w = world();
    let first = w.finding("One");
    let second = w.finding("Two");
    let share = w.create().unwrap();
    w.service.forget_calls();
    assert_eq!(w.pass().touched, Vec::<String>::new());
    assert!(
        w.service.calls().is_empty(),
        "nothing changed, nothing asked"
    );

    w.save(&first.id, "One, edited", vec![cover(0.1)]);
    w.act(&first, FindingAction::Close);
    w.act(&second, FindingAction::Fix);
    w.act(&second, back("Still wrong on Friday"));
    w.pass();
    assert_eq!(w.service.calls(), ["update"]);
    let seen = w.seen(&share.id);
    assert_eq!(seen.titles, ["One", "Two"], "the edit did not slip out");
    assert_eq!(seen.states, ["done", "open"]);
    assert_eq!(seen.raw["items"][1]["round"], 2);
    assert_eq!(seen.raw["items"][1]["note"], "Still wrong on Friday");
    let now = &w.services.shares_list().unwrap()[0];
    assert!(now.changed && !now.waiting);

    // A finding that is done stays in the link, with its edit.
    w.services.share_update(&share.id).unwrap();
    let seen = w.seen(&share.id);
    assert_eq!(seen.titles, ["One, edited", "Two"]);
    assert_eq!(seen.pictures[0], w.drawn(&first.id));
}

#[test]
fn urgent_goes_out_by_itself_and_comes_first_until_it_is_done() {
    let w = world();
    let (_, two, three) = (w.finding("One"), w.finding("Two"), w.finding("Three"));
    let share = w.create().unwrap();
    let urgent = |finding: &Finding, on| {
        w.services.findings_set_urgent(&finding.id, on).unwrap();
        w.pass();
        w.seen(&share.id)
    };
    assert_eq!(urgent(&three, true).titles, ["Three", "One", "Two"]);
    let seen = urgent(&two, true);
    assert_eq!(seen.titles, ["Two", "Three", "One"], "oldest first in each");
    assert_eq!(seen.raw["items"][0]["urgent"], true);
    assert_eq!(seen.raw["items"][2].get("urgent"), None);
    let link = w.services.shares_list().unwrap().remove(0);
    assert!(!link.changed && !link.waiting, "nothing is left to update");

    w.act(&two, FindingAction::Fix);
    w.pass();
    assert_eq!(w.seen(&share.id).titles, ["Two", "Three", "One"]);
    w.act(&two, FindingAction::Close);
    w.pass();
    assert_eq!(w.seen(&share.id).titles, ["Three", "One", "Two"]);
    assert_eq!(urgent(&three, false).titles, ["One", "Two", "Three"]);
}

#[test]
fn a_summary_gets_the_link_under_it_only_while_that_works() {
    let w = world();
    w.finding("One");
    let share = w.create().unwrap();
    let with_link = |text| w.services.share_text_with_link(&share.id, text);
    let link = w.services.share_link(&share.id).unwrap();
    assert_eq!(
        with_link("Checkout: 0 of 1 done\n").unwrap(),
        format!("Checkout: 0 of 1 done\n\n{link}")
    );
    w.services.share_revoke(&share.id).unwrap();
    assert!(with_link("Checkout").is_err());
}

#[test]
fn a_state_that_cannot_be_sent_waits_and_goes_later() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    w.service.set_online(false);
    w.act(&first, FindingAction::Close);
    assert!(w.pass().waiting);
    assert!(w.services.shares_list().unwrap()[0].waiting);
    assert_eq!(w.seen(&share.id).states, ["open"]);
    w.service.set_online(true);
    let report = w.pass();
    assert!(!report.waiting && report.live);
    assert_eq!(w.seen(&share.id).states, ["done"]);
    assert!(!w.services.shares_list().unwrap()[0].waiting);
}

#[test]
fn a_finding_that_is_deleted_or_moved_leaves_every_link_with_its_picture() {
    let w = world();
    let gone = w.finding("Gone");
    let moved = w.finding("Moved");
    w.finding("Stays");
    let project = w.create().unwrap();
    let space = w
        .services
        .share_findings_create(ShareKind::Findings, &w.space, UNTIL_DONE, &|_, _| {})
        .unwrap();
    assert_eq!(space.title, "Office");
    w.services.findings_delete(&gone.id).unwrap();
    // Out of the project, still in the Space.
    let mut input = w.input(&moved, "Moved", &[]);
    input.project_id = None;
    w.services.findings_save(&moved.id, input).unwrap();
    w.pass();
    assert_eq!(w.seen(&project.id).titles, ["Stays"]);
    assert_eq!(w.service.file_ids(&project.id).len(), 1);
    assert_eq!(w.seen(&space.id).titles, ["Moved", "Stays"]);
    assert_eq!(w.service.file_ids(&space.id).len(), 2);

    // Brought back: it is a new one for the link, and waits for "Update link".
    w.services.findings_restore(&gone.id).unwrap();
    w.pass();
    assert_eq!(w.seen(&project.id).titles, ["Stays"]);
    let links = w.services.shares_list().unwrap();
    assert!(links.iter().all(|one| one.changed));
}

#[test]
fn a_link_whose_last_finding_goes_becomes_empty_and_can_fill_again() {
    let w = world();
    let only = w.finding("Only");
    let share = w.create().unwrap();
    w.services.findings_delete(&only.id).unwrap();
    w.pass();
    assert!(w.seen(&share.id).titles.is_empty());
    w.finding("Next");
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).titles, ["Next"]);
}

#[test]
fn deleting_a_project_takes_its_link_back() {
    let w = world();
    w.finding("One");
    w.create().unwrap();
    w.services.projects_delete(&w.project.id).unwrap();
    w.services.shares_flush().unwrap();
    assert!(w.service.stored_ids().is_empty());
}

#[test]
fn a_link_until_everything_is_done_moves_its_end_only_while_something_is_not() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    w.later(14);
    w.service.forget_calls();
    w.pass();
    assert!(w.service.calls().is_empty(), "16 days are left");
    w.later(2);
    assert_eq!(w.pass().touched, [share.id.as_str()]);
    assert_eq!(w.service.calls(), ["extend"]);
    let ends = w.clock.now_ms_for_test() + 30 * DAY_MS;
    assert_eq!(w.service.ends(&share.id), Some(ends));
    assert_eq!(w.services.shares_list().unwrap()[0].expires_at, ends);

    // An archived Space, or everything done: it ends by itself.
    w.act(&first, FindingAction::Close);
    w.later(20);
    w.service.forget_calls();
    w.pass();
    assert!(!w.service.calls().contains(&"extend".to_owned()));
}

#[test]
fn the_links_of_an_archived_space_and_links_for_some_days_end_by_themselves() {
    let w = world();
    w.finding("One");
    w.services
        .spaces_create(NewSpace {
            name: "Other".into(),
            color: None,
        })
        .unwrap();
    w.create().unwrap();
    let week = FindingsLink {
        days: Some(7),
        answers: false,
        writing: false,
    };
    let short = w
        .services
        .share_findings_create(ShareKind::Findings, &w.space, week, &|_, _| {})
        .unwrap();
    assert_eq!(short.expires_at, w.clock.now_ms_for_test() + 7 * DAY_MS);
    assert_eq!(w.service.mark_hash(&short.id), None);
    w.services.spaces_set_archived(&w.space, true).unwrap();
    w.later(16);
    w.service.forget_calls();
    let report = w.pass();
    assert!(report.live);
    assert!(w.service.calls().is_empty());
}

#[test]
fn pictures_are_sent_again_before_the_bucket_drops_them() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    let file = w.service.file_ids(&share.id);
    w.later(16);
    w.pass(); // The end moves to day 46, so the picture would be gone first.
    w.later(5);
    w.service.forget_calls();
    w.pass();
    assert_eq!(w.service.calls(), ["put_file"]);
    assert_eq!(w.service.file_ids(&share.id), file, "under the same id");
    assert_eq!(w.seen(&share.id).pictures, [w.drawn(&first.id)]);
    w.service.forget_calls();
    w.pass();
    assert!(w.service.calls().is_empty());
}

#[test]
fn a_picture_that_cannot_be_sent_again_leaves_the_list_before_it_is_gone() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    // New marks, not published: the drawn copy of the link is not here any more, and the new one is nobody's to see yet.
    w.save(&first.id, "One", vec![cover(0.1)]);
    w.later(16);
    w.pass();
    w.later(12);
    w.service.forget_calls();
    w.pass();
    assert!(w.service.calls().is_empty(), "still there, so it stays");
    w.later(1);
    w.pass();
    assert!(w.seen(&share.id).pictures.is_empty());
    assert!(w.service.file_ids(&share.id).is_empty());
    // "Update link" brings the new one.
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).pictures, [w.drawn(&first.id)]);
}

fn uncovered(w: &World, id: &str) -> Vec<u32> {
    w.services.share_uncovered(id).unwrap().uncovered
}

#[test]
fn a_cover_put_on_a_shared_picture_is_noticed_until_the_link_is_updated() {
    let w = world();
    let first = w.finding("One");
    assert!(uncovered(&w, &first.id).is_empty());
    w.create().unwrap();
    w.save(&first.id, "One", vec![cover(0.1)]);
    assert_eq!(uncovered(&w, &first.id), [1]);
    assert!(w.services.shares_list().unwrap()[0].uncovered);
    assert_eq!(w.services.share_update_finding(&first.id).unwrap().len(), 1);
    assert!(uncovered(&w, &first.id).is_empty());

    // Another mark or one cover less hides nothing more; a moved cover does.
    w.save(&first.id, "One", vec![]);
    assert!(uncovered(&w, &first.id).is_empty());
    w.save(&first.id, "One", vec![cover(0.5)]);
    assert_eq!(uncovered(&w, &first.id), [1]);
}

impl World {
    /// A finding with `count` pictures, each of another size.
    fn steps(&self, title: &str, count: u32) -> Finding {
        let finding = self.finding(title);
        for step in 1..count {
            let bytes = sample(60 + step, 40, Format::Png);
            self.services
                .findings_add_picture(&finding.id, bytes, &[])
                .unwrap();
        }
        self.services.findings_get(&finding.id).unwrap()
    }

    /// Saves these pictures of a finding, in this order, without other changes.
    fn arrange(&self, finding: &Finding, pictures: Vec<PictureInput>) -> Finding {
        let input = FindingInput {
            pictures,
            ..self.input(finding, &finding.title, &[])
        };
        self.services.findings_save(&finding.id, input).unwrap()
    }

    /// The copies of a finding that may leave, in their order.
    fn all_drawn(&self, id: &str) -> Vec<Vec<u8>> {
        let finding = self.services.findings_get(id).unwrap();
        finding
            .pictures
            .iter()
            .map(|one| self.drawn(&one.id))
            .collect()
    }
}

#[test]
fn every_picture_goes_in_its_order_and_a_cover_is_told_for_the_one_it_is_on() {
    let w = world();
    let one = w.steps("Four steps", 4);
    let share = w.create().unwrap();
    let before = w.seen(&share.id).pictures;
    assert_eq!(before.len(), 4);
    assert_eq!(before, w.all_drawn(&one.id));

    // A cover on the third, and nothing else.
    let mut pictures = one.pictures_with(&[]);
    pictures[2].marks = vec![cover(0.1)];
    let covered = w.arrange(&one, pictures);
    assert_eq!(uncovered(&w, &one.id), [3]);
    w.service.forget_calls();
    w.services.share_update(&share.id).unwrap();
    assert!(uncovered(&w, &one.id).is_empty());
    let now = w.seen(&share.id).pictures;
    assert_eq!(now, w.all_drawn(&one.id));
    assert_ne!(now[2], before[2]);
    assert_eq!(
        w.service.file_ids(&share.id).len(),
        4,
        "the old one is gone"
    );

    // Moved: the same files under another order. The number says where it stands now.
    let mut pictures = covered.pictures_with(&[]);
    pictures[2].marks = vec![cover(0.1), cover(0.5)];
    pictures.swap(0, 2);
    let moved = w.arrange(&covered, pictures);
    assert_eq!(uncovered(&w, &one.id), [1]);
    assert!(w.services.shares_list().unwrap()[0].changed);
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).pictures, w.all_drawn(&moved.id));
}

#[test]
fn a_removed_picture_is_told_until_the_link_is_updated_and_then_leaves_the_service() {
    let w = world();
    let one = w.steps("Three steps", 3);
    let share = w.create().unwrap();
    let mut pictures = one.pictures_with(&[]);
    pictures.remove(1);
    w.arrange(&one, pictures);
    let still = w.services.share_uncovered(&one.id).unwrap();
    assert_eq!((still.uncovered, still.removed), (vec![], true));
    assert_eq!(
        w.seen(&share.id).pictures.len(),
        3,
        "not before it is asked for"
    );
    w.services.share_update_finding(&one.id).unwrap();
    let still = w.services.share_uncovered(&one.id).unwrap();
    assert_eq!(still, StillShown::default());
    assert_eq!(w.seen(&share.id).pictures, w.all_drawn(&one.id));
    assert_eq!(w.service.file_ids(&share.id).len(), 2);
}

#[test]
fn a_full_link_lets_removed_pictures_go_before_new_ones_come() {
    let w = world();
    let steps = w.steps("Two steps", 2);
    w.bulk(MAX_FILES - 2);
    let share = w.create().unwrap();
    assert_eq!(w.service.file_ids(&share.id).len(), MAX_FILES);
    let mut pictures = steps.pictures_with(&[]);
    pictures.remove(0);
    w.arrange(&steps, pictures);
    let last = w.finding("The last one");
    w.services.share_update(&share.id).unwrap();
    let seen = w.seen(&share.id).pictures;
    assert_eq!(seen.len(), MAX_FILES);
    assert!(seen.contains(&w.drawn(&last.id)));
}

/// A recording of so many pieces, each of its own bytes.
fn movie(parts: usize, byte: u8) -> Movie {
    let of = |index: usize| vec![byte + index as u8; recording::PART_BYTES];
    let mut bytes: Vec<u8> = (0..parts).flat_map(of).collect();
    bytes.truncate(bytes.len() - 1000);
    Movie {
        bytes,
        ms: 12_000,
        first: sample(64, 40, Format::Png),
    }
}

impl World {
    fn record(&self, finding: &Finding, parts: usize, byte: u8) -> Finding {
        let movie = movie(parts, byte);
        self.services
            .findings_add_recording(&finding.id, movie, &[])
            .unwrap()
    }
}

#[test]
fn a_recording_goes_in_pieces_and_an_old_one_is_told_until_the_link_is_updated() {
    let w = world();
    let one = w.record(&w.finding("Cart empties itself"), 3, 1);
    let offer = w
        .services
        .share_findings_offer(ShareKind::Project, &w.project.id)
        .unwrap();
    assert_eq!((offer.pictures, offer.recordings), (2, 1));
    let share = w.create().unwrap();
    assert_eq!(w.seen(&share.id).recordings, [movie(3, 1).bytes]);
    assert_eq!(w.service.file_ids(&share.id).len(), 5);
    let still = || w.services.share_uncovered(&one.id).unwrap();
    assert_eq!(still(), StillShown::default());

    // A mark on its first picture sends that, and no piece again.
    let mut pictures = one.pictures_with(&[]);
    pictures[1].marks = vec![cover(0.1)];
    let one = w.arrange(&one, pictures);
    assert_eq!((still().uncovered, still().recording), (vec![2], false));
    w.service.forget_calls();
    w.services.share_update(&share.id).unwrap();
    let puts = w
        .service
        .calls()
        .iter()
        .filter(|c| *c == "put_file")
        .count();
    assert_eq!((puts, w.service.file_ids(&share.id).len()), (1, 5));

    // Another one: told, and after the update nothing of the old one is left.
    let one = w.record(&one, 2, 100);
    assert!(still().recording && w.services.shares_list().unwrap()[0].changed);
    assert_eq!(w.seen(&share.id).recordings, [movie(3, 1).bytes]);
    w.services.share_update_finding(&one.id).unwrap();
    assert_eq!(still(), StillShown::default());
    assert_eq!(w.seen(&share.id).recordings, [movie(2, 100).bytes]);
    assert_eq!(w.service.file_ids(&share.id).len(), 4);

    // Removed.
    let version = one.pictures[1].recording.clone().unwrap().version;
    w.services
        .findings_remove_recording(&one.id, &version)
        .unwrap();
    assert!(still().recording);
    w.services.share_update(&share.id).unwrap();
    assert_eq!(still(), StillShown::default());
    assert_eq!(w.seen(&share.id).recordings.len(), 0);
    assert_eq!(w.service.file_ids(&share.id).len(), 2);
}

#[test]
fn an_update_with_a_recording_that_fails_at_any_call_leaves_every_recording_whole() {
    for answer_lost in [false, true] {
        for call in 0.. {
            let w = world();
            let one = w.record(&w.finding("One"), 2, 1);
            let share = w.create().unwrap();
            w.record(&one, 3, 50);
            w.service.forget_calls();
            w.service.fail_at(call, answer_lost);
            let updated = w.services.share_update(&share.id);
            // `seen` joins and counts them.
            let seen = w.seen(&share.id).recordings;
            assert!(seen == [movie(2, 1).bytes] || seen == [movie(3, 50).bytes]);
            if w.service.never_failed() {
                updated.unwrap();
                break;
            }
            w.pass();
            w.seen(&share.id);
            w.services.share_update(&share.id).unwrap();
            assert_eq!(w.seen(&share.id).recordings, [movie(3, 50).bytes]);
            assert_eq!(w.service.file_ids(&share.id).len(), 5, "call {call}");
        }
    }
}

#[test]
fn a_full_link_lets_an_old_recording_go_before_the_new_one_comes() {
    let w = world();
    let one = w.record(&w.finding("One"), 3, 1);
    w.bulk(MAX_FILES - 5);
    let share = w.create().unwrap();
    assert_eq!(w.service.file_ids(&share.id).len(), MAX_FILES);
    w.record(&one, 3, 50);
    w.services.share_update(&share.id).unwrap();
    let seen = w.seen(&share.id);
    assert_eq!(seen.recordings, [movie(3, 50).bytes]);
    assert_eq!(seen.pictures.len(), MAX_FILES - 3);
    assert_eq!(w.service.file_ids(&share.id).len(), MAX_FILES);
    // One piece more is one too many, and says so before anything is sent.
    w.record(&one, 4, 90);
    w.service.forget_calls();
    assert_eq!(
        w.services.share_update(&share.id),
        Err(AppError::invalid(Field::Picture, Reason::TooMany))
    );
    assert!(!w.service.calls().contains(&"put_file".to_owned()));
}

#[test]
fn a_recording_is_sent_again_before_the_bucket_drops_it_and_leaves_when_it_is_gone() {
    let w = world();
    let one = w.record(&w.finding("One"), 2, 1);
    let share = w.create().unwrap();
    w.later(16);
    w.pass();
    w.later(5);
    w.service.forget_calls();
    w.pass();
    assert_eq!(w.service.calls(), ["put_file"; 4]);
    let version = one.pictures[1].recording.clone().unwrap().version;
    w.temp.files.remove(&one.id, &version);
    w.later(11);
    w.pass();
    w.later(18);
    w.pass();
    let seen = w.seen(&share.id);
    assert_eq!((seen.pictures.len(), seen.recordings.len()), (2, 0));
}

#[test]
fn a_recording_comes_back_after_an_older_backup() {
    let w = world();
    w.record(&w.finding("One"), 2, 1);
    let share = w.create().unwrap();
    w.services.share_findings_restored().unwrap();
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).recordings, [movie(2, 1).bytes]);
    assert_eq!(w.service.file_ids(&share.id).len(), 4);
}

#[test]
fn of_several_pictures_only_one_that_is_lost_leaves_the_list() {
    let w = world();
    let one = w.steps("Three steps", 3);
    let share = w.create().unwrap();
    let before = w.seen(&share.id).pictures;
    // New marks that are not published: the copy the link has is not here any more.
    let mut pictures = one.pictures_with(&[]);
    pictures[0].marks = vec![cover(0.1)];
    w.arrange(&one, pictures);
    w.later(16);
    w.pass();
    w.later(13);
    w.pass();
    assert_eq!(w.seen(&share.id).pictures, before[1..]);
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).pictures, w.all_drawn(&one.id));
}

#[test]
fn answers_can_be_turned_off_and_on_also_without_a_connection() {
    let w = world();
    w.finding("One");
    let share = w.create().unwrap();
    let hash = w.service.mark_hash(&share.id);
    let off = w.services.share_set_answers(&share.id, false).unwrap();
    assert!(!off.answers && !off.waiting);
    assert_eq!(w.service.mark_hash(&share.id), None);
    assert_eq!(w.seen(&share.id).raw["answers"], false);

    w.service.set_online(false);
    let on = w.services.share_set_answers(&share.id, true).unwrap();
    assert!(on.answers && on.waiting);
    w.service.set_online(true);
    w.pass();
    assert_eq!(w.service.mark_hash(&share.id), hash);
}

#[test]
fn why_there_is_no_link_is_said_before_anything_is_sent() {
    let w = world();
    let problem = || {
        w.services
            .share_findings_offer(ShareKind::Project, &w.project.id)
            .unwrap()
            .problem
    };
    assert_eq!(problem(), Some(FindingsProblem::Empty));
    let only = w.finding("One");
    assert_eq!(problem(), None);
    w.act(&only, FindingAction::Close);
    assert_eq!(problem(), Some(FindingsProblem::Empty));
    assert_eq!(
        w.create(),
        Err(AppError::invalid(Field::Link, Reason::Empty))
    );

    w.bulk(MAX_FILES + 1);
    assert_eq!(problem(), Some(FindingsProblem::TooManyPictures));
    assert_eq!(
        w.create(),
        Err(AppError::invalid(Field::Picture, Reason::TooMany))
    );
    w.services.shares_set_enabled(false).unwrap();
    assert_eq!(
        w.create(),
        Err(AppError::invalid(Field::Link, Reason::Disabled))
    );
    assert!(w.service.calls().is_empty());
}

impl World {
    /// Many findings, each with a small file as its drawn copy. Returns their ids.
    fn bulk(&self, count: usize) -> Vec<String> {
        let template = self.finding("Template");
        let row = self
            .services
            .read(|conn, _| Ok(findings_store::get(conn, &template.id)?.unwrap()))
            .unwrap();
        self.services.findings_delete(&template.id).unwrap();
        (0..count)
            .map(|index| {
                let mut row = row.clone();
                row.id = format!("bulk-{index:03}");
                row.pictures[0].id.clone_from(&row.id);
                self.temp
                    .files
                    .write(&row.id, &row.pictures[0].shared, b"first")
                    .unwrap();
                self.services
                    .write(|tx, _, _| Ok(findings_store::insert(tx, &row)?))
                    .unwrap();
                row.id
            })
            .collect()
    }

    /// A new drawn copy, as after new marks.
    fn redraw(&self, id: &str) {
        self.temp.files.write(id, "again.png", b"again").unwrap();
        self.services
            .write(|tx, _, _| {
                let mut row = findings_store::get(tx, id)?.unwrap();
                row.pictures[0].shared = "again.png".into();
                Ok(finding_pictures::set(tx, id, &row.pictures)?)
            })
            .unwrap();
    }
}

#[test]
fn a_full_link_can_still_be_updated() {
    let w = world();
    let ids = w.bulk(MAX_FILES - 1);
    let share = w.create().unwrap();
    // Everything drawn again and one more, which needs the only room left.
    ids.iter().for_each(|id| w.redraw(id));
    w.finding("The last one");
    w.services.share_update(&share.id).unwrap();
    let seen = w.seen(&share.id);
    assert_eq!(seen.pictures.len(), MAX_FILES);
    assert_eq!(
        seen.pictures
            .iter()
            .filter(|p| p.as_slice() == b"again")
            .count(),
        MAX_FILES - 1
    );
    assert_eq!(w.service.file_ids(&share.id).len(), MAX_FILES);
}

#[test]
fn a_full_link_can_be_updated_after_an_older_backup() {
    let w = world();
    w.bulk(MAX_FILES);
    let share = w.create().unwrap();
    // One was published with more pictures: the service may not have those any more either.
    let names = |path: &str| {
        w.services
            .read(|conn, _| {
                let sql =
                    "SELECT count(*) FROM share_findings WHERE json_type(item, ?1) IS NOT NULL";
                Ok(conn.query_row(sql, [path], |row| row.get::<_, i64>(0))?)
            })
            .unwrap()
    };
    w.services
        .write(|tx, _, _| {
            let sql = "UPDATE share_findings SET item = json_set(item, '$.more', json_array(json_extract(item, '$.picture')))
                       WHERE rowid = (SELECT min(rowid) FROM share_findings)";
            Ok(tx.execute(sql, [])?)
        })
        .unwrap();
    assert_eq!((names("$.picture"), names("$.more")), (200, 1));
    w.services.share_findings_restored().unwrap();
    assert_eq!((names("$.picture"), names("$.more")), (0, 0));
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).pictures.len(), MAX_FILES);
    assert_eq!(w.service.file_ids(&share.id).len(), MAX_FILES);
}

#[test]
fn a_list_that_grew_too_large_says_so_and_can_be_shortened() {
    let w = world();
    let first = w.words_only("Long");
    w.services
        .write(|tx, _, _| {
            let mut row = findings_store::get(tx, &first.id)?.unwrap();
            row.expected = "x".repeat(share_crypto::MAX_PLAINTEXT - 1000);
            Ok(findings_store::update(tx, &row)?)
        })
        .unwrap();
    let share = w.create().unwrap();
    w.act(&first, FindingAction::Fix);
    w.act(&first, back(&"n".repeat(1000)));
    w.pass();
    let shown = w.services.shares_list().unwrap().remove(0);
    assert!(shown.changed && !shown.waiting, "Update link is offered");
    assert!(w.pass().touched.is_empty(), "said once");
    assert!(w.services.share_update(&share.id).is_err());

    // The link itself lives on.
    w.later(20);
    w.pass();
    assert!(w.rows()[0].expires_at > w.clock.now_ms_for_test() + 29 * DAY_MS);

    w.save(&first.id, "Short", vec![]);
    let updated = w.services.share_update(&share.id).unwrap();
    assert!(!updated.changed && !updated.waiting);
    assert_eq!(w.seen(&share.id).titles, ["Short"]);
}

#[test]
fn a_cover_reaches_every_link_that_can_be_updated() {
    let w = world();
    let first = w.finding("Shows a password");
    let links = [
        w.create().unwrap(),
        w.services
            .share_findings_create(ShareKind::Findings, &w.space, UNTIL_DONE, &|_, _| {})
            .unwrap(),
    ];
    w.save(&first.id, "Shows a password", vec![cover(0.1)]);
    w.service.fail_next(TransportError::Busy);
    assert!(w.services.share_update_finding(&first.id).is_err());
    let covered = w.drawn(&first.id);
    let reached = links
        .iter()
        .filter(|link| w.seen(&link.id).pictures == [covered.clone()])
        .count();
    assert_eq!(reached, 1, "the one that failed does not stop the other");
}

#[test]
fn a_link_the_service_forgot_goes_and_one_it_refuses_waits_for_the_person() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    w.service.fail_next(TransportError::Refused);
    w.act(&first, FindingAction::Fix);
    w.pass();
    assert_eq!(
        w.services.shares_list().unwrap()[0].sync,
        crate::domain::share::SyncState::Stopped
    );
    w.service.forget_calls();
    w.pass();
    assert!(w.service.calls().is_empty(), "not asked over and over");
    w.services.share_update(&share.id).unwrap();
    assert_eq!(w.seen(&share.id).states, ["fixed"]);

    w.service.forget(&share.id);
    w.act(&first, FindingAction::Close);
    w.pass();
    assert!(w.services.shares_list().unwrap().is_empty());
}

#[test]
fn a_link_that_updates_itself_sends_edits_too() {
    let w = world();
    let first = w.finding("One");
    let share = w.create().unwrap();
    w.services.share_set_auto_sync(&share.id, true).unwrap();
    w.save(&first.id, "One, edited", vec![]);
    w.later(1);
    assert_eq!(
        w.services.shares_sync().unwrap().touched,
        [share.id.as_str()]
    );
    assert_eq!(w.seen(&share.id).titles, ["One, edited"]);
}

#[test]
fn one_item_has_one_link_and_a_revoked_one_takes_everything_along() {
    let w = world();
    w.finding("One");
    let share = w.create().unwrap();
    assert_eq!(
        w.create(),
        Err(AppError::invalid(Field::Link, Reason::AlreadyShared))
    );
    // The way docs are shared does not take findings.
    assert!(
        w.services
            .share_create(ShareKind::Project, &w.project.id, 7)
            .is_err()
    );
    w.services.share_revoke(&share.id).unwrap();
    assert!(w.service.stored_ids().is_empty());
    assert!(w.service.file_ids(&share.id).is_empty());
    w.create().unwrap();
}

#[test]
fn without_sharing_or_without_such_a_link_nothing_is_asked() {
    let w = world();
    let first = w.finding("One");
    assert_eq!(w.pass(), FindingsReport::default());
    w.create().unwrap();
    w.services.shares_set_enabled(false).unwrap();
    w.act(&first, FindingAction::Close);
    w.service.forget_calls();
    assert_eq!(w.pass(), FindingsReport::default());
    assert!(w.service.calls().is_empty());
}

#[test]
fn the_preview_shows_the_same_words_and_names_pictures_by_finding() {
    let w = world();
    let first = w.finding("One");
    w.words_only("Two");
    let text = w
        .services
        .share_preview(ShareKind::Project, &w.project.id, &[])
        .unwrap();
    let preview: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(preview["title"], "Checkout");
    assert_eq!(preview["items"][0]["picture"]["file"], first.id.as_str());
    assert!(w.service.calls().is_empty());
    let offer = w
        .services
        .share_findings_offer(ShareKind::Project, &w.project.id)
        .unwrap();
    assert_eq!((offer.findings, offer.pictures, offer.places), (2, 1, true));
}

/// The real thing, end to end, against the dev service: what a developer's browser would get after each step. Run by hand:
/// `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml dev_service -- --ignored`.
#[test]
#[ignore = "talks to share-dev.pewit.my.id; run by hand"]
fn dev_service_carries_findings_with_their_pictures_and_states() {
    use crate::domain::share::DEV_HOST;
    use crate::services::share_http::HttpTransport;

    let mut w = world();
    w.services = w
        .services
        .with_share_transport(Arc::new(HttpTransport::new(DEV_HOST)));
    let first = w.finding("One");
    w.words_only("Two");
    let share = w
        .services
        .share_findings_create(ShareKind::Project, &w.project.id, UNTIL_DONE, &|_, _| {})
        .unwrap();
    let (id, key) = parse_link(&w.services.share_link(&share.id).unwrap()).unwrap();
    let key = share_crypto::from_base64url(&key).unwrap();
    let get = |path: &str| {
        reqwest::blocking::get(format!("{DEV_HOST}/api/v1/shares/{id}{path}")).unwrap()
    };
    let list = || -> serde_json::Value {
        let blob = get("").bytes().unwrap();
        serde_json::from_slice(&share_crypto::open(&key, &blob).unwrap()).unwrap()
    };
    let picture = |list: &serde_json::Value| {
        let file = list["items"][0]["picture"]["file"]
            .as_str()
            .unwrap()
            .to_owned();
        let blob = get(&format!("/files/{file}")).bytes().unwrap();
        (
            file.clone(),
            share_crypto::open_as(&key, &blob, &file_aad(&file)).unwrap(),
        )
    };

    let made = list();
    assert_eq!(made["items"].as_array().unwrap().len(), 2);
    let (old, shown) = picture(&made);
    assert_eq!(shown, w.drawn(&first.id));
    assert_eq!(get("/marks").status().as_u16(), 200);

    w.services
        .findings_save(&first.id, w.input(&first, "One", &[cover(0.1)]))
        .unwrap();
    w.services.share_update_finding(&first.id).unwrap();
    let (new, shown) = picture(&list());
    assert_ne!(new, old);
    assert_eq!(shown, w.drawn(&first.id));
    assert_eq!(get(&format!("/files/{old}")).status().as_u16(), 404);

    w.services
        .findings_act(&first.id, &FindingAction::Close)
        .unwrap();
    w.services.share_findings_pass().unwrap();
    assert_eq!(list()["items"][0]["state"], "done");

    w.services.share_revoke(&share.id).unwrap();
    assert!(w.services.shares_list().unwrap().is_empty());
    assert_eq!(get("").status().as_u16(), 404);
    assert_eq!(get(&format!("/files/{new}")).status().as_u16(), 404);
}

/// The steps of a finding (21G), end to end against the dev service: four pictures with a cover on the third, a return with
/// two of them taken again, and nothing the service has ever got shows what is under the cover.
#[test]
#[ignore = "talks to share-dev.pewit.my.id; run by hand"]
fn dev_service_carries_the_steps_of_a_finding() {
    use crate::domain::share::DEV_HOST;
    use crate::native::picture::testing::pixels;
    use crate::services::share_http::HttpTransport;

    /// Whether the middle of the cover is one colour, as only a cover is in these noisy pictures.
    fn is_covered(picture: &[u8]) -> bool {
        let (all, width, height) = pixels(picture);
        let at = |x: f64, y: f64| {
            let (x, y) = (
                (f64::from(width) * x) as usize,
                (f64::from(height) * y) as usize,
            );
            all[(y * width as usize + x) * 4..][..3].to_vec()
        };
        [0.15, 0.2, 0.25]
            .into_iter()
            .flat_map(|x| [0.2, 0.35, 0.5].map(|y| at(x, y)))
            .all(|colour| colour == at(0.2, 0.3))
    }

    let mut w = world();
    w.services = w
        .services
        .with_share_transport(Arc::new(HttpTransport::new(DEV_HOST)));
    let made = w.steps("Paying fails at the third step", 4);
    let mut pictures = made.pictures_with(&[]);
    pictures[2].marks = vec![cover(0.1)];
    let one = w.arrange(&made, pictures);
    let share = w
        .services
        .share_findings_create(ShareKind::Project, &w.project.id, UNTIL_DONE, &|_, _| {})
        .unwrap();
    let (id, key) = parse_link(&w.services.share_link(&share.id).unwrap()).unwrap();
    let key = share_crypto::from_base64url(&key).unwrap();
    let get = |path: &str| {
        reqwest::blocking::get(format!("{DEV_HOST}/api/v1/shares/{id}{path}")).unwrap()
    };
    // The names in the list, in their order, and what a developer's browser makes of them.
    let shown = || -> (Vec<String>, Vec<Vec<u8>>) {
        let blob = get("").bytes().unwrap();
        let list: serde_json::Value =
            serde_json::from_slice(&share_crypto::open(&key, &blob).unwrap()).unwrap();
        let item = &list["items"][0];
        std::iter::once(&item["picture"])
            .chain(item["more"].as_array().unwrap())
            .map(|picture| {
                let file = picture["file"].as_str().unwrap().to_owned();
                let blob = get(&format!("/files/{file}")).bytes().unwrap();
                let bytes = share_crypto::open_as(&key, &blob, &file_aad(&file)).unwrap();
                (file, bytes)
            })
            .unzip()
    };
    let covers = |pictures: &[Vec<u8>]| {
        pictures
            .iter()
            .map(|one| is_covered(one))
            .collect::<Vec<_>>()
    };

    let (files, before) = shown();
    assert_eq!(before, w.all_drawn(&one.id));
    assert_eq!(covers(&before), [false, false, true, false]);

    // Fixed, checked, still wrong: the second and the third as they look now. The cover stays where it was.
    w.act(&one, FindingAction::Fix);
    let anew = |at: usize, width| {
        (
            Some(one.pictures[at].id.clone()),
            sample(width, 48, Format::Png),
        )
    };
    w.services
        .findings_return_with(&one.id, "Not on step 3", vec![anew(1, 71), anew(2, 72)])
        .unwrap();
    w.services.share_update(&share.id).unwrap();
    let (again, after) = shown();
    assert_eq!(after, w.all_drawn(&one.id));
    assert_eq!(covers(&after), [false, false, true, false]);
    assert_eq!((&again[0], &again[3]), (&files[0], &files[3]));
    for old in &files[1..3] {
        assert!(!again.contains(old));
        assert_eq!(get(&format!("/files/{old}")).status().as_u16(), 404);
    }

    w.services.share_revoke(&share.id).unwrap();
    for file in &again {
        assert_eq!(get(&format!("/files/{file}")).status().as_u16(), 404);
    }
}

#[test]
fn after_an_older_backup_a_link_waits_and_then_shows_what_is_here() {
    let w = world();
    let one = w.finding("Shows a password");
    let two = w.finding("Total is wrong");
    let share = w.create().unwrap();
    let dir = std::env::temp_dir().join(format!("pewit-restored-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let backup = dir.join(crate::store::db::DB_FILE);
    w.services
        .read(|conn, _| {
            conn.execute("VACUUM INTO ?1", [backup.to_string_lossy()])?;
            Ok(())
        })
        .unwrap();

    // After the backup: a cover, so the first picture is deleted at the service, and one more finding.
    w.save(&one.id, "Shows a password", vec![cover(0.1)]);
    w.finding("Came later");
    w.services.share_update(&share.id).unwrap();
    let newest = w.service.blob(&share.id);

    let clock = w.clock.now_ms_for_test();
    let old = Services::new(
        crate::store::db::open(&dir, clock).unwrap(),
        w.clock.clone(),
        Arc::new(crate::services::UuidV7),
        crate::store::docfiles::DocFiles::new(dir.join("docs")),
    )
    .with_pictures(w.temp.files.clone())
    .with_share_transport(w.service.clone());
    old.share_findings_restored().unwrap();
    let before = w.service.calls();

    // Neither a pass, nor a state, nor asking for answers touches what readers have.
    old.findings_act(&two.id, &FindingAction::Close).unwrap();
    old.share_findings_pass().unwrap();
    old.share_answers_check(true, false).unwrap();
    assert_eq!(w.service.blob(&share.id), newest);
    assert_eq!(w.service.calls(), before, "nothing is asked or sent");
    assert_eq!(w.seen(&share.id).pictures.len(), 3);
    // The switch is kept and goes along later: the list of this Mac is not sent without a word.
    let switched = old.share_set_answers(&share.id, false).unwrap();
    assert!(!switched.answers && switched.changed);
    assert_eq!(w.service.calls(), before);
    // What the readers see is not known, so a cover may be missing there.
    assert!(old.share_uncovered(&one.id).unwrap().uncovered.is_empty());
    old.findings_save(&one.id, w.input(&one, "Shows a password", &[cover(0.1)]))
        .unwrap();
    assert_eq!(old.share_uncovered(&one.id).unwrap().uncovered, [1]);
    let shown = old.shares_list().unwrap().remove(0);
    assert!(shown.uncovered);
    assert!(shown.changed && !shown.waiting, "Update link is offered");

    // An update that fails halfway leaves the readers with what they had.
    w.service.fail_next(TransportError::Offline);
    assert!(old.share_update(&share.id).is_err());
    assert_eq!(w.service.blob(&share.id), newest);
    assert_eq!(w.seen(&share.id).pictures.len(), 3);

    // Now the person says so: the list and its pictures are those of this Mac.
    let updated = old.share_update(&share.id).unwrap();
    assert!(!updated.changed && !updated.waiting);
    let seen = w.seen(&share.id);
    assert_eq!(seen.titles, ["Shows a password", "Total is wrong"]);
    assert_eq!(seen.states, ["open", "done"]);
    assert_eq!(seen.pictures.len(), 2);
    assert_eq!(seen.raw["answers"], false);
    assert!(old.share_uncovered(&one.id).unwrap().uncovered.is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}
