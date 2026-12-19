//! Docs: markdown files in the docs folder, indexed in the database.
//!
//! The file is the truth. Saving quotes the hash of the text the editor opened; if the file no
//! longer has that hash, something else changed it and the save is refused (`Conflict`) rather than
//! overwriting. Files are only ever created, replaced or moved through `DocFiles`.

use std::collections::HashSet;
use std::io;

use rusqlite::Connection;

use super::{IdGen, Moment, Services};
use crate::domain::docpath::{file_stem, folder_name, is_file_for_stem, unique};
use crate::domain::error::{AppError, Entity, Field, Reason};
use crate::domain::model::{Doc, DocContent, NewDoc};
use crate::domain::share::ShareKind;
use crate::domain::validation;
use crate::store::db::PURGE_AFTER_MS;
use crate::store::docfiles::hash;
use crate::store::docs::{self as store, DocRow};
use crate::store::spaces;

/// Tries to create a file this many times (another program may take a name at the same moment).
const CREATE_ATTEMPTS: usize = 5;

fn doc_of(row: DocRow) -> Doc {
    Doc {
        path: format!("{}/{}", row.folder, row.file_name),
        id: row.id,
        space_id: row.space_id,
        title: row.title,
        content_hash: row.content_hash,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

fn existing(conn: &Connection, id: &str) -> Result<DocRow, AppError> {
    store::get(conn, id)?.ok_or_else(|| AppError::not_found(Entity::Doc))
}

/// A file that is not there is "not found"; anything else is a storage problem (logged).
fn io_error(error: io::Error) -> AppError {
    if error.kind() == io::ErrorKind::NotFound {
        AppError::not_found(Entity::Doc)
    } else {
        AppError::storage(error)
    }
}

fn file_for(stem: &str) -> String {
    format!("{stem}.md")
}

impl Services {
    /// The folder of a Space; chosen from its name the first time and kept for life.
    fn doc_folder(&self, tx: &Connection, space_id: &str) -> Result<String, AppError> {
        if let Some(folder) = store::folder_of(tx, space_id)? {
            return Ok(folder);
        }
        let space = spaces::get(tx, space_id)?.ok_or_else(|| AppError::not_found(Entity::Space))?;
        let taken: HashSet<String> = store::folder_names(tx)?.into_iter().collect();
        let folder = unique(&folder_name(&space.name), " ", |name| {
            taken.contains(&name.to_lowercase())
        });
        store::set_folder(tx, space_id, &folder)?;
        Ok(folder)
    }

    /// A file name for `stem` that no live doc of the Space has and that is free on disk too.
    fn free_file_name(
        &self,
        tx: &Connection,
        space_id: &str,
        folder: &str,
        stem: &str,
        also_taken: &[String],
    ) -> Result<String, AppError> {
        let live: HashSet<String> = store::file_names(tx, space_id)?.into_iter().collect();
        let stem = unique(stem, "-", |candidate| {
            let file = file_for(candidate);
            live.contains(&file.to_lowercase())
                || also_taken.contains(&file.to_lowercase())
                || self.docs.exists(folder, &file)
        });
        Ok(file_for(&stem))
    }

    pub fn docs_list(&self, space_id: Option<&str>) -> Result<Vec<Doc>, AppError> {
        self.read(|conn, _| {
            Ok(store::list(conn, space_id)?
                .into_iter()
                .map(doc_of)
                .collect())
        })
    }

    /// The index entry of one doc (no file access).
    pub fn docs_get(&self, id: &str) -> Result<Doc, AppError> {
        self.read(|conn, _| existing(conn, id).map(doc_of))
    }

    /// Creates the file and its index row. Without `content` the doc starts with its title as a
    /// heading.
    pub fn docs_create(&self, new: NewDoc) -> Result<Doc, AppError> {
        let title = validation::doc_title(&new.title)?;
        let content = match new.content {
            Some(content) => {
                validation::doc_content(&content)?;
                content
            }
            None => format!("# {title}\n\n"),
        };
        self.write(|tx, moment, ids| {
            self.create_doc(tx, moment, ids, &new.space_id, &title, &content)
        })
    }

    /// The file and the row of a new doc, inside the caller's transaction. A file that could not be
    /// indexed is removed again, so no file is left that nothing knows about.
    pub(super) fn create_doc(
        &self,
        tx: &Connection,
        moment: &Moment,
        ids: &dyn IdGen,
        space_id: &str,
        title: &str,
        content: &str,
    ) -> Result<Doc, AppError> {
        let folder = self.doc_folder(tx, space_id)?;
        let stem = file_stem(title);
        let mut refused: Vec<String> = Vec::new();
        for _ in 0..CREATE_ATTEMPTS {
            let file_name = self.free_file_name(tx, space_id, &folder, &stem, &refused)?;
            match self
                .docs
                .create_new(&folder, &file_name, content.as_bytes())
            {
                Ok(()) => {
                    let row = DocRow {
                        id: ids.new_id(),
                        space_id: space_id.to_owned(),
                        title: title.to_owned(),
                        file_name: file_name.clone(),
                        content_hash: hash(content.as_bytes()),
                        created_at: moment.now_ms,
                        updated_at: moment.now_ms,
                        folder: folder.clone(),
                    };
                    if let Err(error) = store::insert(tx, &row)
                        .and_then(|()| store::index_put(tx, &row.id, title, content))
                    {
                        self.docs.remove(&folder, &file_name);
                        return Err(error.into());
                    }
                    return Ok(doc_of(row));
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                    refused.push(file_name.to_lowercase());
                }
                Err(error) => return Err(AppError::storage(error)),
            }
        }
        Err(AppError::storage(
            "no free file name after several attempts",
        ))
    }

    /// The text as it is in the file now, with the hash a save has to quote.
    pub fn docs_read(&self, id: &str) -> Result<DocContent, AppError> {
        self.read(|conn, _| self.read_doc_in(conn, id))
    }

    /// `docs_read` on a connection or transaction the caller holds.
    pub(super) fn read_doc_in(&self, conn: &Connection, id: &str) -> Result<DocContent, AppError> {
        let mut row = existing(conn, id)?;
        let bytes = self
            .docs
            .read(&row.folder, &row.file_name)
            .map_err(io_error)?;
        let content = String::from_utf8(bytes)
            .map_err(|_| AppError::invalid(Field::Body, Reason::Invalid))?;
        row.content_hash = hash(content.as_bytes());
        Ok(DocContent {
            doc: doc_of(row),
            content,
        })
    }

    /// Saves the text, unless the file changed since `expected_hash` (then `Conflict`).
    pub fn docs_save(&self, id: &str, content: &str, expected_hash: &str) -> Result<Doc, AppError> {
        self.write(|tx, moment, _| self.save_doc_tx(tx, moment, id, content, expected_hash))
    }

    /// `docs_save` inside a transaction the caller holds. The file is written before the row, so a caller whose
    /// transaction fails afterwards must put the old text back (see `services/agent_writes.rs`).
    pub(super) fn save_doc_tx(
        &self,
        tx: &Connection,
        moment: &Moment,
        id: &str,
        content: &str,
        expected_hash: &str,
    ) -> Result<Doc, AppError> {
        validation::doc_content(content)?;
        let mut row = existing(tx, id)?;
        let current = self
            .docs
            .read(&row.folder, &row.file_name)
            .map_err(io_error)?;
        if hash(&current) != expected_hash {
            return Err(AppError::Conflict {
                entity: Entity::Doc,
            });
        }
        self.docs
            .write_atomic(&row.folder, &row.file_name, content.as_bytes())
            .map_err(AppError::storage)?;
        row.content_hash = hash(content.as_bytes());
        row.updated_at = moment.now_ms;
        store::set_content(tx, id, &row.content_hash, moment.now_ms)?;
        store::index_put(tx, id, &row.title, content)?;
        Ok(doc_of(row))
    }

    /// Puts a file back the way it was after a caller's transaction failed: removes the file of a doc that was
    /// just made, or writes the old text back. Best effort; the index row was rolled back with the transaction.
    pub(super) fn docs_put_back(&self, doc: &Doc, old: Option<&str>) {
        let Some((folder, file_name)) = doc.path.rsplit_once('/') else {
            return;
        };
        match old {
            Some(text) => {
                let _ = self.docs.write_atomic(folder, file_name, text.as_bytes());
            }
            None => self.docs.remove(folder, file_name),
        }
    }

    /// Changes the title and moves the file to the matching name.
    pub fn docs_rename(&self, id: &str, title: &str) -> Result<Doc, AppError> {
        let title = validation::doc_title(title)?;
        self.write(|tx, moment, _| {
            let mut row = existing(tx, id)?;
            let stem = file_stem(&title);
            let mut file_name = row.file_name.clone();
            // The file keeps its name (and number) while the title still gives the same stem.
            if !is_file_for_stem(&row.file_name, &stem) {
                // Free names, not counting the one this doc holds now.
                file_name =
                    self.free_file_name(tx, &row.space_id, &row.folder, &file_stem(&title), &[])?;
                self.docs
                    .move_file((&row.folder, &row.file_name), (&row.folder, &file_name))
                    .map_err(io_error)?;
                if let Err(error) = store::set_name(tx, id, &title, &file_name, moment.now_ms) {
                    // Put the file back where the index says it is.
                    let _ = self
                        .docs
                        .move_file((&row.folder, &file_name), (&row.folder, &row.file_name));
                    return Err(error.into());
                }
            } else {
                store::set_name(tx, id, &title, &file_name, moment.now_ms)?;
            }
            store::index_title(tx, id, &title)?;
            row.title = title;
            row.file_name = file_name;
            row.updated_at = moment.now_ms;
            Ok(doc_of(row))
        })
    }

    /// Soft delete: the file moves to the trash folder and can be brought back for 30 days.
    pub fn docs_delete(&self, id: &str) -> Result<Doc, AppError> {
        self.write(|tx, moment, _| self.delete_doc(tx, moment, id))
    }

    /// `docs_delete` inside the caller's transaction.
    pub(super) fn delete_doc(
        &self,
        tx: &Connection,
        moment: &Moment,
        id: &str,
    ) -> Result<Doc, AppError> {
        let row = existing(tx, id)?;
        match self.docs.trash(&row.folder, &row.file_name, id) {
            Ok(()) => {}
            // The file was already removed by someone else; the index row still goes.
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(AppError::storage(error)),
        }
        store::set_deleted(tx, id, Some(moment.now_ms), moment.now_ms)?;
        // Its shared links are taken back with it (the service is told right after, by the command).
        self.shares_take_back_item(tx, moment, ShareKind::Doc, id)?;
        Ok(doc_of(row))
    }

    /// Brings a deleted doc back; if its name was taken meanwhile it gets a numbered one.
    pub fn docs_restore(&self, id: &str) -> Result<Doc, AppError> {
        self.write(|tx, moment, _| {
            let mut row =
                store::get_deleted(tx, id)?.ok_or_else(|| AppError::not_found(Entity::Doc))?;
            let stem = row
                .file_name
                .strip_suffix(".md")
                .unwrap_or(&row.file_name)
                .to_owned();
            let file_name = self.free_file_name(tx, &row.space_id, &row.folder, &stem, &[])?;
            self.docs
                .untrash(id, &row.folder, &file_name)
                .map_err(io_error)?;
            // Name first, while the row is still deleted: a live row may not share a file name.
            if file_name != row.file_name {
                store::set_name(tx, id, &row.title, &file_name, moment.now_ms)?;
                row.file_name = file_name;
            }
            store::set_deleted(tx, id, None, moment.now_ms)?;
            row.updated_at = moment.now_ms;
            Ok(doc_of(row))
        })
    }

    /// Deletes the files and rows of docs that were deleted more than 30 days ago.
    pub(super) fn docs_purge(&self, tx: &Connection, now_ms: i64) -> Result<usize, AppError> {
        let ids = store::purgeable(tx, now_ms - PURGE_AFTER_MS)?;
        for id in &ids {
            self.docs.purge(id).map_err(AppError::storage)?;
            store::remove(tx, id)?;
        }
        Ok(ids.len())
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::civil::{days, minutes};

    use super::*;
    use crate::domain::model::NewSpace;
    use crate::services::testing::docs_fixture;

    fn space(services: &Services, name: &str) -> String {
        services
            .spaces_create(NewSpace {
                name: name.into(),
                color: None,
            })
            .unwrap()
            .id
    }

    fn new(space_id: &str, title: &str) -> NewDoc {
        NewDoc {
            space_id: space_id.into(),
            title: title.into(),
            content: None,
        }
    }

    #[test]
    fn a_new_doc_is_a_readable_file_in_the_folder_of_its_space() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Meeting notes")).unwrap();
        assert_eq!(doc.path, "Work/meeting-notes.md");
        let on_disk =
            std::fs::read_to_string(temp.files.root().join("Work/meeting-notes.md")).unwrap();
        assert_eq!(on_disk, "# Meeting notes\n\n");
        let read = services.docs_read(&doc.id).unwrap();
        assert_eq!(read.content, on_disk);
        assert_eq!(read.doc.content_hash, doc.content_hash);
    }

    #[test]
    fn two_docs_with_the_same_title_get_numbered_files() {
        let (services, _, _temp) = docs_fixture();
        let work = space(&services, "Work");
        let first = services.docs_create(new(&work, "Plan")).unwrap();
        let second = services.docs_create(new(&work, "plan")).unwrap();
        assert_eq!(first.path, "Work/plan.md");
        assert_eq!(second.path, "Work/plan-2.md");
    }

    #[test]
    fn a_file_that_is_already_on_disk_is_never_overwritten() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        std::fs::create_dir_all(temp.files.root().join("Work")).unwrap();
        std::fs::write(temp.files.root().join("Work/plan.md"), "someone else's").unwrap();
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        assert_eq!(doc.path, "Work/plan-2.md");
        assert_eq!(
            std::fs::read_to_string(temp.files.root().join("Work/plan.md")).unwrap(),
            "someone else's"
        );
    }

    #[test]
    fn hostile_titles_cannot_leave_the_space_folder() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "../../escape")).unwrap();
        assert_eq!(doc.path, "Work/escape.md");
        assert!(temp.files.root().join("Work/escape.md").exists());
        assert!(
            !temp
                .files
                .root()
                .parent()
                .unwrap()
                .join("escape.md")
                .exists()
        );
    }

    #[test]
    fn a_space_keeps_its_folder_when_it_is_renamed() {
        let (services, _, _temp) = docs_fixture();
        let work = space(&services, "Work");
        let first = services.docs_create(new(&work, "One")).unwrap();
        services
            .spaces_update(
                &work,
                crate::domain::model::SpacePatch {
                    name: Some("Office".into()),
                    color: None,
                },
            )
            .unwrap();
        let second = services.docs_create(new(&work, "Two")).unwrap();
        assert_eq!(first.path, "Work/one.md");
        assert_eq!(second.path, "Work/two.md");
    }

    #[test]
    fn two_spaces_with_names_that_differ_only_in_case_get_different_folders() {
        let (services, _, _temp) = docs_fixture();
        let a = space(&services, "Work");
        let b = space(&services, "work");
        let first = services.docs_create(new(&a, "x")).unwrap();
        let second = services.docs_create(new(&b, "x")).unwrap();
        assert_eq!(first.path, "Work/x.md");
        assert_eq!(second.path, "work 2/x.md");
    }

    #[test]
    fn invalid_input_is_refused_and_nothing_is_created() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        assert_eq!(
            services.docs_create(new(&work, "  ")),
            Err(AppError::invalid(Field::Title, Reason::Empty))
        );
        assert_eq!(
            services.docs_create(new("ghost", "x")),
            Err(AppError::not_found(Entity::Space))
        );
        assert_eq!(
            services.docs_create(NewDoc {
                content: Some("x".repeat(5_000_001)),
                ..new(&work, "big")
            }),
            Err(AppError::invalid(Field::Body, Reason::TooLong))
        );
        assert!(services.docs_list(None).unwrap().is_empty());
        assert!(!temp.files.root().exists());
    }

    #[test]
    fn one_doc_can_be_looked_up_without_reading_its_file() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        std::fs::remove_file(temp.files.root().join("Work/plan.md")).unwrap();
        assert_eq!(services.docs_get(&doc.id).unwrap().title, "Plan");
        assert_eq!(
            services.docs_get("ghost"),
            Err(AppError::not_found(Entity::Doc))
        );
    }

    #[test]
    fn a_save_replaces_the_text_and_returns_the_new_hash() {
        let (services, clock, _temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        clock.advance(minutes(1));
        let saved = services
            .docs_save(&doc.id, "# Plan\n\nstep one\n", &doc.content_hash)
            .unwrap();
        assert_ne!(saved.content_hash, doc.content_hash);
        assert!(saved.updated_at > doc.updated_at);
        let read = services.docs_read(&doc.id).unwrap();
        assert_eq!(read.content, "# Plan\n\nstep one\n");
        assert_eq!(read.doc.content_hash, saved.content_hash);
        // Saving again with the new hash works, and the text is kept exactly (no trimming).
        let again = services
            .docs_save(&doc.id, "  spaced \r\n", &saved.content_hash)
            .unwrap();
        assert_eq!(
            services.docs_read(&doc.id).unwrap().content,
            "  spaced \r\n"
        );
        assert_eq!(
            again.content_hash,
            services.docs_read(&doc.id).unwrap().doc.content_hash
        );
    }

    #[test]
    fn a_save_is_refused_when_the_file_changed_elsewhere() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        std::fs::write(
            temp.files.root().join("Work/plan.md"),
            "edited in another editor",
        )
        .unwrap();
        assert_eq!(
            services.docs_save(&doc.id, "mine", &doc.content_hash),
            Err(AppError::Conflict {
                entity: Entity::Doc
            })
        );
        assert_eq!(
            std::fs::read_to_string(temp.files.root().join("Work/plan.md")).unwrap(),
            "edited in another editor",
            "their text is untouched"
        );
        // Reading gives the editor the hash of what is really there, so it can decide.
        let theirs = services.docs_read(&doc.id).unwrap();
        assert_eq!(theirs.content, "edited in another editor");
        assert!(
            services
                .docs_save(&doc.id, "merged", &theirs.doc.content_hash)
                .is_ok()
        );
    }

    #[test]
    fn a_doc_whose_file_is_gone_is_not_found() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        std::fs::remove_file(temp.files.root().join("Work/plan.md")).unwrap();
        assert_eq!(
            services.docs_read(&doc.id),
            Err(AppError::not_found(Entity::Doc))
        );
        assert_eq!(
            services.docs_save(&doc.id, "x", &doc.content_hash),
            Err(AppError::not_found(Entity::Doc))
        );
    }

    #[test]
    fn a_file_that_is_not_text_cannot_be_opened() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        std::fs::write(temp.files.root().join("Work/plan.md"), [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(
            services.docs_read(&doc.id),
            Err(AppError::invalid(Field::Body, Reason::Invalid))
        );
    }

    #[test]
    fn a_rename_moves_the_file_and_keeps_the_text() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        services.docs_create(new(&work, "Budget")).unwrap();

        let renamed = services.docs_rename(&doc.id, "Roadmap 2027").unwrap();
        assert_eq!(
            (renamed.title.as_str(), renamed.path.as_str()),
            ("Roadmap 2027", "Work/roadmap-2027.md")
        );
        assert!(!temp.files.root().join("Work/plan.md").exists());
        assert_eq!(services.docs_read(&doc.id).unwrap().content, "# Plan\n\n");
        assert_eq!(renamed.content_hash, doc.content_hash);

        // Onto a name another doc holds: numbered, never replaced.
        let clash = services.docs_rename(&doc.id, "Budget").unwrap();
        assert_eq!(clash.path, "Work/budget-2.md");
        // Same file name, different title text: only the title changes.
        let retitled = services.docs_rename(&doc.id, "BUDGET!").unwrap();
        assert_eq!(
            (retitled.title.as_str(), retitled.path.as_str()),
            ("BUDGET!", "Work/budget-2.md")
        );
    }

    #[test]
    fn delete_moves_the_file_away_and_restore_puts_it_back() {
        let (services, _, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        services
            .docs_save(&doc.id, "keep me", &doc.content_hash)
            .unwrap();

        services.docs_delete(&doc.id).unwrap();
        assert!(services.docs_list(None).unwrap().is_empty());
        assert!(!temp.files.root().join("Work/plan.md").exists());
        assert_eq!(
            services.docs_read(&doc.id),
            Err(AppError::not_found(Entity::Doc))
        );
        assert_eq!(
            services.docs_delete(&doc.id),
            Err(AppError::not_found(Entity::Doc))
        );

        // The name is free again meanwhile, so the restored doc gets another one.
        let other = services.docs_create(new(&work, "Plan")).unwrap();
        assert_eq!(other.path, "Work/plan.md");
        let restored = services.docs_restore(&doc.id).unwrap();
        assert_eq!(restored.path, "Work/plan-2.md");
        assert_eq!(services.docs_read(&doc.id).unwrap().content, "keep me");
        assert_eq!(
            services.docs_restore(&doc.id),
            Err(AppError::not_found(Entity::Doc))
        );
    }

    #[test]
    fn deleted_docs_are_purged_with_their_files_after_thirty_days() {
        let (services, clock, temp) = docs_fixture();
        let work = space(&services, "Work");
        let doc = services.docs_create(new(&work, "Plan")).unwrap();
        services.docs_delete(&doc.id).unwrap();
        let trashed = temp
            .files
            .root()
            .join(".trash")
            .join(format!("{}.md", doc.id));
        assert!(trashed.exists());

        clock.advance(days(29));
        assert_eq!(services.purge_deleted().unwrap(), 0);
        assert!(trashed.exists());

        clock.advance(days(2));
        assert_eq!(services.purge_deleted().unwrap(), 1);
        assert!(!trashed.exists());
        assert_eq!(
            services.docs_restore(&doc.id),
            Err(AppError::not_found(Entity::Doc))
        );
    }

    #[test]
    fn the_list_is_newest_first_and_can_be_limited_to_a_space() {
        let (services, clock, _temp) = docs_fixture();
        let work = space(&services, "Work");
        let home = space(&services, "Home");
        let a = services.docs_create(new(&work, "a")).unwrap();
        clock.advance(minutes(1));
        services.docs_create(new(&home, "b")).unwrap();
        clock.advance(minutes(1));
        services
            .docs_save(&a.id, "changed", &a.content_hash)
            .unwrap();

        let all: Vec<String> = services
            .docs_list(None)
            .unwrap()
            .into_iter()
            .map(|d| d.title)
            .collect();
        assert_eq!(all, ["a", "b"]);
        let only_home = services.docs_list(Some(&home)).unwrap();
        assert_eq!(only_home.len(), 1);
        assert_eq!(only_home[0].path, "Home/b.md");
    }
}
