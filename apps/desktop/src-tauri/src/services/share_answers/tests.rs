use super::*;
use crate::domain::findings::Finding;
use crate::domain::findings::state::FindingAction;
use crate::domain::now::NowKind;
use crate::domain::share::{DAY_MS, Share, ShareKind, parse_link};
use crate::services::FindingsLink;
use crate::services::share::TransportError;
use crate::services::share_findings::tests::{UNTIL_DONE, World, back, world};

impl World {
    fn link_key(&self, id: &str) -> Vec<u8> {
        let (_, key) = parse_link(&self.services.share_link(id).unwrap()).unwrap();
        share_crypto::from_base64url(&key).unwrap()
    }

    /// A developer marks a finding on the page, for its round.
    pub(in crate::services) fn answer(
        &self,
        link: &Share,
        finding: &Finding,
        round: u32,
        state: &str,
        by: &str,
    ) -> String {
        let plain =
            serde_json::json!({"v": 1, "round": round, "state": state, "by": by}).to_string();
        self.service.answer(
            &link.id,
            &self.link_key(&link.id),
            &finding_key(&finding.id),
            &plain,
        )
    }

    /// The person looks at the findings, a while after the last time.
    pub(in crate::services) fn look(&self) -> AnswersReport {
        self.minutes(1);
        self.services.share_answers_check(true, false).unwrap()
    }

    pub(in crate::services) fn minutes(&self, minutes: i64) {
        self.tick(jiff::SignedDuration::from_mins(minutes));
    }

    fn state(&self, finding: &Finding) -> (FindingState, u32, Option<String>) {
        let now = self.services.findings_get(&finding.id).unwrap();
        (now.state, now.round, now.marked_by)
    }

    fn asked(&self) -> usize {
        let calls = self.service.calls();
        calls.iter().filter(|call| *call == "read_marks").count()
    }

    fn share_space(&self) -> Share {
        self.services
            .share_findings_create(ShareKind::Findings, &self.space, UNTIL_DONE, &|_, _| {})
            .unwrap()
    }
}

use crate::domain::share_findings::finding_key;

const OPEN: FindingState = FindingState::Open;
const FIXED: FindingState = FindingState::Fixed;

/// The titles and names of what is announced.
fn said(report: &AnswersReport) -> Vec<(&str, &str)> {
    report
        .ready
        .iter()
        .map(|one| (one.title.as_str(), one.by.as_str()))
        .collect()
}

/// The whole round trip (exit criterion of 19H).
#[test]
fn a_finding_is_shared_fixed_returned_fixed_again_and_done() {
    let w = world();
    let total = w.finding("Total is wrong");
    let link = w.create().unwrap();

    w.answer(&link, &total, 1, "fixed", "Budi");
    let report = w.look();
    assert_eq!(report.findings, std::slice::from_ref(&total.id));
    assert_eq!(said(&report), [("Total is wrong", "Budi")]);
    assert_eq!(w.state(&total), (FIXED, 1, Some("Budi".into())));
    assert_eq!(
        w.services.findings_get(&total.id).unwrap().marked_at,
        Some(w.clock.now_ms_for_test() - 60_000),
        "when the developer said so"
    );
    w.pass();
    assert_eq!(w.seen(&link.id).states, ["fixed"]);
    assert_eq!(w.seen(&link.id).raw["items"][0]["by"], "Budi");

    w.act(&total, back("Still without tax"));
    w.pass();
    let seen = w.seen(&link.id);
    assert_eq!(
        (&seen.states[0][..], &seen.raw["items"][0]["round"]),
        ("open", &2.into())
    );
    // The answer to the first round is still there, and says nothing any more.
    let report = w.look();
    assert_eq!((report.findings.len(), report.ready.len()), (0, 0));
    assert_eq!(w.state(&total), (OPEN, 2, None));

    w.answer(&link, &total, 2, "fixed", "Sari");
    assert_eq!(said(&w.look()), [("Total is wrong", "Sari")]);
    w.act(&total, FindingAction::Close);
    w.pass();
    assert_eq!(w.seen(&link.id).states, ["done"]);

    // Everything is done: nothing is asked any more.
    let before = w.asked();
    w.minutes(60);
    let report = w.services.share_answers_check(false, false).unwrap();
    assert_eq!((report.next, w.asked()), (None, before));
}

