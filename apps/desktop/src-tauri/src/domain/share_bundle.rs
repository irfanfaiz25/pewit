//! Sharing a doc together with the docs it links to (Phase 13D, D-090). Pure: finds the links to other docs in a
//! markdown text, works out which doc each one means, and rewrites the ones that are shared so the page can open
//! them. Nothing here reads a file or the database.
//!
//! A link is `[text](target)` where the target is a relative path to a `.md` file. Links inside code (fenced or
//! inline), images, addresses with a scheme (`https:`), absolute paths and paths that leave the docs folder are
//! never touched. A link to a doc that is not in the bundle stays as it is (the page shows it as plain text).

/// The most docs in one link, the first one included (D-081 Q5).
pub const MAX_DOCS: usize = 20;

/// The address a rewritten link gets, for the doc at `position` in the bundle (the main doc is 0). It is relative
/// and carries no secret: the page keeps the key in the fragment (the page adds it back when it shows the link).
pub fn bundle_href(position: usize) -> String {
    format!("?doc={position}")
}

/// One link found in a text: where its target is (byte range) and what it says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    pub start: usize,
    pub end: usize,
    pub target: String,
}

/// Every `[text](target)` link outside code, in the order they appear.
pub fn scan_links(markdown: &str) -> Vec<Link> {
    let mut links = Vec::new();
    let mut fence: Option<(u8, usize)> = None;
    let mut offset = 0;
    for line in markdown.split_inclusive('\n') {
        let at = offset;
        offset += line.len();
        let indent = line.bytes().take_while(|b| *b == b' ').count();
        let rest = &line.as_bytes()[indent.min(line.len())..];
        if indent <= 3
            && let Some((mark, width)) = fence_of(rest)
        {
            match fence {
                None => fence = Some((mark, width)),
                // A closing fence is the same mark, at least as long, with nothing after it.
                Some((open, open_width))
                    if mark == open
                        && width >= open_width
                        && rest[width..].iter().all(u8::is_ascii_whitespace) =>
                {
                    fence = None;
                }
                Some(_) => {}
            }
            continue;
        }
        if fence.is_none() {
            scan_line(line, at, &mut links);
        }
    }
    links
}

/// The mark (`` ` `` or `~`) and length of a fence opener or closer at the start of `rest`.
fn fence_of(rest: &[u8]) -> Option<(u8, usize)> {
    let mark = *rest.first()?;
    if mark != b'`' && mark != b'~' {
        return None;
    }
    let width = rest.iter().take_while(|b| **b == mark).count();
    (width >= 3).then_some((mark, width))
}

fn scan_line(line: &str, base: usize, links: &mut Vec<Link>) {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 2,
            b'`' => {
                // An inline code span: skip to the matching run of backticks (or the end of the line).
                let run = bytes[i..].iter().take_while(|b| **b == b'`').count();
                i += run;
                match find_run(bytes, i, run) {
                    Some(close) => i = close + run,
                    None => i = bytes.len(),
                }
            }
            b'!' if bytes.get(i + 1) == Some(&b'[') => {
                // An image: its text may hold links of its own, but the image itself is not a link.
                i = skip_link(bytes, i + 1).unwrap_or(i + 2);
            }
            b'[' => match parse_link(bytes, i) {
                Some((target, after)) => {
                    links.push(Link {
                        start: base + target.0,
                        end: base + target.1,
                        target: line[target.0..target.1].to_owned(),
                    });
                    i = after;
                }
                None => i += 1,
            },
            _ => i += 1,
        }
    }
}

/// Where the next run of exactly `run` backticks starts, from `from`.
fn find_run(bytes: &[u8], from: usize, run: usize) -> Option<usize> {
    let mut i = from;
    while i < bytes.len() {
        if bytes[i] == b'`' {
            let width = bytes[i..].iter().take_while(|b| **b == b'`').count();
            if width == run {
                return Some(i);
            }
            i += width;
        } else {
            i += 1;
        }
    }
    None
}

