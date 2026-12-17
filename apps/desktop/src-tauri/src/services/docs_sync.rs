//! Keeps the doc index in step with the files when they change outside Pewit: a file edited in
//! another editor, a new `.md` dropped into a Space folder, a file deleted in Finder.
//!
//! The files are the truth, so this only ever updates the index. It never writes, moves or deletes
//! a file. What it does, per file:
//! - known file, other content: the index takes the new hash (an open editor then sees the change);
//! - unknown `.md` file in a Space folder: it becomes a doc (title from its first heading);
//! - known file that is gone: the doc is hidden (soft deleted), and comes back if the file
//!   reappears (other editors often save by deleting and recreating);
//! - anything unreadable, too big, not text, hidden, or not in a Space folder is left alone.

use std::collections::HashSet;
use std::io;

use rusqlite::Connection;

use super::{IdGen, Moment, Services};
use crate::domain::docpath::{SyncTarget, title_from_file};
use crate::domain::error::AppError;
use crate::domain::share::ShareKind;
use crate::domain::validation::{MAX_DOC_BYTES, MAX_DOC_TITLE};
use crate::store::docfiles::hash;
use crate::store::docs::{self as store, DocRow};

/// Adds an id once, in the order it was first seen.
fn note(changed: &mut Vec<String>, id: String) {
    if !changed.contains(&id) {
        changed.push(id);
    }
}

/// Puts the text of a doc in the search index, or takes the doc out when its file is not text.
fn reindex(tx: &Connection, id: &str, title: &str, text: Option<&str>) -> Result<(), AppError> {
    match text {
        Some(text) => store::index_put(tx, id, title, text)?,
        None => store::index_remove(tx, id)?,
    }
    Ok(())
}

impl Services {
    /// Whether any Space has a docs folder yet. Until then Pewit has never touched the docs folder,
    /// and must not (macOS asks for access to Documents at that first touch, not at launch).
    pub fn docs_in_use(&self) -> Result<bool, AppError> {
        self.read(|conn, _| Ok(!store::folder_names_with_spaces(conn)?.is_empty()))
    }

    /// Brings the index in step with these places. Returns the ids of the docs that were added,
    /// changed, hidden or brought back.
    pub fn docs_sync(&self, targets: &[SyncTarget]) -> Result<Vec<String>, AppError> {
        if !self.docs.root_available() {
            return Ok(Vec::new());
        }
        self.write(|tx, moment, ids| {
            let mut changed = Vec::new();
            let mut seen: HashSet<&SyncTarget> = HashSet::new();
            for target in targets {
                if !seen.insert(target) {
                    continue;
                }
                match target {
                    SyncTarget::File { folder, file } => {
                        if let Some(space) = store::space_of_folder(tx, folder)? {
                            let folder =
                                store::folder_of(tx, &space)?.unwrap_or_else(|| folder.clone());
                            if let Some(id) =
                                self.sync_file(tx, moment, ids, &space, &folder, file)?
                            {
                                note(&mut changed, id);
                            }
                        }
                    }
                    SyncTarget::Folder { folder } => {
                        if let Some(space) = store::space_of_folder(tx, folder)? {
                            let folder =
                                store::folder_of(tx, &space)?.unwrap_or_else(|| folder.clone());
                            self.sync_folder(tx, moment, ids, &space, &folder, &mut changed)?;
                        }
                    }
                }
            }
            Ok(changed)
        })
    }

    /// Fills the search index for docs that are not in it yet (docs made before the index existed, or
    /// whose file could not be read then). Returns how many were added. Run at startup.
    pub fn docs_reindex_missing(&self) -> Result<usize, AppError> {
        if !self.docs.root_available() {
            return Ok(0);
        }
        self.write(|tx, _, _| {
            let mut added = 0;
            for row in store::unindexed(tx)? {
                let readable = matches!(
                    self.docs.len(&row.folder, &row.file_name),
                    Ok(len) if len <= MAX_DOC_BYTES as u64
                );
                let Some(bytes) = readable
                    .then(|| self.docs.read(&row.folder, &row.file_name).ok())
                    .flatten()
                else {
                    continue;
                };
                let Ok(text) = String::from_utf8(bytes) else {
                    continue;
                };
                store::index_put(tx, &row.id, &row.title, &text)?;
                added += 1;
            }
            Ok(added)
        })
    }

    /// The same for every Space folder (at startup, for what changed while Pewit was closed).
    pub fn docs_sync_all(&self) -> Result<Vec<String>, AppError> {
        if !self.docs.root_available() {
            return Ok(Vec::new());
        }
        self.write(|tx, moment, ids| {
            let mut changed = Vec::new();
            for (folder, space) in store::folder_names_with_spaces(tx)? {
                self.sync_folder(tx, moment, ids, &space, &folder, &mut changed)?;
            }
            Ok(changed)
        })
    }

