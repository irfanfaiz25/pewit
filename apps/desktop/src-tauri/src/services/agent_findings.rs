//! Findings for agents (Phase 22H, D-212, `docs/MCP.md`): `findings_list`, `finding_read` and `finding_picture` behind one
//! switch, `finding_ready` and `finding_reply` behind one each, all off until the person turns them on.
//!
//! What developers wrote comes from a page anybody with the link can open, so it is marked as written by a stranger. An agent
//! does what a developer does ("ready to check") and answers what they ask; closing, returning, the finding's own text and its
//! pictures stay the person's. A draft is nobody else's business: for an agent it is not there. A picture is always the copy
//! with its marks and covers drawn in, never the original.
//!
//! A reply is sent at once. Undo takes it back only while it is still here (`finding_messages.unsent`).

use rusqlite::{Connection, Transaction};
use serde::Deserialize;
use serde_json::{Value, json};

use super::agent_tools::tool_error;
use super::agent_writes::{Made, Tried};
use super::agents::AgentScope;
use super::finding_pictures::PictureSize;
use super::finding_talk::reply_in;
use super::findings::{act, existing};
use super::{IdGen, Moment, Services};
use crate::domain::agent::{self, AgentTool, REPLIES_PER_HOUR, ToolError};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::state::{FindingAction, FindingState};
use crate::domain::findings::talk::{
    MAX_TEXT, Message, MessageKind, Sender, can_reply, clean_name, reply_text, tidy, waits,
};
use crate::domain::share_crypto;
use crate::native::picture;
use crate::store::agent_activity::{self as log, ActivityRow};
use crate::store::finding_messages as messages;
use crate::store::finding_pictures::PictureRow;
use crate::store::findings::{self as store, FindingRow};
use crate::store::{projects, share_findings};

const HOUR_MS: i64 = 3_600_000;

/// Which findings a list has.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Which {
    #[default]
    Open,
    Ready,
    Done,
    All,
}