/// The end of the `]` that closes the `[` at `open`, skipping nested brackets and escapes.
fn close_bracket(bytes: &[u8], open: usize) -> Option<usize> {
    let mut depth = 0_u32;
    let mut i = open;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 1,
            b'[' => depth += 1,
            b']' => {
                depth -= 1;
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// Where a `[...](...)` that starts at `open` ends, or None when it is not a link.
fn skip_link(bytes: &[u8], open: usize) -> Option<usize> {
    let close = close_bracket(bytes, open)?;
    if bytes.get(close + 1) != Some(&b'(') {
        return None;
    }
    let (_, after) = parse_target(bytes, close + 2)?;
    Some(after)
}

/// A link at `open` (a `[`): the byte range of its target and where the whole link ends.
fn parse_link(bytes: &[u8], open: usize) -> Option<((usize, usize), usize)> {
    let close = close_bracket(bytes, open)?;
    if bytes.get(close + 1) != Some(&b'(') {
        return None;
    }
    parse_target(bytes, close + 2)
}

/// The target that starts at `from` (just after the `(`), and the index just after the closing `)`.
fn parse_target(bytes: &[u8], from: usize) -> Option<((usize, usize), usize)> {
    let mut i = from;
    while bytes.get(i).is_some_and(|b| *b == b' ' || *b == b'\t') {
        i += 1;
    }
    let (start, end);
    if bytes.get(i) == Some(&b'<') {
        start = i + 1;
        let mut j = start;
        while j < bytes.len() && bytes[j] != b'>' && bytes[j] != b'\n' {
            j += 1;
        }
        if bytes.get(j) != Some(&b'>') {
            return None;
        }
        end = j;
        i = j + 1;
    } else {
        start = i;
        let mut depth = 0_u32;
        while i < bytes.len() {
            match bytes[i] {
                b'\\' => i += 1,
                b'(' => depth += 1,
                b')' if depth == 0 => break,
                b')' => depth -= 1,
                b' ' | b'\t' | b'\n' => break,
                _ => {}
            }
            i += 1;
        }
        end = i;
    }
    // An optional title, then the closing parenthesis.
    while i < bytes.len() && bytes[i] != b')' && bytes[i] != b'\n' {
        i += 1;
    }
    (bytes.get(i) == Some(&b')') && end > start).then_some(((start, end), i + 1))
}

/// Which doc a link target means: a path under the docs folder (`Work/api.md`), or None when it is not a
/// relative link to a markdown file (an address, an absolute path, a path that leaves the docs folder, a
/// heading link). `from` is the path of the doc the link is in. A `#heading` or `?query` after the file is
/// dropped.
pub fn resolve(from: &str, target: &str) -> Option<String> {
    let target = target.split(['#', '?']).next().unwrap_or_default();
    if target.is_empty() || target.starts_with('/') || target.starts_with('\\') {
        return None;
    }
    let target = percent_decode(target)?;
    if target.contains('\\') || target.contains('\0') {
        return None;
    }
    // A scheme (`https:`, `mailto:`, `file:`) is an address, not a path.
    if let Some(colon) = target.find(':')
        && !target[..colon].contains('/')
    {
        return None;
    }
    if !target.to_ascii_lowercase().ends_with(".md") {
        return None;
    }
    let mut parts: Vec<&str> = from.split('/').collect();
    parts.pop(); // the file name of the doc the link is in
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// `markdown` with the target of every link that `position_of` knows (by the path it resolves to) replaced by
/// the bundle address of that doc. Other links are left exactly as they are.
pub fn rewrite(markdown: &str, from: &str, position_of: impl Fn(&str) -> Option<usize>) -> String {
    let mut out = String::with_capacity(markdown.len());
    let mut done = 0;
    for link in scan_links(markdown) {
        let Some(position) = resolve(from, &link.target).and_then(|path| position_of(&path)) else {
            continue;
        };
        out.push_str(&markdown[done..link.start]);
        out.push_str(&bundle_href(position));
        done = link.end;
    }
    out.push_str(&markdown[done..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn targets(markdown: &str) -> Vec<String> {
        scan_links(markdown)
            .into_iter()
            .map(|link| link.target)
            .collect()
    }

    #[test]
    fn finds_plain_links_with_titles_angle_brackets_and_nested_text() {
        let text = "See [API](api.md), [x *y*](<my doc.md> \"Title\") and [a [b]](sub/b.md#top).";
        assert_eq!(targets(text), ["api.md", "my doc.md", "sub/b.md#top"]);
    }

    #[test]
    fn ignores_code_images_and_things_that_are_not_links() {
        let text = "`[no](a.md)` and ``[no](b.md)``\n\
                    ```\n[no](c.md)\n```\n\
                    ~~~js\n[no](d.md)\n~~~\n\
                    ![image](e.md) [just text] (f.md) [empty]() [open](g.md\n\
                    \\[escaped](h.md)\n\
                    [yes](i.md)";
        assert_eq!(targets(text), ["i.md"]);
    }

    #[test]
    fn a_fence_is_closed_by_the_same_mark_and_is_not_confused_by_a_shorter_one() {
        let text = "````\n```\n[no](a.md)\n```\n[still no](b.md)\n````\n[yes](c.md)";
        assert_eq!(targets(text), ["c.md"]);
        // An unclosed fence runs to the end.
        assert_eq!(targets("```\n[no](a.md)"), Vec::<String>::new());
    }

    #[test]
    fn balanced_parentheses_in_a_target_are_kept() {
        assert_eq!(targets("[x](a_(1).md) [y](b.md)"), ["a_(1).md", "b.md"]);
    }

    #[test]
    fn a_target_resolves_against_the_doc_it_is_in() {
        assert_eq!(
            resolve("Work/plan.md", "api.md").as_deref(),
            Some("Work/api.md")
        );
        assert_eq!(
            resolve("Work/plan.md", "./api.md").as_deref(),
            Some("Work/api.md")
        );
        assert_eq!(
            resolve("Work/plan.md", "sub/x.md#top").as_deref(),
            Some("Work/sub/x.md")
        );
        assert_eq!(
            resolve("Work/plan.md", "../Home/x.md").as_deref(),
            Some("Home/x.md")
        );
        assert_eq!(
            resolve("Work/plan.md", "my%20doc.MD?x=1").as_deref(),
            Some("Work/my doc.MD")
        );
        assert_eq!(resolve("plan.md", "api.md").as_deref(), Some("api.md"));
    }

    #[test]
    fn what_is_not_a_relative_markdown_file_resolves_to_nothing() {
        for target in [
            "#heading",
            "",
            "https://example.com/a.md",
            "mailto:a@b.c",
            "file:///a.md",
            "/etc/a.md",
            "\\\\server\\a.md",
            "../../escape.md",
            "../escape.md",
            "image.png",
            "api",
            "a%zz.md",
            "a%00.md",
            "a\\b.md",
            "?doc=1",
        ] {
            assert_eq!(resolve("plan.md", target), None, "{target}");
        }
        // One level up from a folder is the docs folder itself; above that is outside it.
        assert_eq!(resolve("Work/plan.md", "../x.md").as_deref(), Some("x.md"));
        assert_eq!(resolve("Work/plan.md", "../../x.md"), None);
    }

    #[test]
    fn rewriting_changes_only_the_links_that_are_in_the_bundle() {
        let text = "[a](api.md) [b](other.md#x) [c](<api.md>) `[d](api.md)` [e](https://x/api.md)";
        let out = rewrite(text, "Work/plan.md", |path| match path {
            "Work/api.md" => Some(2),
            _ => None,
        });
        assert_eq!(
            out,
            "[a](?doc=2) [b](other.md#x) [c](<?doc=2>) `[d](api.md)` [e](https://x/api.md)"
        );
        // Nothing to rewrite: the text comes back unchanged.
        assert_eq!(rewrite(text, "Work/plan.md", |_| None), text);
    }

    #[test]
    fn rewriting_keeps_every_other_byte_including_non_ascii_text() {
        let text = "Café — [ré](api.md) ☕\n\ntail";
        assert_eq!(
            rewrite(text, "plan.md", |_| Some(1)),
            "Café — [ré](?doc=1) ☕\n\ntail"
        );
    }

    #[test]
    fn a_link_to_itself_or_a_cycle_resolves_like_any_other() {
        // The caller decides what is in the bundle; a doc linking to itself is just a path.
        assert_eq!(resolve("a.md", "a.md").as_deref(), Some("a.md"));
        assert_eq!(bundle_href(0), "?doc=0");
    }
}
