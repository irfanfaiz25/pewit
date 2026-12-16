//! Check-ins: templates, the drafts made from the user's todos on schedule, saving them, and
//! what the scheduler needs (when the next one is due, and which ones just became due).

use super::Services;
use crate::domain::checkin::{
    Checkin, CheckinOverview, Draft, Format, NewTemplate, Section, Template, TemplatePatch,
    clamp_start, first_period_start, latest_occurrence, line, next_occurrence, render,
};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::reminders::{LATE_AFTER_MS, parse_when};
use crate::domain::validation;
use crate::store::checkins::{self as store, CheckinRow, TemplateRow};
use crate::store::spaces;

/// A check-in never looks back further than this, even if none was saved for months.
const MAX_PERIOD_DAYS: i64 = 14;
/// How many saved check-ins the history returns.
const HISTORY: i64 = 60;

fn template_view(row: &TemplateRow) -> Template {
    Template {
        id: row.id.clone(),
        name: row.name.clone(),
        days: row.days,
        time: row.time.clone(),
        space_ids: row.space_ids.clone(),
        sections: row.sections.clone(),
        format: row.format,
        enabled: row.enabled,
    }
}

fn checkin_view(row: CheckinRow, template: &TemplateRow) -> Checkin {
    Checkin {
        id: row.id,
        template_id: row.template_id,
        template_name: template.name.clone(),
        format: template.format,
        sections: template.sections.clone(),
        saved: row.saved,
        period_start: row.period_start,
        period_end: row.period_end,
        late: row.late,
        draft: row.draft,
        body: row.body,
        created_at: row.created_at,
        saved_at: row.saved_at,
    }
}

fn existing_template(conn: &rusqlite::Connection, id: &str) -> Result<TemplateRow, AppError> {
    store::get_template(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Checkin))
}

fn existing_checkin(conn: &rusqlite::Connection, id: &str) -> Result<CheckinRow, AppError> {
    store::get_checkin(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Checkin))
}

/// The template of a check-in, even if it was deleted since (the history keeps its name).
fn template_of(conn: &rusqlite::Connection, row: &CheckinRow) -> TemplateRow {
    store::get_template(conn, &row.template_id)
        .ok()
        .flatten()
        .unwrap_or_else(|| TemplateRow {
            id: row.template_id.clone(),
            name: String::new(),
            days: 127,
            time: "09:00".into(),
            space_ids: Vec::new(),
            sections: vec![Section::Done, Section::Plan, Section::Blockers],
            format: Format::Markdown,
            enabled: false,
            last_fired_for: 0,
            created_at: 0,
            updated_at: 0,
        })
}

fn checked_time(time: &str) -> Result<String, AppError> {
    let (_, time) = validation::reminder_when("2026-01-01", time)?;
    Ok(time)
}

fn checked_days(days: u8) -> Result<u8, AppError> {
    if (1..=127).contains(&days) {
        Ok(days)
    } else {
        Err(AppError::invalid(Field::Repeat, Reason::Invalid))
    }
}

fn checked_sections(sections: &[Section]) -> Result<Vec<Section>, AppError> {
    let mut seen = Vec::new();
    for section in sections {
        if !seen.contains(section) {
            seen.push(*section);
        }
    }
    if seen.is_empty() {
        Err(AppError::invalid(Field::Body, Reason::Empty))
    } else {
        Ok(seen)
    }
}

fn checked_spaces(
    conn: &rusqlite::Connection,
    space_ids: &[String],
) -> Result<Vec<String>, AppError> {
    for id in space_ids {
        spaces::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Space))?;
    }
    Ok(space_ids.to_vec())
}

/// Builds the draft of a template for a period: what was done, what is planned, what is blocked.
fn build_draft(
    conn: &rusqlite::Connection,
    template: &TemplateRow,
    start: i64,
    end: i64,
    today: &str,
) -> Result<Draft, AppError> {
    let done = store::done_between(conn, &template.space_ids, start, end)?;
    let plan = store::plan_for(conn, &template.space_ids, today)?;
    let blocked = store::blocked_for(conn, &template.space_ids)?;
    // The Space is named only when the lines come from more than one.
    let mut names: Vec<&String> = done
        .iter()
        .chain(&plan)
        .chain(&blocked)
        .map(|(_, space)| space)
        .collect();
    names.sort();
    names.dedup();
    let show_space = names.len() > 1;
    let lines = |items: Vec<(String, String)>| -> Vec<String> {
        items
            .iter()
            .map(|(title, space)| line(title, space, show_space))
            .collect()
    };
    Ok(Draft {
        done: lines(done),
        plan: lines(plan),
        blockers: lines(blocked),
        notes: String::new(),
    })
}