#[test]
fn nothing_is_asked_without_a_link_that_needs_it() {
    let check = |w: &World| w.services.share_answers_check(false, false).unwrap();
    let quiet = |w: &World, why: &str| {
        w.minutes(600);
        w.service.forget_calls();
        assert_eq!(check(w), AnswersReport::default(), "{why}");
        w.services.share_answers_check(true, false).unwrap();
        assert!(w.service.calls().is_empty(), "{why}");
    };

    let w = world();
    let one = w.finding("One");
    quiet(&w, "no link");

    let link = w.create().unwrap();
    w.service.forget_calls();
    assert!(check(&w).next.is_some());
    assert_eq!(w.asked(), 1, "a link that needs it is asked");

    w.services.share_set_answers(&link.id, false).unwrap();
    quiet(&w, "answers are off");
    w.services.share_set_answers(&link.id, true).unwrap();

    w.services.shares_set_enabled(false).unwrap();
    quiet(&w, "sharing is off");
    w.services.shares_set_enabled(true).unwrap();

    w.services
        .spaces_create(crate::domain::model::NewSpace {
            name: "Other".into(),
            color: None,
        })
        .unwrap();
    w.services.spaces_set_archived(&w.space, true).unwrap();
    quiet(&w, "the Space is archived");
    w.services.spaces_set_archived(&w.space, false).unwrap();

    w.act(&one, FindingAction::Close);
    w.pass();
    quiet(&w, "everything is done");
    w.act(&one, back(""));
    w.pass();

    w.service.fail_next(TransportError::Refused);
    w.act(&one, FindingAction::Fix);
    w.pass();
    quiet(&w, "the service refused the link");
}

#[test]
fn a_link_that_ended_is_not_asked() {
    let w = world();
    w.finding("One");
    let days = FindingsLink {
        days: Some(1),
        answers: true,
        writing: false,
    };
    w.services
        .share_findings_create(ShareKind::Project, &w.project.id, days, &|_, _| {})
        .unwrap();
    w.later(2);
    w.service.forget_calls();
    assert_eq!(
        w.services.share_answers_check(true, false).unwrap(),
        AnswersReport::default()
    );
    assert!(w.service.calls().is_empty());
}

#[test]
fn it_is_asked_every_five_minutes_and_less_often_while_it_fails() {
    let w = world();
    w.finding("One");
    w.create().unwrap();
    let check = || w.services.share_answers_check(false, false).unwrap().next;
    let minutes = |n: u64| Some(Duration::from_secs(n * 60));
    assert_eq!(check(), minutes(5));
    w.minutes(4);
    assert_eq!((check(), w.asked()), (minutes(1), 1));
    w.minutes(1);
    assert_eq!((check(), w.asked()), (minutes(5), 2));

    w.service.set_online(false);
    for (after, wait) in [(5, 10), (10, 20), (20, 40), (40, 60), (60, 60)] {
        w.minutes(after);
        assert_eq!(check(), minutes(wait));
    }
    // The person looks: at once, and that it works ends the long waits.
    w.service.set_online(true);
    assert_eq!(w.look().next, minutes(5));
}

#[test]
fn links_that_were_never_asked_do_not_spin_without_a_connection() {
    let w = world();
    w.finding("One");
    w.create().unwrap();
    w.share_space();
    w.service.set_online(false);
    let report = w.services.share_answers_check(false, false).unwrap();
    assert_eq!(
        (report.next, w.asked()),
        (Some(Duration::from_secs(600)), 1)
    );
}

#[test]
fn on_low_power_only_the_person_asks() {
    let w = world();
    w.finding("One");
    w.create().unwrap();
    let report = w.services.share_answers_check(false, true).unwrap();
    assert_eq!(
        (report.next, w.asked()),
        (Some(Duration::from_secs(300)), 0)
    );
    w.services.share_answers_check(true, true).unwrap();
    assert_eq!(w.asked(), 1);
    // Not again in the same moment.
    w.services.share_answers_check(true, true).unwrap();
    assert_eq!(w.asked(), 1);
}

