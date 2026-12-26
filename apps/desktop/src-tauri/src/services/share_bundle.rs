//! A link that carries a doc and the docs it links to (Phase 13D, D-090): finding those docs, and working out
//! exactly what a link shows, for every kind (a list's part is in `share_list.rs`). The rules of reading links are
//! in `domain/share_bundle.rs`; the sending is in `share.rs`.

use std::collections::{HashMap, HashSet};

use super::Services;
use super::share::{crypto_error, list_error};
use crate::domain::error::{AppError, Field, Reason};
use crate::domain::model::Doc;
use crate::domain::share::{self, BundleCandidate, BundleOffer, ShareKind};
use crate::domain::share_bundle::{MAX_DOCS, resolve, rewrite, scan_links};
use crate::domain::share_list::{ListItem, list_payload};

/// What a link shows, exactly as it is sent: a doc (alone or with the docs it links to), a note, or a list.
pub(super) struct Shown {
    /// The title of the first doc (for a note, made from its first line; for a list, the Space's name).
    pub title: String,
    /// The fingerprint of what the link shows, from the items as the author wrote them (for docs, not rewritten).
    pub hash: String,
    /// The members the link now has, in order: the docs that travel with a doc, or the todos of a list. One that
    /// can no longer be read has been left out.
    pub members: Vec<String>,
    pub body: Body,
}

pub(super) enum Body {
    /// A doc or note. `more` holds the docs that travel with it, in the order of their numbers on the page: title
    /// and text, with the links between them rewritten.
    Doc {
        markdown: String,
        more: Vec<(String, String)>,
    },
    /// A list of todos (13E).
    List(Vec<ListItem>),
}

impl Shown {
    /// The text that goes inside the encrypted blob: version 1 for one doc, 2 for several, 3 for a list. Over the
    /// size limit it is `Invalid { Body, TooLong }`, which `is_too_large` tells apart.
    pub fn payload(&self, kind: ShareKind, now_ms: i64) -> Result<Vec<u8>, AppError> {
        match &self.body {
            Body::Doc { markdown, more } => {
                let docs: Vec<share::PayloadDoc<'_>> = more
                    .iter()
                    .enumerate()
                    .map(|(index, (title, markdown))| share::PayloadDoc {
                        id: (index + 1).to_string(),
                        title,
                        markdown,
                    })
                    .collect();
                share::payload(kind, &self.title, markdown, now_ms, &docs).map_err(crypto_error)
            }
            Body::List(items) => list_payload(&self.title, items, now_ms).map_err(list_error),
        }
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
        if kind == ShareKind::Todos {
            return self.share_list_shown(item_id, members);
        }
        if kind.shows_findings() {
            // Findings are not one text: `share_findings.rs` makes and keeps their links.
            return Err(AppError::invalid(Field::Link, Reason::Invalid));
        }
        if kind == ShareKind::Note || members.is_empty() {
            let (title, markdown) = self.share_content(kind, item_id)?;
            let hash = share::fingerprint(&title, &markdown, &[]);
            return Ok(Shown {
                title,
                hash,
                members: Vec::new(),
                body: Body::Doc {
                    markdown,
                    more: Vec::new(),
                },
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
            .map(|(_, title, path, content)| (title.clone(), rewritten(path, content)))
            .collect();
        Ok(Shown {
            title: docs[0].1.clone(),
            hash,
            members: docs[1..].iter().map(|(id, ..)| id.clone()).collect(),
            body: Body::Doc { markdown, more },
        })
    }

    /// Checks the members asked for a new link: for a doc, the docs to travel with it, which must be found by its
    /// links (returned in the order they were found, which fixes their numbers on the page); for a list, its todos
    /// (`share_list_members`). A note takes none.
    pub(super) fn share_members_for(
        &self,
        kind: ShareKind,
        item_id: &str,
        include: &[String],
    ) -> Result<Vec<String>, AppError> {
        if kind == ShareKind::Todos {
            return self.share_list_members(item_id, include);
        }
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