impl Services {
    pub fn checkin_templates_list(&self) -> Result<Vec<Template>, AppError> {
        self.read(|conn, _| {
            Ok(store::list_templates(conn)?
                .iter()
                .map(template_view)
                .collect())
        })
    }

    pub fn checkin_templates_create(&self, new: NewTemplate) -> Result<Template, AppError> {
        let name = validation::space_name(&new.name)?;
        let days = checked_days(new.days)?;
        let time = checked_time(&new.time)?;
        let sections = checked_sections(&new.sections)?;
        self.write(|tx, moment, ids| {
            let space_ids = checked_spaces(tx, &new.space_ids)?;
            let row = TemplateRow {
                id: ids.new_id(),
                name,
                days,
                time,
                space_ids,
                sections,
                format: new.format,
                enabled: true,
                // Occurrences before now do not count: a new template does not fire for the past.
                last_fired_for: moment.now_ms,
                created_at: moment.now_ms,
                updated_at: moment.now_ms,
            };
            store::insert_template(tx, &row)?;
            Ok(template_view(&row))
        })
    }

    pub fn checkin_templates_update(
        &self,
        id: &str,
        patch: TemplatePatch,
    ) -> Result<Template, AppError> {
        let name = patch
            .name
            .as_deref()
            .map(validation::space_name)
            .transpose()?;
        let days = patch.days.map(checked_days).transpose()?;
        let time = patch.time.as_deref().map(checked_time).transpose()?;
        let sections = patch
            .sections
            .as_deref()
            .map(checked_sections)
            .transpose()?;
        self.write(|tx, moment, _| {
            let mut row = existing_template(tx, id)?;
            if let Some(ids) = &patch.space_ids {
                row.space_ids = checked_spaces(tx, ids)?;
            }
            row.name = name.unwrap_or(row.name);
            row.days = days.unwrap_or(row.days);
            row.time = time.unwrap_or(row.time);
            row.sections = sections.unwrap_or(row.sections);
            row.format = patch.format.unwrap_or(row.format);
            row.enabled = patch.enabled.unwrap_or(row.enabled);
            // A new schedule does not fire for an occurrence that has already passed.
            if patch.days.is_some() || patch.time.is_some() || patch.enabled == Some(true) {
                row.last_fired_for = moment.now_ms;
            }
            row.updated_at = moment.now_ms;
            store::update_template(tx, &row)?;
            Ok(template_view(&row))
        })
    }