#[test]
fn an_answer_the_tester_took_back_stays_taken_back_until_somebody_answers_again() {
    let w = world();
    let one = w.finding("One");
    let link = w.create().unwrap();
    let first = w.answer(&link, &one, 1, "fixed", "Budi");
    w.look();
    w.act(&one, FindingAction::Unfix);
    w.pass();
    let item = w.seen(&link.id).raw["items"][0].clone();
    assert_eq!(
        (item["state"].as_str(), item["seen"].as_str()),
        (Some("open"), Some(&first[..]))
    );
    assert!(w.look().findings.is_empty());
    assert_eq!(w.state(&one), (OPEN, 1, None));

    // The developer says so again: it counts, and is not announced twice in one round.
    w.answer(&link, &one, 1, "fixed", "Budi");
    let report = w.look();
    assert_eq!((report.findings.len(), report.ready), (1, vec![]));
    assert_eq!(w.state(&one), (FIXED, 1, Some("Budi".into())));
}

#[test]
fn a_developer_can_take_a_mark_back_also_over_one_made_by_hand() {
    let w = world();
    let one = w.finding("One");
    let link = w.create().unwrap();
    w.answer(&link, &one, 1, "open", "Budi");
    let report = w.look();
    assert!(report.findings.is_empty() && report.ready.is_empty());
    // Marked by hand after that: the old "not fixed" does not undo it.
    w.act(&one, FindingAction::Fix);
    w.pass();
    w.look();
    assert_eq!(w.state(&one), (FIXED, 1, None));
    // A name comes with the answer, without a message: the tester knew.
    w.answer(&link, &one, 1, "fixed", "Budi");
    let report = w.look();
    assert_eq!((report.findings.len(), report.ready), (1, vec![]));
    w.answer(&link, &one, 1, "open", "Budi");
    w.look();
    assert_eq!(w.state(&one), (OPEN, 1, None));
}

#[test]
fn what_the_tester_closed_stays_closed() {
    let w = world();
    let (one, _) = (w.finding("One"), w.finding("Two"));
    let link = w.create().unwrap();
    w.act(&one, FindingAction::Close);
    w.answer(&link, &one, 1, "fixed", "Budi");
    let report = w.look();
    assert!(report.findings.is_empty() && report.ready.is_empty());
    assert_eq!(w.state(&one).0, FindingState::Done);
}

#[test]
fn answers_that_came_together_are_one_report_and_unreadable_ones_are_skipped() {
    let w = world();
    let (one, two, three) = (w.finding("One"), w.finding("Two"), w.words_only("Three"));
    let link = w.create().unwrap();
    w.answer(&link, &one, 1, "fixed", " Budi\u{202e} ");
    w.answer(&link, &two, 1, "fixed", "");
    w.service
        .answer_raw(&link.id, &finding_key(&three.id), vec![1; 80]);
    let report = w.look();
    let mut titles: Vec<(String, String)> = report
        .ready
        .into_iter()
        .map(|one| (one.title, one.by))
        .collect();
    titles.sort();
    assert_eq!(
        titles,
        [("One".into(), "Budi".into()), ("Two".into(), String::new())]
    );
    assert_eq!(w.state(&two), (FIXED, 1, None));
    assert_eq!(w.state(&three), (OPEN, 1, None));
}

#[test]
fn an_answer_moved_to_another_finding_or_link_does_not_count() {
    let w = world();
    let (one, two) = (w.finding("One"), w.finding("Two"));
    let link = w.create().unwrap();
    let key = w.link_key(&link.id);
    let blob = share_crypto::seal_as(
        &key,
        &[7; 12],
        br#"{"v":1,"round":1,"state":"fixed","by":""}"#,
        &answer_aad(&link.id, &finding_key(&one.id)),
    )
    .unwrap();
    w.service.answer_raw(&link.id, &finding_key(&two.id), blob);
    assert!(w.look().findings.is_empty());
}

#[test]
fn a_finding_in_the_link_of_its_project_and_of_its_space_takes_both_answers_once() {
    let w = world();
    let one = w.finding("One");
    let project = w.create().unwrap();
    let space = w.share_space();
    w.answer(&project, &one, 1, "fixed", "Budi");
    assert_eq!(w.look().ready.len(), 1);
    w.pass();
    assert_eq!(w.seen(&space.id).states, ["fixed"]);
    w.answer(&space, &one, 1, "fixed", "Sari");
    let report = w.look();
    assert!(report.ready.is_empty());
    assert_eq!(w.state(&one), (FIXED, 1, Some("Sari".into())));
    // Both know which of their answers is in there.
    w.act(&one, FindingAction::Unfix);
    w.pass();
    assert!(w.look().findings.is_empty());
    assert_eq!(w.state(&one), (OPEN, 1, None));
}

