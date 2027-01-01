//! What developers answered on the page of a link (Phase 19H, D-159, D-164): read, taken over into the findings, and tidied.
//!
//! An answer is taken over once: `share_answers` remembers its version, in the same transaction as the state it made. The
//! list says which version that was (`SharedFinding::seen`), so from then on the state in the list is what counts, on both
//! sides, until somebody answers again. The new state goes out like any other (`share_findings_pass`).
//!
//! Nothing is asked without a link that needs it (`store::asking`), and how often is said by `wait_to_ask`.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::time::Duration;

use rusqlite::Connection;

use super::Services;
use super::finding_talk::keep;
use super::share::{Failure, Mark, Marks, UpdateFailed, existing};
use super::share_findings::key_of;
use crate::domain::error::AppError;
use crate::domain::findings::news::{Ready, Wrote};
use crate::domain::findings::state::{Answer, FindingState, Say, answered};
use crate::domain::findings::talk::{Message, Sender};
use crate::domain::share::Stored;
use crate::domain::share_crypto;
use crate::domain::share_findings::{Readers, answer_aad, read_answer, wait_to_ask};
use crate::store::findings::{self as findings_store, FindingRow};
use crate::store::projects;
use crate::store::share_findings as store;

/// What a check did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct AnswersReport {
    /// The findings that changed.
    pub findings: Vec<String>,
    /// A list has to be sent, because it takes in an answer now.
    pub owed: bool,
    /// The links that turned out to be gone.
    pub gone: Vec<String>,
    /// Those to announce, each once per round.
    pub ready: Vec<Ready>,
    /// What was written, each text once.
    pub wrote: Vec<Wrote>,
    /// When to come back; `None` while no link needs it.
    pub next: Option<Duration>,
}

fn millis(time: i64) -> Duration {
    Duration::from_millis(u64::try_from(time).unwrap_or(0))
}

impl Services {
    /// Asks for the answers of every link that needs it and whose time has come. `asked` when the person looks at the
    /// findings now; `quiet` (Low Power Mode) asks only then.
    pub fn share_answers_check(&self, asked: bool, quiet: bool) -> Result<AnswersReport, AppError> {
        let mut report = AnswersReport::default();
        if !self.shares_enabled()? {
            return Ok(report);
        }
        let (links, now_ms) =
            self.read(|conn, moment| Ok((store::asking(conn, moment.now_ms)?, moment.now_ms)))?;
        if links.is_empty() {
            return Ok(report);
        }
        let mut failed = false;
        let mut offline = false;
        let mut tried = false;
        let failures = self.answers_failed.load(Ordering::SeqCst);
        for link in &links {
            let due = wait_to_ask(link.last_checked_at, now_ms, failures, asked) == 0;
            if !due || (quiet && !asked) {
                continue;
            }
            tried = true;
            match self.check_link(&link.share_id, &mut report) {
                Ok(()) => {}
                Err(error) => {
                    failed = true;
                    if self.link_is_gone(&link.share_id)? {
                        report.gone.push(link.share_id.clone());
                    }
                    if error.why == Failure::Unreachable {
                        // The others would only wait for the same thing.
                        offline = true;
                        break;
                    }
                }
            }
        }
        if failed {
            self.answers_failed.fetch_add(1, Ordering::SeqCst);
        } else if tried {
            self.answers_failed.store(0, Ordering::SeqCst);
        }
        let failures = self.answers_failed.load(Ordering::SeqCst);
        report.next = self.read(|conn, moment| {
            let now_ms = moment.now_ms;
            let from_now = |failures| wait_to_ask(Some(now_ms), now_ms, failures, false);
            Ok(store::asking(conn, now_ms)?
                .iter()
                .map(|link| {
                    // A link that was not asked may be long past its time, and is not asked again at once.
                    if quiet {
                        from_now(0)
                    } else if offline {
                        from_now(failures)
                    } else {
                        wait_to_ask(link.last_checked_at, now_ms, failures, false)
                    }
                })
                .min()
                .map(millis))
        })?;
        Ok(report)
    }

    /// The Mac woke: what could not be reached before it slept says nothing about now.
    pub fn share_answers_afresh(&self) {
        self.answers_failed.store(0, Ordering::SeqCst);
    }

    fn link_is_gone(&self, id: &str) -> Result<bool, AppError> {
        self.read(|conn, _| Ok(crate::store::shares::get(conn, id)?.is_none()))
    }

    fn check_link(&self, id: &str, report: &mut AnswersReport) -> Result<(), UpdateFailed> {
        let _one_at_a_time = self.share_lock();
        let (row, tag) = self.write(|tx, moment, _| {
            let row = existing(tx, id)?;
            store::set_checked(tx, id, moment.now_ms)?;
            Ok((row, store::answers_tag(tx, id)?))
        })?;
        let (tag, marks) = match self
            .share
            .read_marks(id, tag.as_deref())
            .map_err(|error| self.failed(&row, error))?
        {
            Marks::Same => return Ok(()),
            Marks::Now { tag, list } => (tag, list),
        };
        let key = key_of(&row)?;
        let read: Vec<(Mark, Option<Answer>)> = marks
            .into_iter()
            .map(|mark| {
                // One that cannot be read is no reason to stop: somebody with the link may have sent anything.
                let answer = share_crypto::open_as(&key, &mark.blob, &answer_aad(id, &mark.key))
                    .ok()
                    .and_then(|plain| read_answer(&plain));
                (mark, answer)
            })
            .collect();

        let leftover = self.take_over(id, &read, report)?;
        for key in leftover.iter().flatten() {
            self.share
                .delete_mark(id, &row.delete_token, key)
                .map_err(|error| self.failed(&row, error))?;
        }
        // Kept only when nothing is left to do for these answers. A list that changes forgets it (`set_published`).
        if leftover.is_some() {
            self.write(|tx, _, _| Ok(store::set_answers_tag(tx, id, tag.as_deref())?))?;
        }
        Ok(())
    }