    pub fn checkin_templates_delete(&self, id: &str) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            existing_template(tx, id)?;
            Ok(store::delete_template(tx, id, moment.now_ms)?)
        })
    }

    /// Makes the draft of a template now: used when it is due, and for "Check in now".
    fn make_draft(
        &self,
        tx: &rusqlite::Transaction<'_>,
        moment: &super::Moment,
        ids: &dyn super::IdGen,
        template: &TemplateRow,
        late: bool,
    ) -> Result<Checkin, AppError> {
        let zone = self.clock.zone();
        let start = store::last_saved_end(tx, &template.id)?
            .unwrap_or_else(|| first_period_start(template.days, moment.now_ms, zone));
        let start = clamp_start(start, moment.now_ms, MAX_PERIOD_DAYS).min(moment.now_ms);
        // One draft per template: a newer one replaces one nobody dealt with.
        store::drop_pending(tx, &template.id, moment.now_ms)?;
        let row = CheckinRow {
            id: ids.new_id(),
            template_id: template.id.clone(),
            saved: false,
            period_start: start,
            period_end: moment.now_ms,
            late,
            draft: build_draft(tx, template, start, moment.now_ms, &moment.today())?,
            body: String::new(),
            created_at: moment.now_ms,
            saved_at: None,
        };
        store::insert_checkin(tx, &row)?;
        Ok(checkin_view(row, template))
    }

    /// "Check in now": a draft of the template at this moment, whatever the schedule says.
    pub fn checkins_start(&self, template_id: &str) -> Result<Checkin, AppError> {
        self.write(|tx, moment, ids| {
            let template = existing_template(tx, template_id)?;
            self.make_draft(tx, moment, ids, &template, false)
        })
    }

    /// Drafts waiting for the user, and the saved check-ins.
    pub fn checkins_overview(&self) -> Result<CheckinOverview, AppError> {
        self.read(|conn, _| {
            let view = |rows: Vec<CheckinRow>| -> Vec<Checkin> {
                rows.into_iter()
                    .map(|row| {
                        let template = template_of(conn, &row);
                        checkin_view(row, &template)
                    })
                    .collect()
            };
            Ok(CheckinOverview {
                pending: view(store::list_pending(conn)?),
                history: view(store::list_saved(conn, HISTORY)?),
            })
        })
    }

    pub fn checkins_update_draft(&self, id: &str, draft: Draft) -> Result<Checkin, AppError> {
        let clean = |lines: Vec<String>| -> Vec<String> {
            lines
                .iter()
                .map(|text| text.split_whitespace().collect::<Vec<_>>().join(" "))
                .filter(|text| !text.is_empty())
                .collect()
        };
        let draft = Draft {
            done: clean(draft.done),
            plan: clean(draft.plan),
            blockers: clean(draft.blockers),
            notes: validation::note_body(&draft.notes)?,
        };
        self.write(|tx, moment, _| {
            let mut row = existing_checkin(tx, id)?;
            if row.saved {
                return Err(AppError::Conflict {
                    entity: Entity::Checkin,
                });
            }
            store::update_draft(tx, id, &draft, moment.now_ms)?;
            row.draft = draft;
            let template = template_of(tx, &row);
            Ok(checkin_view(row, &template))
        })
    }

    /// The check-in as text, in the template's format unless another is asked for.
    pub fn checkins_render(
        &self,
        id: &str,
        format: Option<Format>,
        language: &str,
    ) -> Result<String, AppError> {
        self.read(|conn, _| {
            let row = existing_checkin(conn, id)?;
            let template = template_of(conn, &row);
            Ok(render(
                &row.draft,
                &template.sections,
                format.unwrap_or(template.format),
                language,
            ))
        })
    }

    /// Saves the draft to the history. The next check-in of the template starts where this one ends.
    pub fn checkins_save(&self, id: &str, language: &str) -> Result<Checkin, AppError> {
        self.write(|tx, moment, _| {
            let mut row = existing_checkin(tx, id)?;
            if row.saved {
                let template = template_of(tx, &row);
                return Ok(checkin_view(row, &template));
            }
            let template = template_of(tx, &row);
            let body = render(&row.draft, &template.sections, template.format, language);
            store::mark_saved(tx, id, &body, moment.now_ms)?;
            row.saved = true;
            row.body = body;
            row.saved_at = Some(moment.now_ms);
            Ok(checkin_view(row, &template))
        })
    }

    /// Throws a draft away; the next one covers the same period again.
    pub fn checkins_discard(&self, id: &str) -> Result<(), AppError> {
        self.write(|tx, moment, _| {
            existing_checkin(tx, id)?;
            Ok(store::soft_delete_checkin(tx, id, moment.now_ms)?)
        })
    }

    /// When the scheduler has to look at the check-ins next.
    pub fn checkins_next_due(&self) -> Result<Option<i64>, AppError> {
        self.read(|conn, moment| {
            Ok(store::list_templates(conn)?
                .iter()
                .filter(|template| template.enabled)
                .filter_map(|template| {
                    next_occurrence(
                        template.days,
                        &template.time,
                        moment.now_ms,
                        self.clock.zone(),
                    )
                })
                .min())
        })
    }

    /// Makes the drafts of the templates that are due: once per occurrence, and once (marked late)
    /// for occurrences missed while the Mac slept.
    pub fn checkins_fire_due(&self) -> Result<Vec<Checkin>, AppError> {
        self.write(|tx, moment, ids| {
            let zone = self.clock.zone();
            let mut made = Vec::new();
            for mut template in store::list_templates(tx)? {
                if !template.enabled || parse_when("2026-01-01", &template.time).is_none() {
                    continue;
                }
                let Some(due) =
                    latest_occurrence(template.days, &template.time, moment.now_ms, zone)
                else {
                    continue;
                };
                if due <= template.last_fired_for {
                    continue;
                }
                let late = moment.now_ms - due > LATE_AFTER_MS;
                made.push(self.make_draft(tx, moment, ids, &template, late)?);
                template.last_fired_for = due;
                template.updated_at = moment.now_ms;
                store::update_template(tx, &template)?;
            }
            Ok(made)
        })
    }
}

#[cfg(test)]
mod tests;