#[test]
fn answers_of_findings_that_left_are_removed_and_the_rest_stays() {
    let w = world();
    let (one, two) = (w.finding("One"), w.finding("Two"));
    let link = w.create().unwrap();
    w.answer(&link, &one, 1, "fixed", "");
    w.answer(&link, &two, 1, "fixed", "");
    w.look();
    w.pass();
    w.services.findings_delete(&one.id).unwrap();
    // The service still has the older list: nothing is removed yet.
    w.service.set_online(false);
    w.pass();
    w.service.set_online(true);
    w.look();
    assert_eq!(w.service.answered_keys(&link.id).len(), 2);
    w.pass();
    // A call that fails on the way is made up for the next time.
    for (call, lost) in [(0, false), (1, false), (1, true)] {
        w.service.fail_at(call, lost);
        w.look();
        w.minutes(90);
    }
    w.look();
    assert_eq!(w.service.answered_keys(&link.id), [finding_key(&two.id)]);
    // With nothing new, the answers are not sent again.
    w.look();
    assert_eq!(w.service.calls().last().map(String::as_str), Some("(same)"));
}

#[test]
fn an_answer_that_was_not_heard_is_taken_over_the_next_time() {
    let w = world();
    let one = w.finding("One");
    let link = w.create().unwrap();
    w.answer(&link, &one, 1, "fixed", "Budi");
    for lost in [false, true] {
        w.service.fail_at(0, lost);
        assert!(w.look().findings.is_empty());
    }
    assert_eq!(said(&w.look()), [("One", "Budi")]);
}

#[test]
fn a_link_the_service_forgot_is_forgotten_here() {
    let w = world();
    w.finding("One");
    let link = w.create().unwrap();
    w.service.forget(&link.id);
    let report = w.look();
    assert_eq!((report.gone, report.next), (vec![link.id], None));
    assert!(w.services.shares_list().unwrap().is_empty());
}

/// The bucket drops an answer after 31 days, so the list has to hold it by then.
#[test]
fn a_list_whose_end_moves_holds_the_answers() {
    let w = world();
    let (one, _) = (w.finding("One"), w.finding("Two"));
    let link = w.create().unwrap();
    w.answer(&link, &one, 1, "fixed", "Budi");
    w.look();
    w.later(16);
    w.pass();
    assert_eq!(
        w.service.ends(&link.id),
        Some(w.clock.now_ms_for_test() + 30 * DAY_MS)
    );
    let item = w.seen(&link.id).raw["items"][0].clone();
    assert_eq!(
        (item["state"].as_str(), item["by"].as_str()),
        (Some("fixed"), Some("Budi"))
    );
}

