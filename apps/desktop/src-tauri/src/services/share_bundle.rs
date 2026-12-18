//! A link that carries a doc and the docs it links to (Phase 13D, D-090): finding those docs, and working out
//! exactly what a link shows. The rules of reading links are in `domain/share_bundle.rs`; the sending is in
//! `share.rs`.

use std::collections::{HashMap, HashSet};

use super::Services;
use crate::domain::error::AppError;
use crate::domain::model::Doc;
use crate::domain::share::{self, BundleCandidate, BundleOffer, ShareKind};
use crate::domain::share_bundle::{MAX_DOCS, resolve, rewrite, scan_links};

/// What a link shows: the first doc and the docs that travel with it, exactly as they are sent.
pub(super) struct Shown {
    /// The title of the first doc (for a note, made from its first line).
    pub title: String,
    /// The text of the first doc, with its links to the other docs of the link rewritten.
    pub markdown: String,
    /// The docs that travel with it, in the order of their numbers on the page: id, title and rewritten text.
    pub more: Vec<(String, String, String)>,
    /// The fingerprint of the text as the author wrote it (not rewritten), so it matches the items as they are.
    pub hash: String,
}

impl Shown {
    /// The text that goes inside the encrypted blob (version 1 for one doc, version 2 for several).
    pub fn payload(
        &self,
        kind: ShareKind,
        now_ms: i64,
    ) -> Result<Vec<u8>, crate::domain::share_crypto::ShareCryptoError> {
        let docs: Vec<share::PayloadDoc<'_>> = self
            .more
            .iter()
            .enumerate()
            .map(|(index, (_, title, markdown))| share::PayloadDoc {
                id: (index + 1).to_string(),
                title,
                markdown,
            })
            .collect();
        share::payload(kind, &self.title, &self.markdown, now_ms, &docs)
    }
}

impl Services {
    /// The docs the first doc links to, and the docs those link to, in the order they are found: the ones that
    /// can travel with it. A link to another Space, to a file that is not a doc, or to a doc that cannot be read
    /// is not one. At most `MAX_DOCS - 1`, and never the doc itself.
    pub fn share_bundle_candidates(&self, item_id: &str) -> Result<Vec<BundleCandidate>, AppError> {
        let main = self.docs_read(item_id)?;
        let by_path: HashMap<String, Doc> = self
            .docs_list(Some(&main.doc.space_id))?
            .into_iter()
            .map(|doc| (doc.path.clone(), doc))
            .collect();
        let mut seen: HashSet<String> = HashSet::from([main.doc.id.clone()]);
        let mut found: Vec<BundleCandidate> = Vec::new();
        let mut queue: std::collections::VecDeque<(String, String)> =
            std::collections::VecDeque::from([(main.doc.path.clone(), main.content)]);
        while let Some((from, content)) = queue.pop_front() {
            for link in scan_links(&content) {
                if found.len() + 1 >= MAX_DOCS {
                    return Ok(found);
                }
                let Some(doc) = resolve(&from, &link.target).and_then(|path| by_path.get(&path))
                else {
                    continue;
                };
                if !seen.insert(doc.id.clone()) {
                    continue;
                }
                // A doc whose file cannot be read now cannot be shared now.
                let Ok(read) = self.docs_read(&doc.id) else {
                    continue;
                };
                found.push(BundleCandidate {
                    doc_id: doc.id.clone(),
                    title: doc.title.clone(),
                    path: doc.path.clone(),
                    bytes: read.content.len() as u64,
                });
                queue.push_back((doc.path.clone(), read.content));
            }
        }
        Ok(found)
    }

    /// What to offer when a doc is about to be shared: the docs it links to and the sizes to check them against.
    pub fn share_bundle_offer(&self, item_id: &str) -> Result<BundleOffer, AppError> {
        let main = self.docs_read(item_id)?;
        Ok(BundleOffer {
            main_bytes: main.content.len() as u64,
            max_bytes: crate::domain::share_crypto::MAX_PLAINTEXT as u64,
            docs: self.share_bundle_candidates(item_id)?,
        })
    }

    /// What a link of this item shows, with `members` (doc ids, in order) travelling with it. A member that can no
    /// longer be read (deleted, moved out of reach) is left out, and the numbers of the rest follow.
    pub(super) fn share_shown(
        &self,
        kind: ShareKind,
        item_id: &str,
        members: &[String],
    ) -> Result<Shown, AppError> {
        if kind == ShareKind::Note || members.is_empty() {
            let (title, markdown) = self.share_content(kind, item_id)?;
            let hash = share::fingerprint(&title, &markdown, &[]);
            return Ok(Shown {
                title,
                markdown,
                more: Vec::new(),
                hash,
            });
        }
        let main = self.docs_read(item_id)?;
        let mut docs = vec![(
            main.doc.id.clone(),
            main.doc.title,
            main.doc.path,
            main.content,
        )];
        for id in members {
            if let Ok(read) = self.docs_read(id) {
                docs.push((read.doc.id, read.doc.title, read.doc.path, read.content));
            }
        }
        // The raw text, as written: this is what "changed since shared" compares with.
        let raw: Vec<(&str, &str)> = docs[1..]
            .iter()
            .map(|(_, title, _, content)| (title.as_str(), content.as_str()))
            .collect();
        let hash = share::fingerprint(&docs[0].1, &docs[0].3, &raw);
        let positions: HashMap<&str, usize> = docs
            .iter()
            .enumerate()
            .map(|(position, doc)| (doc.2.as_str(), position))
            .collect();
        let rewritten = |path: &str, content: &str| {
            rewrite(content, path, |target| positions.get(target).copied())
        };
        let markdown = rewritten(&docs[0].2, &docs[0].3);
        let more = docs[1..]
            .iter()
            .map(|(id, title, path, content)| (id.clone(), title.clone(), rewritten(path, content)))
            .collect();
        Ok(Shown {
            title: docs[0].1.clone(),
            markdown,
            more,
            hash,
        })
    }

    /// Checks that the docs asked to travel with a doc are ones that can: found by its links, and only for a doc.
    /// Returns them in the order they were found, which fixes their numbers on the page.
    pub(super) fn share_members_for(
        &self,
        kind: ShareKind,
        item_id: &str,
        include: &[String],
    ) -> Result<Vec<String>, AppError> {
        use crate::domain::error::{Field, Reason};
        if include.is_empty() {
            return Ok(Vec::new());
        }
        if kind != ShareKind::Doc {
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        let wanted: HashSet<&str> = include.iter().map(String::as_str).collect();
        let candidates = self.share_bundle_candidates(item_id)?;
        let known: HashSet<&str> = candidates.iter().map(|c| c.doc_id.as_str()).collect();
        if wanted.iter().any(|id| !known.contains(id)) {
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        Ok(candidates
            .into_iter()
            .filter(|candidate| wanted.contains(candidate.doc_id.as_str()))
            .map(|candidate| candidate.doc_id)
            .collect())
    }
}
