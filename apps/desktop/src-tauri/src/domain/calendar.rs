//! "Next up" (17E, D-121): which calendar events the island shows, and which link its Join button may open.
//!
//! Pure: the native side reads the events (`native/calendar.rs`) and hands them over as [`RawEvent`]; this
//! decides what is shown. Event text lives in memory only, for the length of one call. Nothing here
//! touches the disk or the network.

use serde::Serialize;
use ts_rs::TS;

use crate::domain::prayer::meeting::MeetingPrayer;

/// Events that start within this long from now are "next up".
pub const HORIZON_MS: i64 = 12 * 60 * 60 * 1000;
/// The most events the card shows.
pub const MAX_EVENTS: usize = 3;
/// A title is cut to this many characters (an event title can be anything).
const TITLE_MAX: usize = 120;
/// A link longer than this is never opened.
const URL_MAX: usize = 2048;

/// Video-call hosts a Join button may open. A host matches itself and its subdomains, nothing else.
const CALL_HOSTS: &[&str] = &[
    "zoom.us",
    "zoom.com",
    "zoomgov.com",
    "meet.google.com",
    "teams.microsoft.com",
    "teams.live.com",
    "webex.com",
    "whereby.com",
    "meet.jit.si",
    "gotomeet.me",
    "gotomeeting.com",
    "around.co",
    "chime.aws",
];

/// What the native side read of one event occurrence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawEvent {
    /// Stable for this occurrence of a repeating event (identifier plus start).
    pub id: String,
    pub title: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub all_day: bool,
    /// Cancelled, or declined by the person.
    pub off: bool,
    /// The event's URL, location and notes: where a meeting link may be.
    pub texts: Vec<String>,
}

/// One row of the card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    #[ts(type = "number")]
    pub start_ms: i64,
    #[ts(type = "number")]
    pub end_ms: i64,
    /// A meeting link of a known video-call host was found: the Join button shows.
    pub can_join: bool,
    /// The chosen prayers that begin while it is on (D-178).
    pub prayers: Vec<MeetingPrayer>,
}

/// The first `https` link in `texts` whose host is a known video-call host.
pub fn join_link(texts: &[String]) -> Option<String> {
    texts.iter().find_map(|text| find_call_link(text))
}

fn find_call_link(text: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    while let Some(at) = lower[from..].find("https://") {
        let start = from + at;
        // Cut at whitespace and the characters that end a link inside text or markup.
        let end = text[start..]
            .find(|c: char| {
                c.is_whitespace()
                    || c.is_control()
                    || matches!(c, '"' | '\'' | '<' | '>' | '`' | '\\')
            })
            .map_or(text.len(), |n| start + n);
        let candidate = text[start..end].trim_end_matches(['.', ',', ';', ')', ']', '}']);
        if let Some(url) = accept(candidate) {
            return Some(url);
        }
        from = start + "https://".len();
    }
    None
}

/// The link if it is plain `https`, short, has no user info and a known host.
fn accept(url: &str) -> Option<String> {
    if url.len() > URL_MAX || !url.is_ascii() {
        return None;
    }
    let rest = url.get("https://".len()..)?;
    let authority = rest.split(['/', '?', '#']).next()?;
    if authority.is_empty() || authority.contains('@') || authority.contains(':') {
        return None;
    }
    let host = authority.to_ascii_lowercase();
    let known = CALL_HOSTS
        .iter()
        .any(|known| host == *known || host.ends_with(&format!(".{known}")));
    known.then(|| url.to_string())
}