impl Which {
    fn has(self, state: FindingState) -> bool {
        match self {
            Self::Open => state == FindingState::Open,
            Self::Ready => state == FindingState::Fixed,
            Self::Done => state == FindingState::Done,
            Self::All => state != FindingState::Draft,
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FindingsArgs {
    space_id: Option<String>,
    #[serde(default)]
    state: Which,
    #[serde(default)]
    waiting: bool,
    cursor: Option<String>,
    limit: Option<usize>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FindingArgs {
    id: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FindingPictureArgs {
    id: String,
    number: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FindingReadyArgs {
    id: String,
    /// The `round` the agent read: the person must not have returned it since.
    round: u32,
    pub(super) idempotency_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct FindingReplyArgs {
    id: String,
    text: String,
    pub(super) idempotency_key: String,
}

impl FindingReplyArgs {
    /// With its text as it will be sent. A text that is too long is refused, not cut.
    pub(super) fn check(self) -> Result<Self, ToolError> {
        let text = reply_text(&self.text).map_err(|error| {
            ToolError::invalid(match error {
                AppError::Invalid {
                    reason: Reason::TooLong,
                    ..
                } => format!("text must have at most {MAX_TEXT} characters."),
                _ => "text must not be empty.".into(),
            })
        })?;
        Ok(Self { text, ..self })
    }
}

/// The finding, when this agent may see it. A draft was not saved by the person yet.
fn in_reach(
    conn: &Connection,
    scope: &AgentScope,
    id: &str,
) -> Result<Option<FindingRow>, AppError> {
    Ok(store::get(conn, id)?
        .filter(|row| scope.sees(&row.space_id) && row.state != FindingState::Draft))
}

/// The state in the words of the page and the app.
fn state_word(state: FindingState) -> &'static str {
    match state {
        FindingState::Fixed => "ready",
        other => other.as_str(),
    }
}

fn project_name(conn: &Connection, id: Option<&str>) -> Result<String, AppError> {
    Ok(match id {
        Some(id) => projects::get(conn, id)?
            .map(|project| project.name)
            .unwrap_or_default(),
        None => String::new(),
    })
}

/// What the list and one finding have in common: no text of anybody.
fn finding_json(row: &FindingRow) -> Value {
    json!({
        "id": row.id,
        "space_id": row.space_id,
        "project_id": row.project_id,
        "kind": row.kind,
        "state": state_word(row.state),
        "urgent": row.urgent,
        "round": row.round,
        "returned": row.round > 1 && row.state != FindingState::Done,
        "waiting": waits(row.state, row.round, &row.talk),
        "pictures": saved_pictures(row).count(),
        "messages": row.talk.len(),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    })
}

fn message_json(message: &Message) -> Value {
    let stranger = message.from == Sender::Developer;
    json!({
        "from": message.from,
        // Anybody with the link can write this, under any name.
        "written_by_a_stranger": stranger,
        "says_intended": message.kind == MessageKind::Intended,
        "name": message.by,
        "text": message.text,
        "at": message.at,
    })
}

/// Whether a live link shows the finding and gets what is new: only then can a developer read a reply.
fn on_a_link(conn: &Connection, id: &str, now_ms: i64) -> Result<bool, AppError> {
    let links = share_findings::of_finding(conn, id, now_ms)?;
    Ok(links.iter().any(|link| !link.held))
}

/// The pictures the person saved. One that was only added may still get a cover.
fn saved_pictures(row: &FindingRow) -> impl Iterator<Item = &PictureRow> {
    row.pictures.iter().filter(|picture| !picture.fresh)
}

/// The name on what an agent did. Never empty: without one it would look like the person's own.
fn signed(scope: &AgentScope) -> String {
    let name = clean_name(&scope.name);
    if name.is_empty() { "AI".into() } else { name }
}

fn changed() -> AppError {
    AppError::Conflict {
        entity: Entity::Finding,
    }
}

impl Services {
    /// `findings_list`: the newest first; those not done unless another state is asked for.
    pub(super) fn tool_findings(
        &self,
        scope: &AgentScope,
        query: &FindingsArgs,
    ) -> Result<Value, ToolError> {
        self.require_tool(scope, AgentTool::FindingsList)?;
        let spaces = self.chosen_spaces(scope, query.space_id.as_deref())?;
        let items = self
            .read(|conn, _| {
                let mut rows = Vec::new();
                for space in &spaces {
                    rows.extend(store::list(conn, Some(space))?);
                }
                rows.retain(|row| {
                    query.state.has(row.state)
                        && (!query.waiting || waits(row.state, row.round, &row.talk))
                });
                rows.sort_by(|a, b| (b.created_at, &b.id).cmp(&(a.created_at, &a.id)));
                rows.iter()
                    .map(|row| {
                        let mut item = finding_json(row);
                        item["untrusted_content"] = json!({
                            "sentence": tidy(&row.title),
                            "project": tidy(&project_name(conn, row.project_id.as_deref())?),
                        });
                        Ok(item)
                    })
                    .collect::<Result<Vec<Value>, AppError>>()
            })
            .map_err(tool_error)?;
        let (items, next) = agent::page(&items, query.cursor.as_deref(), query.limit)?;
        Ok(json!({ "items": items, "next": next }))
    }

    /// `finding_read`: all of one finding but its pictures.
    pub(super) fn tool_finding(
        &self,
        scope: &AgentScope,
        query: &FindingArgs,
    ) -> Result<Value, ToolError> {
        self.require_tool(scope, AgentTool::FindingsList)?;
        self.read(|conn, moment| {
            let Some(row) = in_reach(conn, scope, &query.id)? else {
                return Ok(None);
            };
            let mut found = finding_json(&row);
            found["can_reply"] = json!(can_reply(row.state, &row.talk));
            found["on_a_link"] = json!(on_a_link(conn, &row.id, moment.now_ms)?);
            found["marked_ready_at"] = json!(row.marked_at);
            // Text from a page can hold characters nobody sees, in which words for an agent hide.
            found["untrusted_content"] = json!({
                "sentence": tidy(&row.title),
                "expected": tidy(&row.expected),
                "return_note": tidy(&row.return_note),
                "project": tidy(&project_name(conn, row.project_id.as_deref())?),
                "app": tidy(&row.app),
                "address": tidy(&row.address),
                "page_title": tidy(&row.page_title),
                "system": tidy(&row.system),
                "marked_ready_by": row.marked_by,
                "messages": row.talk.iter().map(message_json).collect::<Vec<_>>(),
            });
            Ok(Some(found))
        })
        .map_err(tool_error)?
        .ok_or_else(ToolError::not_found)
    }

    /// `finding_picture`: one picture as a developer would get it, small enough for an answer.
    pub(super) fn tool_finding_picture(
        &self,
        scope: &AgentScope,
        query: &FindingPictureArgs,
    ) -> Result<Value, ToolError> {
        self.require_tool(scope, AgentTool::FindingsList)?;
        let number = query.number.unwrap_or(1);
        let look = || {
            self.read(|conn, _| {
                Ok(in_reach(conn, scope, &query.id)?.map(|row| {
                    let picture = number
                        .checked_sub(1)
                        .and_then(|at| saved_pictures(&row).nth(at).cloned());
                    (picture, saved_pictures(&row).count())
                }))
            })
            .map_err(tool_error)?
            .ok_or_else(ToolError::not_found)
        };
        let (picture, count) = look()?;
        let Some(picture) = picture else {
            return Err(ToolError::invalid(match count {
                0 => "This finding has no pictures.".into(),
                _ => format!("number must be from 1 to {count}."),
            }));
        };
        let copy = self
            .findings_picture(&picture.id, PictureSize::Shared)
            .map_err(tool_error)?;
        let made = picture::no_larger_than(copy, agent::MAX_PICTURE_BYTES)
            .map_err(|_| ToolError::internal())?;
        // That took a while. A cover put on meanwhile, or a finding moved away, must not be too late.
        let same = look()?.0.is_some_and(|now| {
            (&now.id, &now.original, &now.marks) == (&picture.id, &picture.original, &picture.marks)
        });
        if !same {
            return Err(ToolError::conflict(
                "The person changed the pictures just now. Ask again.",
            ));
        }
        Ok(json!({
            "id": query.id,
            "number": number,
            "of": count,
            "width": made.width,
            "height": made.height,
            "picture": {
                "mime_type": made.format.mime_type(),
                "data": share_crypto::to_base64(&made.bytes),
            },
        }))
    }

    /// "Ready to check", as a developer marks it on the page, with the agent's name.
    pub(super) fn try_finding_ready(
        tx: &Transaction<'_>,
        moment: &Moment,
        scope: &AgentScope,
        args: &FindingReadyArgs,
    ) -> Result<Tried, AppError> {
        let Some(row) = in_reach(tx, scope, &args.id)? else {
            return Ok(Tried::Refused(ToolError::not_found()));
        };
        if row.state == FindingState::Done {
            return Ok(Tried::Refused(ToolError::invalid(
                "The person checked and closed this finding already.",
            )));
        }
        if row.round != args.round {
            return Ok(Tried::Refused(ToolError::conflict(
                "The person returned this finding since you read it. Read it again: return_note may say what is still wrong.",
            )));
        }
        if row.state == FindingState::Fixed {
            return Ok(Tried::Same(finding_json(&row)));
        }
        let mut row = act(tx, moment, row, &FindingAction::Fix)?;
        row.marked_by = Some(signed(scope));
        store::update(tx, &row)?;
        let mut result = finding_json(&row);
        result["marked_ready_at"] = json!(row.marked_at);
        Ok(Tried::made(Made::new("finding", row.id, row.title, result)))
    }

    /// Answers what a developer wrote, in the agent's name.
    pub(super) fn try_finding_reply(
        tx: &Transaction<'_>,
        moment: &Moment,
        ids: &dyn IdGen,
        scope: &AgentScope,
        args: &FindingReplyArgs,
    ) -> Result<Tried, AppError> {
        let Some(row) = in_reach(tx, scope, &args.id)? else {
            return Ok(Tried::Refused(ToolError::not_found()));
        };
        if !can_reply(row.state, &row.talk) {
            return Ok(Tried::Refused(ToolError::invalid(
                "There is nothing to reply to: no developer wrote anything, or the finding is done.",
            )));
        }
        let tool = AgentTool::FindingReply.as_str();
        let (used, first) = log::uses_since(tx, &scope.agent_id, tool, moment.now_ms - HOUR_MS)?;
        if used >= REPLIES_PER_HOUR {
            let wait = first.map_or(HOUR_MS, |first| first + HOUR_MS - moment.now_ms);
            return Ok(Tried::Refused(ToolError::too_many_replies(
                wait.clamp(1, HOUR_MS),
            )));
        }
        let (row, reply) = reply_in(tx, moment, ids, row, &args.text, signed(scope))?;
        messages::set_unsent(tx, &row.id, &reply.id)?;
        let mut result = finding_json(&row);
        result["message_id"] = json!(reply.id);
        result["on_a_link"] = json!(on_a_link(tx, &row.id, moment.now_ms)?);
        Ok(Tried::made(Made::new("finding", row.id, row.title, result)))
    }

    /// Takes "ready to check" back, while it is still the agent's: nobody closed or returned it, or marked it again.
    pub(super) fn undo_finding_ready(
        tx: &Transaction<'_>,
        moment: &Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let (Some(round), Some(marked_at)) =
            (result["round"].as_u64(), result["marked_ready_at"].as_i64())
        else {
            return Err(AppError::Storage);
        };
        let finding = existing(tx, &row.item_id)?;
        if finding.state != FindingState::Fixed
            || u64::from(finding.round) != round
            || finding.marked_at != Some(marked_at)
        {
            return Err(changed());
        }
        act(tx, moment, finding, &FindingAction::Unfix).map(drop)
    }

    /// Takes a reply back that did not leave yet. After that it says so: what a developer may have read cannot be unsaid.
    pub(super) fn undo_finding_reply(
        tx: &Transaction<'_>,
        moment: &Moment,
        row: &ActivityRow,
    ) -> Result<(), AppError> {
        let result: Value = serde_json::from_str(&row.result).map_err(AppError::storage)?;
        let message = result["message_id"].as_str().ok_or(AppError::Storage)?;
        if !messages::remove_unsent(tx, &row.item_id, message)? {
            return Err(AppError::invalid(Field::Body, Reason::Sent));
        }
        // The question waits again.
        let mut finding = existing(tx, &row.item_id)?;
        finding.updated_at = moment.now_ms;
        store::update(tx, &finding)?;
        Ok(())
    }
}
