//! Links that agents ask for (Phase 14E, D-097, `docs/MCP.md`). `share_create` never makes a link by itself: it asks
//! the person, who sees what, how big and for how long in Settings → AI access, with Deny as the default. Nobody
//! answering in two minutes counts as Deny. The agent learns the answer (and only then the link) with
//! `share_status`. Only the person can approve, through a Settings command: no tool approves.
//!
//! The item is checked twice: when the agent asks, and again when the person approves (it must still be in the
//! agent's Spaces and unchanged). A link carries only that one doc or note, never the docs it links to. Since 22G an agent
//! can ask for a list too: the open todos it names of one Space, which the person sees by title before saying yes.

use serde::Deserialize;
use serde_json::{Value, json};

use super::Services;
use super::agent_writes::{AgentChange, WriteOutcome};
use super::agents::AgentScope;
use super::note_outlet::{Outlet, leaving};
use super::share_bundle::Body;
use crate::domain::agent::{self, AgentTool, ToolError};
use crate::domain::approval::{
    ALLOWED_DAYS, Approval, ApprovalState, AskError, MAX_WAITING_PER_AGENT, WAIT_MS,
};
use crate::domain::error::{AppError, Entity};
use crate::domain::share::{self, ShareKind};
use crate::domain::share_list::MAX_ITEMS;
use crate::store::agent_activity::{self as log, ActivityRow};

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ShareCreateArgs {
    kind: ShareKind,
    /// The doc or note; for `todos`, the Space.
    id: String,
    #[serde(default)]
    todo_ids: Vec<String>,
    days: u32,
    idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ShareStatusArgs {
    request_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ShareRevokeArgs {
    share_id: String,
}

fn parse<T: serde::de::DeserializeOwned>(input: Value) -> Result<T, ToolError> {
    serde_json::from_value(input)
        .map_err(|error| ToolError::invalid(format!("The arguments are not valid: {error}.")))
}

/// What the agent is told about a request. The link itself is added by `share_status` once approved.
fn status_json(approval: &Approval) -> Value {
    let mut answer = json!({
        "request_id": approval.id,
        "title": approval.title,
        "days": approval.days,
    });
    let (status, extra) = match &approval.state {
        ApprovalState::Waiting => (
            "waiting",
            json!({
                "expires_at": approval.expires_at,
                "message": "Waiting for the person to approve in Pewit. Call share_status with this request_id in a few seconds.",
            }),
        ),
        ApprovalState::Approved {
            share_id,
            expires_at,
        } => (
            "approved",
            json!({"share_id": share_id, "link_expires_at": expires_at}),
        ),
        ApprovalState::Denied => ("denied", json!({"message": "The person said no."})),
        ApprovalState::Expired => (
            "expired",
            json!({"message": "Nobody answered in time, which counts as no."}),
        ),
        ApprovalState::Changed => (
            "changed",
            json!({"message": "The item changed before the person answered. Ask again if it is still wanted."}),
        ),
        ApprovalState::Failed => (
            "failed",
            json!({"message": "The person said yes, but Pewit could not make the link (for example no internet)."}),
        ),
    };
    answer["status"] = json!(status);
    if let (Some(answer), Some(extra)) = (answer.as_object_mut(), extra.as_object()) {
        answer.extend(extra.clone());
    }
    answer
}

/// The facts about an item that a request needs: its Space, title and a fingerprint of its content.
struct Item {
    space_id: String,
    title: String,
    stamp: String,
    /// The titles of the todos of a list.
    todos: Vec<String>,
}

impl Services {
    /// `members` are the todos of a list, each an open todo of the Space, and nothing for the other kinds.
    fn share_item(&self, kind: ShareKind, id: &str, members: &[String]) -> Result<Item, AppError> {
        match kind {
            ShareKind::Doc => {
                let doc = self.docs_get(id)?;
                Ok(Item {
                    space_id: doc.space_id,
                    title: doc.title,
                    stamp: doc.content_hash,
                    todos: Vec::new(),
                })
            }
            ShareKind::Note => {
                let note = leaving(self.notes_get(id)?, Outlet::Agent)
                    .ok_or_else(|| AppError::not_found(Entity::Note))?;
                Ok(Item {
                    space_id: note.space_id,
                    title: share::note_title(&note.title, &note.body),
                    stamp: format!("{}", note.updated_at),
                    todos: Vec::new(),
                })
            }
            ShareKind::Todos => {
                let members = self.share_list_members(id, members)?;
                let shown = self.share_list_shown(id, &members)?;
                let todos = match shown.body {
                    Body::List(items) => items.into_iter().map(|item| item.title).collect(),
                    _ => Vec::new(),
                };
                Ok(Item {
                    space_id: id.to_owned(),
                    title: shown.title,
                    stamp: shown.hash,
                    todos,
                })
            }
            ShareKind::Findings | ShareKind::Project => Err(AppError::not_found(Entity::Share)),
        }
    }

    fn approvals(&self) -> std::sync::MutexGuard<'_, crate::domain::approval::Approvals> {
        let mut approvals = self
            .approvals
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        approvals.tidy(self.moment().now_ms);
        approvals
    }

    /// `share_create`: asks the person for a link. Answers at once with a request to follow with `share_status`.
    pub(super) fn agent_share_request(
        &self,
        scope: &AgentScope,
        input: Value,
    ) -> Result<WriteOutcome, ToolError> {
        let args: ShareCreateArgs = parse(input)?;
        let key = agent::idempotency_key(&args.idempotency_key)?.to_string();
        let tool = AgentTool::ShareCreate.as_str();
        let (allowed, earlier) = self
            .read(|conn, _| {
                Ok((
                    log::has_tool(conn, &scope.agent_id, tool)?,
                    log::by_key(conn, &scope.agent_id, &key)?,
                ))
            })
            .map_err(|_| ToolError::internal())?;
        if !allowed {
            return Err(ToolError::forbidden());
        }
        // The same key again: the same request (or, once decided and logged, its answer).
        if let Some(asked) = self.approvals().by_key(&scope.agent_id, &key) {
            return Ok(WriteOutcome {
                result: status_json(asked),
                change: None,
            });
        }
        if let Some(earlier) = earlier {
            if earlier.tool != tool {
                return Err(ToolError::invalid(
                    "This idempotency_key was already used for another call.",
                ));
            }
            return Ok(WriteOutcome {
                result: serde_json::from_str(&earlier.result).unwrap_or(Value::Null),
                change: None,
            });
        }
        let list = args.kind == ShareKind::Todos;
        if !list && !matches!(args.kind, ShareKind::Doc | ShareKind::Note) {
            return Err(ToolError::invalid("kind must be doc, note or todos."));
        }
        if list == args.todo_ids.is_empty() {
            return Err(ToolError::invalid(
                "Give todo_ids for kind todos (with the Space as id), and only for that.",
            ));
        }
        if !ALLOWED_DAYS.contains(&args.days) {
            return Err(ToolError::invalid("days must be 1 or 7."));
        }
        if !self.shares_enabled().map_err(|_| ToolError::internal())? {
            return Err(ToolError::invalid(
                "Sharing is turned off in Pewit. The person can turn it on in Settings, Sharing.",
            ));
        }
        if list && !scope.sees(&args.id) {
            return Err(ToolError::not_found());
        }
        let item = match self.share_item(args.kind, &args.id, &args.todo_ids) {
            Ok(item) if scope.sees(&item.space_id) => item,
            Err(AppError::Invalid { .. }) if list => {
                return Err(ToolError::invalid(format!(
                    "todo_ids must be open todos of that Space, each once, {MAX_ITEMS} at most."
                )));
            }
            Ok(_) | Err(AppError::NotFound { .. }) => return Err(ToolError::not_found()),
            Err(_) => return Err(ToolError::internal()),
        };
        let already = self
            .shares_list()
            .map_err(|_| ToolError::internal())?
            .into_iter()
            .any(|link| {
                link.kind == args.kind
                    && link.item_id == args.id
                    && link.state == share::ShareState::Active
            });
        if already {
            return Err(ToolError::invalid("This already has a link."));
        }
        // What the person is asked about is exactly what would be sent: the item alone.
        let bytes = match self.share_preview(args.kind, &args.id, &args.todo_ids) {
            Ok(text) => i64::try_from(text.len()).unwrap_or(i64::MAX),
            Err(AppError::Invalid { .. }) => {
                return Err(ToolError::invalid("This is too large to share."));
            }
            Err(_) => return Err(ToolError::internal()),
        };
        let now_ms = self.moment().now_ms;
        let approval = Approval {
            id: self.ids.new_id(),
            agent_id: scope.agent_id.clone(),
            agent_name: scope.name.clone(),
            kind: args.kind,
            item_id: args.id,
            title: item.title.clone(),
            todos: item.todos,
            members: args.todo_ids,
            bytes,
            days: args.days,
            requested_at: now_ms,
            expires_at: now_ms + WAIT_MS,
            state: ApprovalState::Waiting,
            stamp: item.stamp,
            key,
            decided_at: None,
        };
        let mut approvals = self.approvals();
        let asked = approvals.ask(approval).map_err(|AskError::TooMany| {
            ToolError::invalid(format!(
                "Up to {MAX_WAITING_PER_AGENT} links can wait for the person at once. Wait for an answer first."
            ))
        })?;
        Ok(WriteOutcome {
            result: status_json(asked),
            change: Some(AgentChange {
                entity: Entity::Agent,
                id: asked.id.clone(),
                agent_name: scope.name.clone(),
                first_today: false,
                first_reply_today: false,
                asks_to_share: Some(item.title),
            }),
        })
    }

    /// `share_status`: how a request went; the link once the person approved it.
    pub(super) fn agent_share_status(
        &self,
        scope: &AgentScope,
        input: Value,
    ) -> Result<Value, ToolError> {
        let args: ShareStatusArgs = parse(input)?;
        let approval = self
            .approvals()
            .for_agent(&scope.agent_id, &args.request_id)
            .cloned()
            .ok_or_else(ToolError::not_found)?;
        let mut answer = status_json(&approval);
        if let ApprovalState::Approved { share_id, .. } = &approval.state {
            match self.share_link(share_id) {
                Ok(link) => answer["link"] = json!(link),
                // Taken back (or ended) since: there is no link to give.
                Err(_) => answer["status"] = json!("removed"),
            }
        }
        Ok(answer)
    }

    /// `share_revoke`: takes back a link this agent made (and only those), with no approval needed.
    pub(super) fn agent_share_revoke(
        &self,
        scope: &AgentScope,
        input: Value,
    ) -> Result<WriteOutcome, ToolError> {
        let args: ShareRevokeArgs = parse(input)?;
        let tool = AgentTool::ShareCreate.as_str();
        let made = self
            .read(|conn, _| {
                if !log::has_tool(conn, &scope.agent_id, tool)? {
                    return Ok(Err(ToolError::forbidden()));
                }
                Ok(Ok(log::by_item(
                    conn,
                    &scope.agent_id,
                    tool,
                    &args.share_id,
                )?))
            })
            .map_err(|_| ToolError::internal())??;
        let Some(entry) = made.filter(|entry| entry.undone_at.is_none()) else {
            return Err(ToolError::not_found());
        };
        self.share_revoke(&entry.item_id)
            .map_err(|_| ToolError::internal())?;
        self.write(|tx, moment, _| Ok(log::set_undone(tx, &entry.id, moment.now_ms)?))
            .map_err(|_| ToolError::internal())?;
        Ok(WriteOutcome {
            result: json!({"share_id": entry.item_id, "status": "removed"}),
            change: Some(AgentChange {
                entity: Entity::Share,
                id: entry.item_id,
                agent_name: scope.name.clone(),
                first_today: false,
                first_reply_today: false,
                asks_to_share: None,
            }),
        })
    }

    /// The requests waiting for the person, oldest first.
    pub fn agent_approvals(&self) -> Vec<Approval> {
        self.approvals().waiting()
    }

    /// The person says no. A request that is no longer waiting keeps its answer.
    pub fn agent_approval_deny(&self, id: &str) -> Result<(), AppError> {
        let now_ms = self.moment().now_ms;
        self.approvals().decide(id, ApprovalState::Denied, now_ms);
        Ok(())
    }

    /// The person says yes: the item is checked again, the link is made, and the change is logged (Undo takes the
    /// link back). A request that timed out, or whose item changed or left the agent's Spaces, is refused.
    pub fn agent_approval_approve(&self, id: &str) -> Result<Approval, AppError> {
        // One approval at a time, so a double click cannot make two links.
        let _one = self
            .approve_lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let stale = || AppError::Conflict {
            entity: Entity::Share,
        };
        let approval = self
            .approvals()
            .get(id)
            .filter(|found| found.waiting())
            .cloned()
            .ok_or_else(stale)?;
        let decide = |state: ApprovalState| {
            let now_ms = self.moment().now_ms;
            self.approvals().decide(id, state, now_ms);
        };
        let still_fine = self
            .agent_scope_of(&approval.agent_id)?
            .zip(
                self.share_item(approval.kind, &approval.item_id, &approval.members)
                    .ok(),
            )
            .is_some_and(|(scope, item)| {
                scope.sees(&item.space_id) && item.stamp == approval.stamp
            });
        if !still_fine {
            decide(ApprovalState::Changed);
            return Err(stale());
        }
        let link = match self.share_create_with(
            approval.kind,
            &approval.item_id,
            approval.days,
            &approval.members,
        ) {
            Ok(link) => link,
            Err(error) => {
                decide(ApprovalState::Failed);
                return Err(error);
            }
        };
        let state = ApprovalState::Approved {
            share_id: link.id.clone(),
            expires_at: link.expires_at,
        };
        let mut decided = approval.clone();
        decided.state = state.clone();
        let logged = self.write(|tx, moment, ids| {
            log::insert(
                tx,
                &ActivityRow {
                    id: ids.new_id(),
                    agent_id: approval.agent_id.clone(),
                    agent_name: String::new(),
                    tool: AgentTool::ShareCreate.as_str().into(),
                    item_kind: "share".into(),
                    item_id: link.id.clone(),
                    summary: approval.title.clone(),
                    result: status_json(&decided).to_string(),
                    idempotency_key: approval.key.clone(),
                    created_at: moment.now_ms,
                    undone_at: None,
                    sent: false,
                },
            )?;
            Ok(())
        });
        if let Err(error) = logged {
            // A link that is not in the log could not be undone from it: take it back.
            let _ = self.share_revoke(&link.id);
            decide(ApprovalState::Failed);
            return Err(error);
        }
        decide(state);
        Ok(decided)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::domain::agent::ErrorCode;
    use crate::domain::civil::minutes;
    use crate::domain::clock::testing::FixedClock;
    use crate::domain::model::{NewDoc, NewSpace};
    use crate::services::share::testing::FakeService;
    use crate::services::testing::docs_fixture;
    use crate::store::docfiles::testing::TempDocs;

    struct Setup {
        services: Services,
        clock: Arc<FixedClock>,
        work: String,
        home: String,
        agent_id: String,
        scope: AgentScope,
        doc: String,
        _docs: TempDocs,
    }

    /// An agent that sees "Work" with every tool on, and a doc "Plan" in Work.
    fn setup() -> Setup {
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
        let work = space("Work");
        let home = space("Home");
        let made = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap();
        services
            .agent_set_tools(&made.agent.id, &AgentTool::ALL)
            .unwrap();
        let scope = services.agent_authenticate(&made.token).unwrap();
        let doc = services
            .docs_create(NewDoc {
                space_id: work.clone(),
                title: "Plan".into(),
                content: Some("# Plan\n\nShip it.\n".into()),
            })
            .unwrap()
            .id;
        Setup {
            services,
            clock,
            work,
            home,
            agent_id: made.agent.id,
            scope,
            doc,
            _docs: docs,
        }
    }

    impl Setup {
        fn run(&self, tool: &str, args: Value) -> Result<WriteOutcome, ToolError> {
            self.services.agent_run(&self.scope, tool, args)
        }

        fn ask(&self, key: &str) -> Value {
            self.run(
                "share_create",
                json!({"kind": "doc", "id": self.doc, "days": 7, "idempotency_key": key}),
            )
            .unwrap()
            .result
        }

        fn status(&self, request: &str) -> Value {
            self.run("share_status", json!({"request_id": request}))
                .unwrap()
                .result
        }
    }

    fn id(value: &Value) -> String {
        value["request_id"].as_str().unwrap().to_string()
    }

    #[test]
    fn nothing_is_shared_until_the_person_approves_and_then_the_agent_gets_the_link() {
        let t = setup();
        let outcome = t
            .run(
                "share_create",
                json!({"kind": "doc", "id": t.doc, "days": 7, "idempotency_key": "k"}),
            )
            .unwrap();
        assert_eq!(outcome.result["status"], "waiting");
        assert_eq!(
            outcome.change.unwrap().asks_to_share.as_deref(),
            Some("Plan")
        );
        assert!(t.services.shares_list().unwrap().is_empty());
        let request = id(&outcome.result);
        assert!(t.status(&request).get("link").is_none());

        let waiting = t.services.agent_approvals();
        assert_eq!(waiting.len(), 1);
        assert_eq!((waiting[0].days, waiting[0].title.as_str()), (7, "Plan"));
        assert!(waiting[0].bytes > 0);

        let approved = t.services.agent_approval_approve(&request).unwrap();
        assert!(matches!(approved.state, ApprovalState::Approved { .. }));
        let status = t.status(&request);
        assert_eq!(status["status"], "approved");
        assert!(status["link"].as_str().unwrap().starts_with("https://"));
        assert_eq!(t.services.shares_list().unwrap().len(), 1);
        assert!(t.services.agent_approvals().is_empty());

        // Logged, and Undo takes the link back.
        let log = t.services.agent_activity_list().unwrap();
        assert_eq!(log[0].tool, AgentTool::ShareCreate);
        assert_eq!(log[0].item_kind, "share");
        t.services.agent_activity_undo(&log[0].id).unwrap();
        assert!(t.services.shares_list().unwrap().is_empty());
        assert_eq!(t.status(&request)["status"], "removed");
    }

    #[test]
    fn deny_and_silence_both_mean_no() {
        let t = setup();
        let first = id(&t.ask("a"));
        t.services.agent_approval_deny(&first).unwrap();
        assert_eq!(t.status(&first)["status"], "denied");

        let second = id(&t.ask("b"));
        t.clock.advance(minutes(2));
        assert_eq!(t.status(&second)["status"], "expired");
        // An answer that comes too late changes nothing.
        assert!(matches!(
            t.services.agent_approval_approve(&second),
            Err(AppError::Conflict { .. })
        ));
        assert!(t.services.shares_list().unwrap().is_empty());
        assert!(t.services.agent_activity_list().unwrap().is_empty());
    }

    #[test]
    fn an_item_that_changed_before_the_answer_is_not_shared() {
        let t = setup();
        let request = id(&t.ask("k"));
        let read = t.services.docs_read(&t.doc).unwrap();
        t.services
            .docs_save(&t.doc, "# Plan\n\nSecret now.\n", &read.doc.content_hash)
            .unwrap();
        assert!(matches!(
            t.services.agent_approval_approve(&request),
            Err(AppError::Conflict { .. })
        ));
        assert_eq!(t.status(&request)["status"], "changed");
        assert!(t.services.shares_list().unwrap().is_empty());
    }

    #[test]
    fn a_space_taken_out_of_scope_before_the_answer_is_not_shared() {
        let t = setup();
        let request = id(&t.ask("k"));
        t.services
            .agent_set_spaces(&t.agent_id, std::slice::from_ref(&t.home))
            .unwrap();
        assert!(t.services.agent_approval_approve(&request).is_err());
        assert!(t.services.shares_list().unwrap().is_empty());
    }

    #[test]
    fn the_agent_cannot_approve_and_cannot_see_other_requests() {
        let t = setup();
        let request = id(&t.ask("k"));
        for tool in ["share_approve", "approve", "agent_approval_approve"] {
            let error = t.run(tool, json!({"request_id": request})).unwrap_err();
            assert_eq!(error.message, "There is no tool with that name.");
        }
        let other = t
            .services
            .agent_create("Other", std::slice::from_ref(&t.work))
            .unwrap();
        let other = t.services.agent_authenticate(&other.token).unwrap();
        let error = t
            .services
            .agent_run(&other, "share_status", json!({"request_id": request}))
            .unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);
        assert_eq!(t.status(&request)["status"], "waiting");
    }

    #[test]
    fn requests_are_checked_before_the_person_is_asked() {
        let t = setup();
        let hidden = t
            .services
            .docs_create(NewDoc {
                space_id: t.home.clone(),
                title: "Private".into(),
                content: None,
            })
            .unwrap()
            .id;
        let cases = [
            (
                json!({"kind": "doc", "id": hidden, "days": 1, "idempotency_key": "a"}),
                ErrorCode::NotFound,
            ),
            (
                json!({"kind": "doc", "id": t.doc, "days": 30, "idempotency_key": "b"}),
                ErrorCode::Invalid,
            ),
            (
                json!({"kind": "todos", "id": t.work, "days": 1, "idempotency_key": "c"}),
                ErrorCode::Invalid,
            ),
            (
                json!({"kind": "doc", "id": t.doc, "days": 1}),
                ErrorCode::Invalid,
            ),
        ];
        for (args, code) in cases {
            assert_eq!(
                t.run("share_create", args.clone()).unwrap_err().code,
                code,
                "{args}"
            );
        }
        t.services.shares_set_enabled(false).unwrap();
        let off = t
            .run(
                "share_create",
                json!({"kind": "doc", "id": t.doc, "days": 1, "idempotency_key": "d"}),
            )
            .unwrap_err();
        assert!(off.message.contains("turned off"));
        assert!(t.services.agent_approvals().is_empty());
    }

    #[test]
    fn the_switch_the_key_and_the_cap_on_waiting_requests_hold() {
        let t = setup();
        assert_eq!(id(&t.ask("same")), id(&t.ask("same")));
        assert_eq!(t.services.agent_approvals().len(), 1);
        t.ask("two");
        t.ask("three");
        let fourth = t
            .run(
                "share_create",
                json!({"kind": "doc", "id": t.doc, "days": 1, "idempotency_key": "four"}),
            )
            .unwrap_err();
        assert!(fourth.message.contains("wait"));

        t.services.agent_set_tools(&t.agent_id, &[]).unwrap();
        let off = t
            .run(
                "share_create",
                json!({"kind": "doc", "id": t.doc, "days": 1, "idempotency_key": "five"}),
            )
            .unwrap_err();
        assert_eq!(off.code, ErrorCode::Forbidden);
        // Revoking the agent says no to what it left waiting.
        t.services.agent_revoke(&t.agent_id).unwrap();
        assert!(t.services.agent_approvals().is_empty());
    }

    #[test]
    fn an_agent_takes_back_only_the_links_it_made() {
        let t = setup();
        let request = id(&t.ask("k"));
        t.services.agent_approval_approve(&request).unwrap();
        let share_id = t.status(&request)["share_id"].as_str().unwrap().to_string();

        // A link the person made is not the agent's to take back.
        let note = t
            .services
            .notes_create(crate::domain::model::NewNote {
                space_id: t.work.clone(),
                title: Some("Mine".into()),
                body: Some("text".into()),
            })
            .unwrap();
        let theirs = t
            .services
            .share_create(ShareKind::Note, &note.id, 1)
            .unwrap();
        let refused = t
            .run("share_revoke", json!({"share_id": theirs.id}))
            .unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound);

        let removed = t
            .run("share_revoke", json!({"share_id": share_id}))
            .unwrap();
        assert_eq!(removed.result["status"], "removed");
        assert_eq!(t.services.shares_list().unwrap().len(), 1);
        assert!(
            t.services.agent_activity_list().unwrap()[0]
                .undone_at
                .is_some()
        );
        // Twice is not found: it is already back.
        assert!(
            t.run("share_revoke", json!({"share_id": share_id}))
                .is_err()
        );
    }
}