    fn sync_folder(
        &self,
        tx: &Connection,
        moment: &Moment,
        ids: &dyn IdGen,
        space: &str,
        folder: &str,
        changed: &mut Vec<String>,
    ) -> Result<(), AppError> {
        let files = self.docs.list_markdown(folder).map_err(AppError::storage)?;
        for file in &files {
            if let Some(id) = self.sync_file(tx, moment, ids, space, folder, file)? {
                note(changed, id);
            }
        }
        // Docs whose file is no longer in the folder.
        let present: HashSet<String> = files.iter().map(|file| file.to_lowercase()).collect();
        for row in store::live_in_space(tx, space)? {
            if !present.contains(&row.file_name.to_lowercase()) {
                store::set_deleted(tx, &row.id, Some(moment.now_ms), moment.now_ms)?;
                self.shares_take_back_item(tx, moment, ShareKind::Doc, &row.id)?;
                note(changed, row.id);
            }
        }
        Ok(())
    }

    /// One file against the index. Returns the id of the doc when something changed.
    fn sync_file(
        &self,
        tx: &Connection,
        moment: &Moment,
        ids: &dyn IdGen,
        space: &str,
        folder: &str,
        file: &str,
    ) -> Result<Option<String>, AppError> {
        let live = store::live_by_name(tx, space, file)?;
        let bytes = match self.docs.len(folder, file) {
            Ok(len) if len > MAX_DOC_BYTES as u64 => return Ok(None),
            Ok(_) => self.docs.read(folder, file),
            Err(error) => Err(error),
        };
        let bytes = match bytes {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                return match live {
                    Some(row) => {
                        store::set_deleted(tx, &row.id, Some(moment.now_ms), moment.now_ms)?;
                        self.shares_take_back_item(tx, moment, ShareKind::Doc, &row.id)?;
                        Ok(Some(row.id))
                    }
                    None => Ok(None),
                };
            }
            // A symbolic link, no permission, a directory: not ours to index.
            Err(_) => return Ok(None),
        };
        let new_hash = hash(&bytes);
        // What the search index gets: the text, or nothing for a file that is not text.
        let text = std::str::from_utf8(&bytes).ok();

        if let Some(row) = live {
            let renamed_in_case = row.file_name != file;
            if row.content_hash == new_hash && !renamed_in_case {
                return Ok(None);
            }
            if renamed_in_case {
                store::set_name(tx, &row.id, &row.title, file, moment.now_ms)?;
            }
            if row.content_hash != new_hash {
                store::set_content(tx, &row.id, &new_hash, moment.now_ms)?;
                reindex(tx, &row.id, &row.title, text)?;
            }
            return Ok(Some(row.id));
        }

        // The file came back after Pewit hid its doc (deleted and recreated by another editor).
        if let Some(row) = store::deleted_by_name(tx, space, file)?
            && !self.docs.is_trashed(&row.id)
        {
            store::set_deleted(tx, &row.id, None, moment.now_ms)?;
            if row.content_hash != new_hash {
                store::set_content(tx, &row.id, &new_hash, moment.now_ms)?;
                reindex(tx, &row.id, &row.title, text)?;
            }
            return Ok(Some(row.id));
        }

        // A new file: it becomes a doc, if it is text.
        let Some(text) = text else {
            return Ok(None);
        };
        let title = title_from_file(file, text, MAX_DOC_TITLE);
        if title.is_empty() {
            return Ok(None);
        }
        let row = DocRow {
            id: ids.new_id(),
            space_id: space.to_owned(),
            title,
            file_name: file.to_owned(),
            content_hash: new_hash,
            created_at: moment.now_ms,
            updated_at: moment.now_ms,
            folder: folder.to_owned(),
        };
        store::insert(tx, &row)?;
        store::index_put(tx, &row.id, &row.title, text)?;
        Ok(Some(row.id))
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::domain::civil::days;

    use super::*;
    use crate::domain::error::Entity;
    use crate::domain::model::{NewDoc, NewSpace};
    use crate::services::testing::docs_fixture;

    fn file(folder: &str, name: &str) -> SyncTarget {
        SyncTarget::File {
            folder: folder.into(),
            file: name.into(),
        }
    }

    fn folder(name: &str) -> SyncTarget {
        SyncTarget::Folder {
            folder: name.into(),
        }
    }

    /// A Space "Work" with one doc "Plan" (file `Work/plan.md`).
    fn setup() -> (
        Services,
        crate::store::docfiles::testing::TempDocs,
        String,
        String,
    ) {
        let (services, _, temp) = docs_fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        let doc = services
            .docs_create(NewDoc {
                space_id: space.clone(),
                title: "Plan".into(),
                content: None,
            })
            .unwrap();
        (services, temp, space, doc.id)
    }

