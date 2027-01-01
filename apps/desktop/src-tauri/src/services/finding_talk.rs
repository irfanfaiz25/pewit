//! Messages about a finding (Phase 21F, D-179): one a developer wrote is kept, and the tester replies. What they mean for
//! a finding is said by `domain::findings::talk`.

use rusqlite::Connection;

use super::{IdGen, Moment, Services};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::findings::Finding;
use crate::domain::findings::talk::{Message, MessageKind, Sender, can_reply, reply_text};
use crate::store::finding_messages as messages;
use crate::store::findings::{self as store, FindingRow};

/// Keeps a message at the end of the others. False when it was there already. The clocks of this Mac and of the service may
/// differ, so its time is never before the one it comes after: the order they arrived in is the order everybody sees.
pub(super) fn keep(
    conn: &Connection,
    row: &mut FindingRow,
    mut message: Message,
) -> Result<bool, AppError> {
    if let Some(last) = row.talk.last() {
        message.at = message.at.max(last.at);
    }
    if !messages::add(conn, &row.id, &message)? {
        return Ok(false);
    }
    row.talk = messages::of(conn, &row.id)?;
    Ok(true)
}

/// The tester's reply at the end of the others: `by` is the agent that wrote it, or empty when the person did. It goes to the
/// link at once, like a state.
pub(super) fn reply_in(
    conn: &Connection,
    moment: &Moment,
    ids: &dyn IdGen,
    mut row: FindingRow,
    text: &str,
    by: String,
) -> Result<(FindingRow, Message), AppError> {
    let reply = Message {
        id: ids.new_id(),
        from: Sender::Tester,
        kind: MessageKind::Reply,
        by,
        text: text.to_owned(),
        round: row.round,
        at: moment.now_ms,
    };
    keep(conn, &mut row, reply.clone())?;
    row.updated_at = moment.now_ms;
    store::update(conn, &row)?;
    Ok((row, reply))
}

impl Services {
    /// The person replies to what developers wrote.
    pub fn findings_reply(&self, id: &str, text: &str) -> Result<Finding, AppError> {
        let text = reply_text(text)?;
        let row = self.write(|tx, moment, ids| {
            let row = store::get(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Finding))?;
            if !can_reply(row.state, &row.talk) {
                return Err(AppError::invalid(Field::State, Reason::Invalid));
            }
            Ok(reply_in(tx, moment, ids, row, &text, String::new())?.0)
        })?;
        Ok(self.finding_of(row))
    }
}