/// The events to show: timed ones that are on now or start within [`HORIZON_MS`], soonest first, at most
/// [`MAX_EVENTS`]. All-day events (birthdays, holidays) are left out: they are not "next up".
/// `prayers_in` says which prayers fall in one.
pub fn next_up(
    raw: &[RawEvent],
    now_ms: i64,
    prayers_in: impl Fn(&RawEvent) -> Vec<MeetingPrayer>,
) -> Vec<CalendarEvent> {
    let mut kept: Vec<&RawEvent> = raw
        .iter()
        .filter(|event| {
            !event.all_day
                && event.end_ms > now_ms
                && event.start_ms < now_ms.saturating_add(HORIZON_MS)
        })
        .collect();
    kept.sort_by(|a, b| (a.start_ms, &a.id).cmp(&(b.start_ms, &b.id)));
    kept.into_iter()
        .take(MAX_EVENTS)
        .map(|event| CalendarEvent {
            id: event.id.clone(),
            title: event.title.trim().chars().take(TITLE_MAX).collect(),
            start_ms: event.start_ms,
            end_ms: event.end_ms,
            can_join: join_link(&event.texts).is_some(),
            prayers: prayers_in(event),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_000_000_000_000;
    const MIN: i64 = 60_000;

    fn event(id: &str, start: i64, end: i64) -> RawEvent {
        RawEvent {
            id: id.into(),
            title: id.into(),
            start_ms: start,
            end_ms: end,
            all_day: false,
            off: false,
            texts: vec![],
        }
    }

    fn next_up(raw: &[RawEvent], now_ms: i64) -> Vec<CalendarEvent> {
        super::next_up(raw, now_ms, |_| Vec::new())
    }

    fn texts(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn finds_known_call_links() {
        for url in [
            "https://zoom.us/j/123?pwd=abc",
            "https://us02web.zoom.us/j/123",
            "https://meet.google.com/abc-defg-hij",
            "https://teams.microsoft.com/l/meetup-join/xyz",
            "https://acme.webex.com/meet/ann",
        ] {
            assert_eq!(
                join_link(&texts(&[&format!("Join: {url} thanks")])),
                Some(url.into())
            );
        }
    }

    #[test]
    fn trailing_punctuation_and_markup_are_cut() {
        assert_eq!(
            join_link(&texts(&["(https://meet.google.com/abc-defg-hij)."])).as_deref(),
            Some("https://meet.google.com/abc-defg-hij")
        );
        assert_eq!(
            join_link(&texts(&["<a href=\"https://zoom.us/j/1\">here</a>"])).as_deref(),
            Some("https://zoom.us/j/1")
        );
    }

    #[test]
    fn refuses_what_is_not_a_known_https_call_link() {
        for bad in [
            "http://zoom.us/j/1",
            "https://evil.example/zoom.us/j/1",
            "https://zoom.us.evil.example/j/1",
            "https://notzoom.us/j/1",
            "https://zoom.us@evil.example/j/1",
            "https://user:pw@zoom.us/j/1",
            "https://zoom.us:8443/j/1",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://",
            "zoom.us/j/1",
        ] {
            assert_eq!(join_link(&texts(&[bad])), None, "{bad}");
        }
    }

    #[test]
    fn skips_an_unknown_link_and_uses_a_later_known_one() {
        let found = join_link(&texts(&[
            "docs https://example.com/agenda and call https://zoom.us/j/9",
        ]));
        assert_eq!(found.as_deref(), Some("https://zoom.us/j/9"));
    }

    #[test]
    fn refuses_a_very_long_or_non_ascii_link() {
        let long = format!("https://zoom.us/j/{}", "a".repeat(URL_MAX));
        assert_eq!(join_link(&texts(&[&long])), None);
        assert_eq!(join_link(&texts(&["https://zoom.us/j/é"])), None);
    }

    #[test]
    fn keeps_on_now_and_soon_in_order_and_drops_the_rest() {
        let raw = vec![
            event("later", NOW + 3 * 60 * MIN, NOW + 4 * 60 * MIN),
            event("on-now", NOW - 10 * MIN, NOW + 20 * MIN),
            event("over", NOW - 60 * MIN, NOW - MIN),
            event("far", NOW + 13 * 60 * MIN, NOW + 14 * 60 * MIN),
            event("soon", NOW + 5 * MIN, NOW + 35 * MIN),
        ];
        let ids: Vec<String> = next_up(&raw, NOW).into_iter().map(|e| e.id).collect();
        assert_eq!(ids, ["on-now", "soon", "later"]);
    }

    #[test]
    fn all_day_events_are_left_out_and_the_list_is_cut() {
        let mut all_day = event("holiday", NOW - MIN, NOW + 60 * MIN);
        all_day.all_day = true;
        let mut raw = vec![all_day];
        for n in 0..5 {
            raw.push(event(&format!("e{n}"), NOW + (n + 1) * MIN, NOW + 60 * MIN));
        }
        let list = next_up(&raw, NOW);
        assert_eq!(list.len(), MAX_EVENTS);
        assert!(list.iter().all(|e| e.id != "holiday"));
    }

    #[test]
    fn same_start_orders_by_id_and_title_is_cut() {
        let mut a = event("b", NOW + MIN, NOW + 2 * MIN);
        a.title = format!("  {}  ", "x".repeat(300));
        let b = event("a", NOW + MIN, NOW + 2 * MIN);
        let list = next_up(&[a, b], NOW);
        assert_eq!(list[0].id, "a");
        assert_eq!(list[1].title.chars().count(), TITLE_MAX);
    }

    #[test]
    fn can_join_follows_the_link() {
        let mut with = event("with", NOW + MIN, NOW + 2 * MIN);
        with.texts = texts(&["https://zoom.us/j/1"]);
        let without = event("without", NOW + 2 * MIN, NOW + 3 * MIN);
        let list = next_up(&[with, without], NOW);
        assert_eq!((list[0].can_join, list[1].can_join), (true, false));
    }
}