    fn write(temp: &crate::store::docfiles::testing::TempDocs, path: &str, text: &str) {
        fs::write(temp.files.root().join(path), text).unwrap();
    }

    fn titles(services: &Services) -> Vec<String> {
        let mut titles: Vec<String> = services
            .docs_list(None)
            .unwrap()
            .into_iter()
            .map(|doc| doc.title)
            .collect();
        titles.sort();
        titles
    }

    #[test]
    fn nothing_changed_means_nothing_to_report() {
        let (services, _temp, _, _) = setup();
        assert!(
            services
                .docs_sync(&[file("Work", "plan.md")])
                .unwrap()
                .is_empty()
        );
        assert!(services.docs_sync(&[folder("Work")]).unwrap().is_empty());
        assert!(services.docs_sync_all().unwrap().is_empty());
    }

    #[test]
    fn our_own_save_is_not_an_outside_change() {
        let (services, _temp, _, id) = setup();
        let doc = services.docs_read(&id).unwrap().doc;
        services
            .docs_save(&id, "new text", &doc.content_hash)
            .unwrap();
        assert!(
            services
                .docs_sync(&[file("Work", "plan.md")])
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn an_edit_in_another_editor_updates_the_hash_so_a_save_can_follow() {
        let (services, temp, _, id) = setup();
        write(&temp, "Work/plan.md", "edited elsewhere");
        assert_eq!(
            services.docs_sync(&[file("Work", "plan.md")]).unwrap(),
            vec![id.clone()]
        );
        let read = services.docs_read(&id).unwrap();
        assert_eq!(read.content, "edited elsewhere");
        assert_eq!(
            services.docs_list(None).unwrap()[0].content_hash,
            read.doc.content_hash
        );
        // Reported once: the second look finds nothing new.
        assert!(
            services
                .docs_sync(&[file("Work", "plan.md")])
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_new_markdown_file_becomes_a_doc_with_its_heading_as_title() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/ideas.md", "# Big ideas\n\n- one\n");
        write(&temp, "Work/no-heading.md", "just words");
        let changed = services.docs_sync(&[folder("Work")]).unwrap();
        assert_eq!(changed.len(), 2);
        assert_eq!(titles(&services), ["Big ideas", "Plan", "no-heading"]);
        let ideas = services
            .docs_list(None)
            .unwrap()
            .into_iter()
            .find(|doc| doc.title == "Big ideas")
            .unwrap();
        assert_eq!(ideas.path, "Work/ideas.md");
        // It opens, and it can be saved with the hash it has.
        let read = services.docs_read(&ideas.id).unwrap();
        assert!(
            services
                .docs_save(&ideas.id, "# Big ideas\n\nmore", &read.doc.content_hash)
                .is_ok()
        );
    }

    #[test]
    fn a_file_dropped_in_one_place_is_enough_to_find_it() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/x.md", "# X");
        assert_eq!(
            services.docs_sync(&[file("Work", "x.md")]).unwrap().len(),
            1
        );
        assert_eq!(titles(&services), ["Plan", "X"]);
    }

    #[test]
    fn a_deleted_file_hides_its_doc_and_the_doc_returns_with_the_file() {
        let (services, temp, _, id) = setup();
        fs::remove_file(temp.files.root().join("Work/plan.md")).unwrap();
        assert_eq!(
            services.docs_sync(&[file("Work", "plan.md")]).unwrap(),
            vec![id.clone()]
        );
        assert!(services.docs_list(None).unwrap().is_empty());
        assert_eq!(
            services.docs_read(&id),
            Err(AppError::not_found(Entity::Doc))
        );

        // The other editor recreates the file: the same doc is back, with its text.
        write(&temp, "Work/plan.md", "recreated");
        assert_eq!(
            services.docs_sync(&[file("Work", "plan.md")]).unwrap(),
            vec![id.clone()]
        );
        let docs = services.docs_list(None).unwrap();
        assert_eq!(docs.len(), 1);
        assert_eq!(docs[0].id, id, "not a new doc");
        assert_eq!(services.docs_read(&id).unwrap().content, "recreated");
    }

    #[test]
    fn a_file_removed_while_pewit_was_closed_is_found_by_the_folder_scan() {
        let (services, temp, _, id) = setup();
        fs::remove_file(temp.files.root().join("Work/plan.md")).unwrap();
        assert_eq!(services.docs_sync_all().unwrap(), [id]);
        assert!(services.docs_list(None).unwrap().is_empty());
    }

    #[test]
    fn a_whole_folder_that_disappeared_hides_its_docs() {
        let (services, temp, _, id) = setup();
        fs::remove_dir_all(temp.files.root().join("Work")).unwrap();
        assert_eq!(services.docs_sync(&[folder("Work")]).unwrap(), [id]);
        assert!(services.docs_list(None).unwrap().is_empty());
    }

    #[test]
    fn a_file_deleted_by_pewit_is_not_brought_back_by_a_new_file_of_the_same_name() {
        let (services, temp, _, id) = setup();
        services.docs_delete(&id).unwrap();
        write(&temp, "Work/plan.md", "# A different plan");
        let changed = services.docs_sync(&[file("Work", "plan.md")]).unwrap();
        assert_eq!(changed.len(), 1);
        assert_ne!(
            changed[0], id,
            "a new doc, the deleted one stays in the trash"
        );
        assert!(
            services.docs_restore(&id).is_ok(),
            "and it can still be restored"
        );
    }

    #[test]
    fn when_the_docs_folder_is_not_there_nothing_is_concluded() {
        let (services, temp, _, _) = setup();
        fs::remove_dir_all(temp.files.root()).unwrap();
        assert!(services.docs_sync_all().unwrap().is_empty());
        assert!(
            services
                .docs_sync(&[folder("Work"), file("Work", "plan.md")])
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            services.docs_list(None).unwrap().len(),
            1,
            "no doc was hidden"
        );
    }

    #[test]
    fn docs_are_in_use_once_a_space_has_a_folder() {
        let (services, _, _) = docs_fixture();
        assert!(!services.docs_in_use().unwrap());
        let (used, _temp, _, _) = setup();
        assert!(used.docs_in_use().unwrap());
    }

    #[test]
    fn what_is_not_a_doc_is_left_alone() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/notes.txt", "text");
        write(&temp, "Work/.hidden.md", "# hidden");
        write(&temp, "Work/binary.md", "");
        fs::write(temp.files.root().join("Work/binary.md"), [0xff, 0xfe, 0x00]).unwrap();
        write(&temp, "Work/big.md", &"x".repeat(5_000_001));
        fs::create_dir_all(temp.files.root().join("Elsewhere")).unwrap();
        write(&temp, "Elsewhere/outside.md", "# not in a Space folder");
        let outside = temp.files.root().join("secret.md");
        fs::write(&outside, "# secret").unwrap();
        std::os::unix::fs::symlink(&outside, temp.files.root().join("Work/link.md")).unwrap();

        let mut changed = services
            .docs_sync(&[folder("Work"), folder("Elsewhere")])
            .unwrap();
        changed.sort();
        assert!(changed.is_empty(), "{changed:?}");
        assert_eq!(titles(&services), ["Plan"]);
    }

    #[test]
    fn the_folder_is_matched_ignoring_case() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/ideas.md", "# Ideas");
        assert_eq!(services.docs_sync(&[folder("work")]).unwrap().len(), 1);
        assert_eq!(titles(&services), ["Ideas", "Plan"]);
    }