    /// Takes answers over into the findings. Returns the keys of answers to findings that left the list, or `None` when
    /// that cannot be told now, because the service may still have an older list.
    fn take_over(
        &self,
        id: &str,
        read: &[(Mark, Option<Answer>)],
        report: &mut AnswersReport,
    ) -> Result<Option<Vec<String>>, AppError> {
        let (leftover, taken) = self.write(|tx, moment, _| {
            let row = existing(tx, id)?;
            let mut taken = AnswersReport::default();
            if row.stored != Stored::Active {
                return Ok((None, taken));
            }
            let listed: HashMap<String, String> = store::published(tx, id)?
                .into_iter()
                .map(|one| (one.item.key, one.finding_id))
                .collect();
            let seen = store::seen_answers(tx, id)?;
            let mut leftover = Vec::new();
            for (mark, answer) in read {
                let Some(finding_id) = listed.get(&mark.key) else {
                    leftover.push(mark.key.clone());
                    continue;
                };
                let Some(answer) = answer else { continue };
                if seen.get(finding_id) == Some(&mark.rev) {
                    continue;
                }
                let Some(mut finding) = findings_store::get(tx, finding_id)? else {
                    continue;
                };
                let say = answer
                    .say
                    .as_ref()
                    .filter(|_| row.readers() == Readers::Write);
                // A text to a finding that was closed meanwhile waits at the service: it is read when the finding is opened again.
                if say.is_some() && finding.state == FindingState::Done {
                    continue;
                }
                // A text counts in a later round too, since nobody has read it. A state does not.
                if answer.round == finding.round || (say.is_some() && answer.round < finding.round)
                {
                    store::set_answer_seen(tx, id, finding_id, &mark.rev)?;
                    taken.owed = true;
                } else {
                    continue;
                }
                let fixed = take_state(tx, &mut finding, answer, mark.at, &mut taken)?;
                let said = match say {
                    Some(say) => take_text(tx, &mut finding, say, mark.at, &mut taken)?,
                    None => false,
                };
                if fixed || said {
                    finding.updated_at = moment.now_ms;
                    findings_store::update(tx, &finding)?;
                    taken.findings.push(finding.id);
                }
            }
            Ok(((!row.pending).then_some(leftover), taken))
        })?;
        report.findings.extend(taken.findings);
        report.ready.extend(taken.ready);
        report.wrote.extend(taken.wrote);
        report.owed |= taken.owed;
        Ok(leftover)
    }
}

/// The name of a finding's project, empty without one.
fn project_of(conn: &Connection, finding: &FindingRow) -> Result<String, AppError> {
    let Some(id) = &finding.project_id else {
        return Ok(String::new());
    };
    Ok(projects::get(conn, id)?.map_or_else(String::new, |project| project.name))
}

/// Puts the state of an answer into the finding. False when it changes nothing.
fn take_state(
    tx: &Connection,
    finding: &mut FindingRow,
    answer: &Answer,
    at: i64,
    taken: &mut AnswersReport,
) -> Result<bool, AppError> {
    let Some(state) = answered(finding.state, finding.round, answer) else {
        return Ok(false);
    };
    let fixed = state == FindingState::Fixed;
    let by = (fixed && !answer.by.is_empty()).then(|| answer.by.clone());
    if (state, &by) == (finding.state, &finding.marked_by) {
        return Ok(false);
    }
    if fixed && finding.state == FindingState::Open && findings_store::announce(tx, &finding.id)? {
        taken.ready.push(Ready {
            id: finding.id.clone(),
            title: finding.title.clone(),
            by: answer.by.clone(),
            project: project_of(tx, finding)?,
        });
    }
    finding.state = state;
    finding.marked_by = by;
    finding.marked_at = fixed.then_some(at);
    Ok(true)
}

/// Keeps the text of an answer with the finding. False when it is there already: the page sends one that Pewit has not
/// read again with the next answer.
fn take_text(
    tx: &Connection,
    finding: &mut FindingRow,
    say: &Say,
    at: i64,
    taken: &mut AnswersReport,
) -> Result<bool, AppError> {
    let message = Message {
        id: say.id.clone(),
        from: Sender::Developer,
        kind: say.kind.into(),
        by: say.by.clone(),
        text: say.text.clone(),
        round: finding.round,
        at,
    };
    if !keep(tx, finding, message)? {
        return Ok(false);
    }
    taken.wrote.push(Wrote {
        id: finding.id.clone(),
        title: finding.title.clone(),
        by: say.by.clone(),
        kind: say.kind,
        project: project_of(tx, finding)?,
    });
    Ok(true)
}

#[cfg(test)]
pub(super) mod tests;