/// The real thing against the dev service, with an answer sent the way the page does. Run by hand:
/// `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml dev_service -- --ignored`.
#[test]
#[ignore = "talks to share-dev.pewit.my.id; run by hand"]
fn dev_service_carries_an_answer_back() {
    use crate::domain::share::DEV_HOST;
    use crate::domain::share_findings::mark_token;
    use crate::services::share_http::HttpTransport;

    let mut w = world();
    w.services = w
        .services
        .with_share_transport(std::sync::Arc::new(HttpTransport::new(DEV_HOST)));
    let (one, two) = (w.words_only("One"), w.words_only("Two"));
    let link = w.create().unwrap();
    let key = w.link_key(&link.id);
    let client = reqwest::blocking::Client::new();
    let send = |finding: &Finding, round: u32| {
        let name = finding_key(&finding.id);
        let plain = format!(r#"{{"v":1,"round":{round},"state":"fixed","by":"Budi"}}"#);
        let blob = share_crypto::seal_as(
            &key,
            &[round as u8; 12],
            plain.as_bytes(),
            &answer_aad(&link.id, &name),
        )
        .unwrap();
        let answer = client
            .put(format!("{DEV_HOST}/api/v1/shares/{}/marks/{name}", link.id))
            .header(
                "authorization",
                format!("Bearer {}", mark_token(&key).unwrap()),
            )
            .header("content-type", "application/octet-stream")
            .header("if-none-match", "*")
            .body(blob)
            .send()
            .unwrap();
        assert_eq!(answer.status().as_u16(), 200);
    };
    send(&one, 1);
    send(&two, 1);
    assert_eq!(w.look().ready.len(), 2);
    assert_eq!(w.state(&one), (FIXED, 1, Some("Budi".into())));
    w.pass();
    w.services.findings_delete(&two.id).unwrap();
    w.pass();
    w.look();
    let left: serde_json::Value = serde_json::from_slice(
        &reqwest::blocking::get(format!("{DEV_HOST}/api/v1/shares/{}/marks", link.id))
            .unwrap()
            .bytes()
            .unwrap(),
    )
    .unwrap();
    assert_eq!(left["marks"].as_array().unwrap().len(), 1);
    // The tag of the last time is known by the service.
    w.look();
    w.services.share_revoke(&link.id).unwrap();
}

// Texts (21F, D-179).

impl World {
    /// A link whose readers may write.
    pub(in crate::services) fn create_to_write(&self) -> Share {
        let link = self.create().unwrap();
        self.services.share_set_writing(&link.id, true).unwrap()
    }

    /// An answer with a text. `id` is the first letter of the id the page made: 16 bytes in
    /// base64url, which cannot end in any letter.
    pub(in crate::services) fn write(
        &self,
        link: &Share,
        finding: &Finding,
        (round, state): (u32, &str),
        (id, kind, text): (&str, &str, &str),
    ) {
        let say = serde_json::json!({"id": format!("{id:A<22}"), "kind": kind, "text": text});
        let plain =
            serde_json::json!({"v": 2, "round": round, "state": state, "by": "Budi", "say": say});
        self.service.answer(
            &link.id,
            &self.link_key(&link.id),
            &finding_key(&finding.id),
            &plain.to_string(),
        );
    }

    /// The finding as it is, after a look whether Home counts by the same rule as the list.
    fn now(&self, finding: &Finding) -> Finding {
        let all = self.services.findings_list(Some(&self.space)).unwrap();
        let waiting = all.iter().filter(|one| one.waiting).count();
        let home = self.services.now_list(9).unwrap().rows;
        let counted = home
            .iter()
            .filter(|row| row.kind == NowKind::FindingsWaiting)
            .filter_map(|row| row.count)
            .sum::<u32>();
        assert_eq!(counted as usize, waiting);
        self.services.findings_get(&finding.id).unwrap()
    }

    fn texts(&self, finding: &Finding) -> Vec<String> {
        let talk = self.now(finding).talk;
        talk.into_iter().map(|one| one.text).collect()
    }
}

#[test]
fn a_question_a_reply_fixed_still_wrong_and_done() {
    let w = world();
    let one = w.finding("One");
    let link = w.create_to_write();
    assert_eq!(w.seen(&link.id).raw["replies"], true);

    w.write(&link, &one, (1, "open"), ("A", "question", "Which card?"));
    let report = w.look();
    assert_eq!(report.findings, std::slice::from_ref(&one.id));
    assert!(report.ready.is_empty());
    let wrote = &report.wrote[0];
    assert_eq!((&wrote.title[..], &wrote.by[..]), ("One", "Budi"));
    assert!(w.now(&one).waiting);
    w.pass();
    let item = w.seen(&link.id).raw["items"][0].clone();
    assert_eq!(item["talk"][0]["id"], "A".repeat(22));
    assert!(item["seen"].is_string(), "the page has room for another");

    assert!(!w.services.findings_reply(&one.id, "Visa").unwrap().waiting);
    w.pass();
    let reply = w.seen(&link.id).raw["items"][0]["talk"][1].clone();
    assert_eq!(
        (&reply["text"], &reply["from"]),
        (&"Visa".into(), &"tester".into())
    );
    assert!(reply.get("id").is_none(), "an id of Pewit never leaves it");

    // The page had not seen that the text was read, and sent it along once more.
    w.write(&link, &one, (1, "fixed"), ("A", "question", "Which card?"));
    let report = w.look();
    assert_eq!((report.ready.len(), report.wrote.len()), (1, 0));
    assert_eq!(w.texts(&one), ["Which card?", "Visa"]);

    w.act(&one, back("Still"));
    w.act(&one, FindingAction::Close);
    assert!(w.services.findings_reply(&one.id, "Late").is_err());
    assert_eq!(w.texts(&one).len(), 2);
}

#[test]
fn a_question_that_was_not_read_yet_comes_with_fixed_and_waits_when_it_is_taken_back() {
    let w = world();
    let one = w.finding("One");
    let link = w.create_to_write();
    w.write(&link, &one, (1, "fixed"), ("A", "question", "Like this?"));
    let report = w.look();
    assert_eq!((report.ready.len(), report.wrote.len()), (1, 1));
    assert_eq!(report.findings.len(), 1);
    assert!(!w.now(&one).waiting, "it is ready to check instead");
    w.answer(&link, &one, 1, "open", "Budi");
    w.look();
    assert!(w.now(&one).waiting);
    // Returning it is an answer too.
    w.act(&one, FindingAction::Fix);
    w.act(&one, back("No, like that"));
    assert!(!w.now(&one).waiting);
}

#[test]
fn a_link_whose_readers_may_not_write_takes_the_state_and_no_text() {
    let w = world();
    let one = w.finding("One");
    let link = w.create().unwrap();
    assert!(!link.writing);
    assert!(w.seen(&link.id).raw.get("replies").is_none());
    w.write(
        &link,
        &one,
        (1, "fixed"),
        ("A", "intended", "It is meant so"),
    );
    let report = w.look();
    assert_eq!((report.ready.len(), report.wrote.len()), (1, 0));
    assert!(w.texts(&one).is_empty());

    // Turned off later: what was written stays.
    w.services.share_set_writing(&link.id, true).unwrap();
    w.write(
        &link,
        &one,
        (1, "open"),
        ("B", "intended", "It is meant so"),
    );
    w.look();
    w.services.share_set_writing(&link.id, false).unwrap();
    w.write(&link, &one, (1, "open"), ("C", "question", "Hello?"));
    assert!(w.look().wrote.is_empty());
    assert_eq!(w.texts(&one), ["It is meant so"]);
}

#[test]
fn a_text_to_a_closed_finding_is_read_when_it_is_opened_again() {
    let w = world();
    let (one, _) = (w.finding("One"), w.finding("Two"));
    let link = w.create_to_write();
    w.write(&link, &one, (1, "open"), ("A", "question", "Why?"));
    w.act(&one, FindingAction::Close);
    assert!(w.look().wrote.is_empty());
    w.pass();
    w.look();
    assert!(w.texts(&one).is_empty());

    w.act(&one, back("Again"));
    w.pass();
    assert_eq!(w.look().wrote.len(), 1);
    assert_eq!(w.state(&one), (OPEN, 2, None));
    assert!(w.now(&one).waiting, "nobody has answered it yet");
    // One about a round that has not been is not from the page.
    w.write(&link, &one, (9, "open"), ("B", "question", "Hm"));
    assert!(w.look().wrote.is_empty());
}

#[test]
fn messages_keep_the_order_they_came_in_and_the_newest_fifty() {
    let w = world();
    let one = w.finding("One");
    let link = w.create_to_write();
    let letters: Vec<String> = ('A'..='Z').chain('a'..='z').map(String::from).collect();
    for letter in &letters {
        w.write(&link, &one, (1, "open"), (letter, "question", letter));
        assert_eq!(w.look().wrote.len(), 1);
    }
    assert_eq!(w.texts(&one), letters[2..]);
    w.pass();
    let talk = w.seen(&link.id).raw["items"][0]["talk"].clone();
    assert_eq!(talk.as_array().unwrap().len(), 6);

    // The clock of this Mac is behind: a reply still comes after what it replies to.
    w.tick(jiff::SignedDuration::from_mins(-60));
    let talk = w.services.findings_reply(&one.id, "Yes").unwrap().talk;
    assert_eq!(talk.last().unwrap().text, "Yes");
    assert!(talk.is_sorted_by_key(|one| one.at));
}

#[test]
fn both_links_of_a_finding_show_what_was_written_on_one() {
    let w = world();
    let one = w.finding("One");
    let project = w.create_to_write();
    let space = w.share_space();
    w.write(&project, &one, (1, "open"), ("A", "question", "Why?"));
    assert_eq!(w.look().wrote.len(), 1);
    w.pass();
    let shown = |link: &Share| w.seen(&link.id).raw["items"][0]["talk"][0]["text"].clone();
    assert_eq!(
        (shown(&project), shown(&space)),
        ("Why?".into(), "Why?".into())
    );
}

/// The browsers of two developers (`services/share/scripts/two-developers.mjs`).
struct Developers {
    child: std::process::Child,
    said: std::io::Lines<std::io::BufReader<std::process::ChildStdout>>,
}

impl Developers {
    fn on(link: &str) -> Self {
        use std::io::BufRead;
        use std::process::{Command, Stdio};
        let share = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../services/share");
        let mut child = Command::new("node")
            .arg("scripts/two-developers.mjs")
            .current_dir(share)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let said = std::io::BufReader::new(child.stdout.take().unwrap()).lines();
        let mut developers = Self { child, said };
        developers.tell(link);
        developers
    }

    fn tell(&mut self, line: &str) {
        use std::io::Write;
        writeln!(self.child.stdin.as_mut().unwrap(), "{line}").unwrap();
        assert_eq!(self.said.next().unwrap().unwrap(), "ok", "after {line}");
    }

    fn both_see(&mut self, state: &str, talk: &[&str]) {
        for who in [0, 1] {
            let step = serde_json::json!({"who": who, "do": "see", "state": state, "talk": talk});
            self.tell(&step.to_string());
        }
    }
}

impl Drop for Developers {
    fn drop(&mut self) {
        drop(self.child.stdin.take());
        let _ = self.child.wait();
    }
}

/// The exit criterion of 21F: two browsers and Pewit on one finding, against the dev service with the page that is there.
/// `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml dev_service -- --ignored`.
#[test]
#[ignore = "talks to share-dev.pewit.my.id and needs the browsers of Playwright; run by hand"]
fn dev_service_talks_with_two_developers() {
    use crate::domain::share::DEV_HOST;
    use crate::services::share_http::HttpTransport;

    let mut w = world();
    w.services = w
        .services
        .with_share_transport(std::sync::Arc::new(HttpTransport::new(DEV_HOST)));
    let one = w.words_only("One");
    let link = w.create_to_write();
    let mut developers = Developers::on(&w.services.share_link(&link.id).unwrap());

    developers.tell(r#"{"who": 0, "do": "ask", "text": "Which card?"}"#);
    let report = w.look();
    assert_eq!((report.wrote.len(), report.ready.len()), (1, 0));
    assert_eq!(report.wrote[0].by, "Dina");
    assert!(w.now(&one).waiting);
    w.pass();
    developers.both_see("Not done", &["Which card?"]);
    w.services.findings_reply(&one.id, "Mastercard").unwrap();
    w.pass();
    developers.both_see("Not done", &["Which card?", "Mastercard"]);

    developers.tell(r#"{"who": 1, "do": "fix"}"#);
    let report = w.look();
    assert_eq!((report.wrote.len(), report.ready.len()), (0, 1));
    w.pass();
    w.act(&one, back("Still"));
    w.pass();
    developers.both_see("Returned", &["Which card?", "Mastercard"]);

    // Asked and then fixed by somebody else before Pewit looked: both arrive.
    developers.tell(r#"{"who": 0, "do": "ask", "text": "Also Visa?"}"#);
    developers.both_see("Returned", &["Which card?", "Mastercard", "Also Visa?"]);
    developers.tell(r#"{"who": 1, "do": "fix"}"#);
    let report = w.look();
    assert_eq!((report.wrote.len(), report.ready.len()), (1, 1));
    assert_eq!(w.state(&one), (FIXED, 2, Some("Budi".into())));
    w.pass();
    assert!(w.look().wrote.is_empty(), "taken over once");
    w.act(&one, FindingAction::Close);
    w.pass();
    developers.both_see("Done", &["Which card?", "Mastercard", "Also Visa?"]);
    drop(developers);
    w.services.share_revoke(&link.id).unwrap();
}