    #[test]
    fn a_rename_of_only_the_case_updates_the_file_name() {
        let (services, temp, _, id) = setup();
        fs::rename(
            temp.files.root().join("Work/plan.md"),
            temp.files.root().join("Work/Plan.md"),
        )
        .unwrap();
        assert_eq!(
            services.docs_sync(&[file("Work", "Plan.md")]).unwrap(),
            [id]
        );
        assert_eq!(services.docs_list(None).unwrap()[0].path, "Work/Plan.md");
    }

    #[test]
    fn the_same_target_twice_and_unknown_folders_are_harmless() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/a.md", "# A");
        let changed = services
            .docs_sync(&[
                file("Work", "a.md"),
                file("Work", "a.md"),
                file("Nope", "x.md"),
                folder("Nope"),
            ])
            .unwrap();
        assert_eq!(changed.len(), 1);
        assert_eq!(titles(&services), ["A", "Plan"]);
    }

    #[test]
    fn a_docs_sync_never_touches_a_file() {
        let (services, temp, _, _) = setup();
        write(&temp, "Work/a.md", "# A\r\n\r\nkeep\r\n");
        let before = fs::read(temp.files.root().join("Work/a.md")).unwrap();
        services.docs_sync_all().unwrap();
        assert_eq!(
            fs::read(temp.files.root().join("Work/a.md")).unwrap(),
            before
        );
    }

    #[test]
    fn a_doc_hidden_because_its_file_is_gone_is_purged_after_thirty_days() {
        let (services, clock, temp) = docs_fixture();
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        services
            .docs_create(NewDoc {
                space_id: space,
                title: "Plan".into(),
                content: None,
            })
            .unwrap();
        fs::remove_file(temp.files.root().join("Work/plan.md")).unwrap();
        services.docs_sync_all().unwrap();
        clock.advance(days(31));
        assert_eq!(services.purge_deleted().unwrap(), 1);
    }
}
