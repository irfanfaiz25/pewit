//! What plays on this Mac, as the music module needs it (18E, D-142, D-143). Pure: it turns the lines of the Now
//! Playing helper into one track, keeps the position right between two lines, tidies titles, and decides when a new
//! track is worth a message and when a helper that keeps dying is given up. Processes live in `native/music.rs`.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

use super::island::one_line;

/// Longest title, artist or album kept, in characters.
const TEXT_MAX: usize = 200;
/// Longest artwork kept, as base64 (about 9 MB of image). A bigger one is left out, the track still shows.
pub const ART_MAX: usize = 12 * 1024 * 1024;
/// Longest line read from the helper: an artwork at its limit and room for the rest.
pub const LINE_MAX: u64 = 16 * 1024 * 1024;
/// Media shorter than this (a notification sound, a clip that starts by itself) gets no message.
const ANNOUNCE_MIN_MS: i64 = 30_000;
/// A track already playing when the reader starts is not news.
const ANNOUNCE_QUIET_MS: i64 = 3_000;
/// A helper that ran this long was healthy: its earlier failures are forgotten.
pub const HEALTHY: Duration = Duration::from_secs(60);

/// The look of the music module (D-143).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MusicStyle {
    /// A line of light around the island is the position; colours come from the album.
    #[default]
    Aura,
    /// A poster in the album's colour with the album as a peeling sticker.
    Sticker,
    /// Two cassette reels: the left one thins and the right one fills as the track plays.
    Tape,
}

/// What the person chose. Off by default (rule 1 of D-103: nothing is read until it is turned on).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct MusicPrefs {
    pub enabled: bool,
    pub style: MusicStyle,
    /// A short message in the island when a new track starts.
    pub announce: bool,
}

impl Default for MusicPrefs {
    fn default() -> Self {
        Self {
            enabled: false,
            style: MusicStyle::default(),
            announce: true,
        }
    }
}

impl MusicPrefs {
    /// Reads a stored value; anything missing or broken is the default (off).
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default()
    }
}

/// How the reader is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MusicStatus {
    #[default]
    Off,
    /// Turned on, not listening yet (also between two tries).
    Starting,
    On,
    /// This Mac does not let Pewit read what plays (macOS changed, or the helper keeps failing).
    Unavailable,
}

/// The track of the system's current player.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Track {
    /// The same while the same thing plays; not kept anywhere.
    pub id: String,
    pub title: String,
    /// Empty when the player does not say.
    pub artist: String,
    pub album: String,
    /// The app that plays ("Music", "Dia"); a browser is named, not the site in it. Empty when unknown.
    pub source: String,
    /// Null for a live stream or a player that does not say.
    #[ts(type = "number | null")]
    pub duration_ms: Option<i64>,
    /// Where the track was at `at_ms` (epoch); the page counts on from there at `rate`.
    #[ts(type = "number")]
    pub position_ms: i64,
    #[ts(type = "number")]
    pub at_ms: i64,
    pub rate: f64,
    pub playing: bool,
    /// Names the artwork, for `music_art`; null without one. Sent apart, as it is large and rarely changes.
    pub art_id: Option<String>,
    pub can_play_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MusicState {
    pub prefs: MusicPrefs,
    pub status: MusicStatus,
    pub track: Option<Track>,
}

/// What a button asks of the player.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "do", rename_all = "snake_case")]
#[ts(export)]
pub enum MusicAction {
    PlayPause,
    Next,
    Previous,
    Seek {
        #[ts(type = "number")]
        ms: i64,
    },
}

/// MediaRemote's command numbers.
mod command {
    pub const PLAY: i64 = 0;
    pub const PAUSE: i64 = 1;
    pub const TOGGLE: i64 = 2;
    pub const NEXT: i64 = 4;
    pub const PREVIOUS: i64 = 5;
    pub const SEEK: i64 = 24;
}

/// Where the track was at a moment, and how fast it moves.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Anchor {
    position_ms: i64,
    at_ms: i64,
    rate: f64,
}

impl Anchor {
    fn position(self, now_ms: i64) -> i64 {
        // A time stamp from the future (a clock that was set back) does not move the track backwards.
        let passed = now_ms.saturating_sub(self.at_ms).max(0);
        #[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
        let moved = (passed as f64 * self.rate) as i64;
        self.position_ms.saturating_add(moved)
    }
}

/// The helper's stream, folded into the state it describes. A line carries either everything (`diff: false`) or only
/// the keys that changed, where `null` means the key is gone.
#[derive(Debug, Default)]
pub struct Feed {
    fields: Map<String, Value>,
    anchor: Anchor,
}

impl Feed {
    /// Takes one line. `false` when it is not a line of the stream (it is skipped).
    pub fn apply(&mut self, line: &str, now_ms: i64) -> bool {
        #[derive(Deserialize)]
        struct Line {
            #[serde(default)]
            diff: bool,
            payload: Option<Map<String, Value>>,
        }
        let Ok(line) = serde_json::from_str::<Line>(line) else {
            return false;
        };
        let payload = line.payload.unwrap_or_default();
        let was_playing = self.playing();
        let moved = !line.diff
            || ["elapsedTimeMicros", "timestampEpochMicros", "playbackRate"]
                .iter()
                .any(|key| payload.contains_key(*key));
        if line.diff {
            for (key, value) in payload {
                if value.is_null() {
                    self.fields.remove(&key);
                } else {
                    self.fields.insert(key, value);
                }
            }
        } else {
            self.fields = payload;
            self.fields.retain(|_, value| !value.is_null());
        }
        if moved {
            self.anchor = self.reported_anchor(now_ms);
        } else if was_playing != self.playing() {
            // Some players say "paused" or "playing" without a new time stamp. Counting from the old one would jump
            // by the length of the pause, so the count starts again from where it was.
            self.anchor = Anchor {
                position_ms: self.anchor.position(now_ms),
                at_ms: now_ms,
                rate: self.rate(),
            };
        }
        true
    }

    /// The player took a seek: say so at once, as not every player reports it.
    pub fn seeked(&mut self, position_ms: i64, now_ms: i64) {
        self.anchor = Anchor {
            position_ms,
            at_ms: now_ms,
            rate: self.rate(),
        };
    }

    fn text(&self, key: &str) -> String {
        one_line(
            self.fields
                .get(key)
                .and_then(Value::as_str)
                .unwrap_or_default(),
            TEXT_MAX,
        )
    }

    fn millis(&self, key: &str) -> Option<i64> {
        let micros = self.fields.get(key)?.as_f64()?;
        #[allow(clippy::cast_possible_truncation)]
        let ms = (micros / 1_000.0) as i64; // saturates, and NaN is 0
        Some(ms)
    }

    fn playing(&self) -> bool {
        self.fields.get("playing").and_then(Value::as_bool) == Some(true)
    }

    fn rate(&self) -> f64 {
        if !self.playing() {
            return 0.0;
        }
        self.fields
            .get("playbackRate")
            .and_then(Value::as_f64)
            .filter(|rate| rate.is_finite())
            .map_or(1.0, |rate| rate.clamp(0.0, 16.0))
    }

    fn reported_anchor(&self, now_ms: i64) -> Anchor {
        Anchor {
            position_ms: self.millis("elapsedTimeMicros").unwrap_or(0).max(0),
            at_ms: self
                .millis("timestampEpochMicros")
                .filter(|at| *at > 0)
                .unwrap_or(now_ms),
            rate: self.rate(),
        }
    }

    /// The id of the app to name: the browser itself rather than the helper process that plays for it.
    pub fn source_id(&self) -> Option<&str> {
        ["parentApplicationBundleIdentifier", "bundleIdentifier"]
            .iter()
            .find_map(|key| self.fields.get(*key)?.as_str())
            .filter(|id| !id.is_empty())
    }

    /// Whether the player takes `id`. A player that lists nothing is given the benefit of the doubt.
    fn takes(&self, id: i64) -> bool {
        match self
            .fields
            .get("supportedCommands")
            .and_then(Value::as_array)
        {
            Some(list) if !list.is_empty() => list.iter().any(|item| {
                item.get("id").and_then(Value::as_i64) == Some(id)
                    && item.get("enabled").and_then(Value::as_bool) != Some(false)
            }),
            _ => true,
        }
    }

    /// The track, or none when nothing with a title is there. `source` is the app's name.
    pub fn track(&self, source: &str, now_ms: i64) -> Option<Track> {
        let title = clean_title(&self.text("title"));
        if title.is_empty() {
            return None;
        }
        let artist = clean_artist(&self.text("artist"));
        let album = self.text("album");
        let duration_ms = self.millis("durationMicros").filter(|ms| *ms > 0);
        let limit = duration_ms.unwrap_or(i64::MAX);
        let id = hashed(&[
            self.source_id().unwrap_or_default(),
            &title,
            &artist,
            &album,
        ]);
        Some(Track {
            art_id: self
                .art()
                .map(|(_, data)| format!("{id}-{}", hashed(&[data]))),
            id,
            title,
            artist,
            album,
            source: source.to_owned(),
            duration_ms,
            // Moved up to now, so a page that has to clamp or draws once is right too.
            position_ms: self.anchor.position(now_ms).clamp(0, limit),
            at_ms: now_ms,
            rate: self.rate(),
            playing: self.playing(),
            can_play_pause: self.takes(command::TOGGLE)
                || self.takes(command::PLAY)
                || self.takes(command::PAUSE),
            can_next: self.takes(command::NEXT),
            can_previous: self.takes(command::PREVIOUS),
            can_seek: duration_ms.is_some() && self.takes(command::SEEK),
        })
    }

    /// The artwork as (type, base64), when it is an image a page can draw.
    fn art(&self) -> Option<(&'static str, &str)> {
        let data = self.fields.get("artworkData")?.as_str()?;
        if data.is_empty() || data.len() > ART_MAX || !data.bytes().all(is_base64) {
            return None;
        }
        Some((image_type(data)?, data))
    }

    /// The artwork as a `data:` address.
    pub fn art_url(&self) -> Option<String> {
        self.art()
            .map(|(kind, data)| format!("data:{kind};base64,{data}"))
    }

    /// The number to send for `action`, or none when the player does not take it.
    pub fn command(&self, action: MusicAction) -> Option<i64> {
        let id = match action {
            MusicAction::PlayPause if self.takes(command::TOGGLE) => command::TOGGLE,
            MusicAction::PlayPause if self.playing() => command::PAUSE,
            MusicAction::PlayPause => command::PLAY,
            MusicAction::Next => command::NEXT,
            MusicAction::Previous => command::PREVIOUS,
            MusicAction::Seek { .. } => command::SEEK,
        };
        self.takes(id).then_some(id)
    }

    /// Where a seek to `ms` really goes: inside the track.
    pub fn seek_target(&self, ms: i64) -> i64 {
        let end = self
            .millis("durationMicros")
            .filter(|ms| *ms > 0)
            .unwrap_or(i64::MAX);
        ms.clamp(0, end)
    }
}

const fn is_base64(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'=')
}

/// The kind of image, read from its first bytes: what the player says is not always true. Only pictures (no SVG).
fn image_type(base64: &str) -> Option<&'static str> {
    const KINDS: [(&str, &str); 7] = [
        ("/9j/", "image/jpeg"),
        ("iVBORw0KGgo", "image/png"),
        ("R0lGOD", "image/gif"),
        ("UklGR", "image/webp"),
        ("SUkq", "image/tiff"),
        ("TU0AK", "image/tiff"),
        ("Qk", "image/bmp"),
    ];
    KINDS
        .iter()
        .find(|(start, _)| base64.starts_with(start))
        .map(|(_, kind)| *kind)
}

fn hashed(parts: &[&str]) -> String {
    let mut hasher = DefaultHasher::new();
    parts.hash(&mut hasher);
    format!("{:x}", hasher.finish())
}

/// Words that say what kind of upload a video is, not what the song is called.
const UPLOAD_WORDS: [&str; 15] = [
    "official",
    "video",
    "audio",
    "lyric",
    "lyrics",
    "lirik",
    "visualizer",
    "visualiser",
    "clip",
    "mv",
    "m/v",
    "hd",
    "hq",
    "4k",
    "uhd",
];

/// The title without "(Official Music Video)" and the like. A title that would be empty is kept as it is.
pub fn clean_title(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut rest = title;
    while let Some(start) = rest.find(['(', '[']) {
        let close = if rest[start..].starts_with('(') {
            ')'
        } else {
            ']'
        };
        let Some(length) = rest[start..].find(close) else {
            break;
        };
        let end = start + length + close.len_utf8();
        let is_upload_note = rest[start + 1..start + length]
            .to_lowercase()
            .split(|c: char| !(c.is_alphanumeric() || c == '/'))
            .any(|word| UPLOAD_WORDS.contains(&word));
        out.push_str(&rest[..if is_upload_note { start } else { end }]);
        rest = &rest[end..];
    }
    out.push_str(rest);
    let cleaned = one_line(&out, TEXT_MAX);
    if cleaned.is_empty() {
        title.to_owned()
    } else {
        cleaned
    }
}

/// The artist without what YouTube adds to a channel's name.
fn clean_artist(artist: &str) -> String {
    let name = artist
        .strip_suffix(" - Topic")
        .or_else(|| artist.strip_suffix("VEVO"))
        .unwrap_or(artist)
        .trim();
    if name.is_empty() { artist } else { name }.to_owned()
}

/// Which track was last said in the island, so each is said once.
#[derive(Debug, Default)]
pub struct Announcer {
    started_ms: i64,
    said: Option<String>,
}

impl Announcer {
    /// The reader (re)started at `now_ms`.
    pub fn restart(&mut self, now_ms: i64) {
        self.started_ms = now_ms;
    }

    /// Whether `track` deserves a message now. Asked a moment after a change, so a player that sends the title before
    /// the artist, or a person who skips quickly, gives one message.
    pub fn wants(&mut self, track: &Track, now_ms: i64) -> bool {
        if !track.playing || self.said.as_deref() == Some(&track.id) {
            return false;
        }
        self.said = Some(track.id.clone());
        now_ms.saturating_sub(self.started_ms) >= ANNOUNCE_QUIET_MS
            && track.duration_ms.is_none_or(|ms| ms >= ANNOUNCE_MIN_MS)
    }
}

/// How long to wait before the helper is started again after `failures` in a row; none when it is given up.
pub fn retry_after(failures: u32) -> Option<Duration> {
    const WAITS: [u64; 5] = [1, 3, 10, 30, 60];
    let index = usize::try_from(failures.saturating_sub(1)).ok()?;
    WAITS.get(index).map(|secs| Duration::from_secs(*secs))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOW: i64 = 1_800_000_000_000;

    fn line(diff: bool, payload: Value) -> String {
        json!({"type": "data", "diff": diff, "payload": payload}).to_string()
    }

    fn song() -> Value {
        json!({
            "title": "Senja di Beranda", "artist": "Langit Kemarau", "album": "Pulang",
            "durationMicros": 200_000_000_i64, "elapsedTimeMicros": 10_000_000_i64,
            "timestampEpochMicros": NOW * 1000, "playbackRate": 1, "playing": true,
            "bundleIdentifier": "com.apple.Music",
            "artworkData": "/9j/AAAA", "artworkMimeType": "image/jpeg",
        })
    }

    fn feed(payload: Value) -> Feed {
        let mut feed = Feed::default();
        assert!(feed.apply(&line(false, payload), NOW));
        feed
    }

    fn with(key: &str, value: Value) -> Value {
        let mut song = song();
        song[key] = value;
        song
    }

    #[test]
    fn a_full_line_becomes_a_track_that_counts_on() {
        let track = feed(song()).track("Music", NOW + 5_000).unwrap();
        assert_eq!(
            (track.title.as_str(), track.artist.as_str()),
            ("Senja di Beranda", "Langit Kemarau")
        );
        assert_eq!(track.source, "Music");
        assert_eq!(track.duration_ms, Some(200_000));
        assert_eq!((track.position_ms, track.at_ms), (15_000, NOW + 5_000));
        assert!(track.playing && track.can_seek && track.can_next && track.art_id.is_some());
    }

    #[test]
    fn a_diff_changes_only_its_keys_and_null_removes_one() {
        let mut feed = feed(song());
        assert!(feed.apply(
            &line(true, json!({"artist": null, "album": "Lain"})),
            NOW + 1_000
        ));
        let track = feed.track("", NOW + 1_000).unwrap();
        assert_eq!((track.artist.as_str(), track.album.as_str()), ("", "Lain"));
        // The clock of the track is untouched.
        assert_eq!(track.position_ms, 11_000);
    }

    #[test]
    fn nothing_playing_is_no_track() {
        let mut feed = feed(song());
        assert!(feed.apply(&line(false, json!({})), NOW));
        assert_eq!(feed.track("", NOW), None);
        assert!(feed.apply(r#"{"type":"data","diff":false,"payload":null}"#, NOW));
        assert_eq!(feed.track("", NOW), None);
        // A player without a title has nothing to show either.
        assert_eq!(super::Feed::default().track("", NOW), None);
    }

    #[test]
    fn a_broken_line_is_skipped_and_changes_nothing() {
        let mut feed = feed(song());
        for broken in ["", "oops", "[1,2]", "{\"payload\": 3}", "{\"type\":"] {
            assert!(!feed.apply(broken, NOW), "{broken}");
        }
        assert!(feed.track("", NOW).is_some());
    }

    #[test]
    fn values_of_the_wrong_kind_do_not_break_the_track() {
        let track = feed(json!({
            "title": "X", "artist": 4, "durationMicros": "long", "elapsedTimeMicros": [],
            "playbackRate": "fast", "playing": "yes", "supportedCommands": {}, "artworkData": 9,
        }))
        .track("", NOW)
        .unwrap();
        assert_eq!((track.duration_ms, track.position_ms), (None, 0));
        assert!(!track.playing && !track.can_seek && track.art_id.is_none());
    }

    #[test]
    fn a_pause_without_a_new_time_stamp_holds_the_place_and_a_resume_goes_on_from_it() {
        let mut feed = feed(song());
        feed.apply(&line(true, json!({"playing": false})), NOW + 20_000);
        assert_eq!(feed.track("", NOW + 20_000).unwrap().position_ms, 30_000);
        // Paused for a minute: still there.
        assert_eq!(feed.track("", NOW + 80_000).unwrap().position_ms, 30_000);
        feed.apply(&line(true, json!({"playing": true})), NOW + 80_000);
        assert_eq!(feed.track("", NOW + 85_000).unwrap().position_ms, 35_000);
    }

    #[test]
    fn the_position_stays_inside_the_track_after_a_long_sleep_or_a_clock_set_back() {
        let feed = feed(song());
        let hours = 6 * 3_600_000;
        assert_eq!(feed.track("", NOW + hours).unwrap().position_ms, 200_000);
        assert_eq!(feed.track("", NOW - hours).unwrap().position_ms, 10_000);
    }

    #[test]
    fn speed_counts_and_buffering_stands_still() {
        let fast = feed(with("playbackRate", json!(2)));
        assert_eq!(fast.track("", NOW + 5_000).unwrap().position_ms, 20_000);
        let buffering = feed(with("playbackRate", json!(0)));
        assert_eq!(
            buffering.track("", NOW + 5_000).unwrap().position_ms,
            10_000
        );
        let mut silent = song();
        silent.as_object_mut().unwrap().remove("playbackRate");
        assert_eq!(
            feed(silent).track("", NOW + 5_000).unwrap().position_ms,
            15_000
        );
    }

    #[test]
    fn a_live_stream_has_no_length_and_cannot_be_moved() {
        for length in [json!(0), json!(null), json!(-5)] {
            let feed = feed(with("durationMicros", length));
            let track = feed.track("", NOW + 9_000_000).unwrap();
            assert_eq!(track.duration_ms, None);
            assert!(!track.can_seek);
            assert_eq!(track.position_ms, 9_010_000);
        }
    }

    #[test]
    fn a_time_stamp_that_is_missing_counts_from_when_the_line_came() {
        let feed = feed(with("timestampEpochMicros", json!(null)));
        assert_eq!(feed.track("", NOW + 1_000).unwrap().position_ms, 11_000);
    }

    #[test]
    fn a_seek_moves_at_once_and_stays_inside_the_track() {
        let mut feed = feed(song());
        assert_eq!(feed.seek_target(-4), 0);
        assert_eq!(feed.seek_target(i64::MAX), 200_000);
        feed.seeked(90_000, NOW + 1_000);
        assert_eq!(feed.track("", NOW + 2_000).unwrap().position_ms, 91_000);
    }

    #[test]
    fn buttons_follow_what_the_player_takes() {
        let feed = feed(with(
            "supportedCommands",
            json!([{"id": 0, "enabled": true}, {"id": 1, "enabled": true}, {"id": 4, "enabled": false}, {"id": 5}]),
        ));
        let track = feed.track("", NOW).unwrap();
        assert!(track.can_play_pause && track.can_previous);
        assert!(!track.can_next && !track.can_seek);
        // No toggle: pause while it plays.
        assert_eq!(feed.command(MusicAction::PlayPause), Some(command::PAUSE));
        assert_eq!(feed.command(MusicAction::Next), None);
        assert_eq!(feed.command(MusicAction::Seek { ms: 1 }), None);
        assert_eq!(super::Feed::default().command(MusicAction::Next), Some(4));
    }

    #[test]
    fn a_browser_is_named_by_its_own_app() {
        let feed = feed(json!({
            "title": "X", "bundleIdentifier": "com.apple.WebKit.GPU",
            "parentApplicationBundleIdentifier": "com.apple.Safari",
        }));
        assert_eq!(feed.source_id(), Some("com.apple.Safari"));
    }

    #[test]
    fn artwork_is_named_by_its_bytes_and_only_pictures_pass() {
        let jpeg = feed(with("artworkMimeType", json!("text/html")));
        assert_eq!(
            jpeg.art_url().as_deref(),
            Some("data:image/jpeg;base64,/9j/AAAA")
        );
        for bad in [
            json!(""),
            json!("PHN2Zz4="),
            json!("/9j/\" onerror=x"),
            json!("/".to_owned() + &"9j/A".repeat(ART_MAX / 4)),
        ] {
            let feed = feed(with("artworkData", bad));
            assert_eq!(feed.art_url(), None);
            assert_eq!(feed.track("", NOW).unwrap().art_id, None);
        }
        // Better artwork for the same track has a new name, the track does not.
        let (first, second) = (
            jpeg.track("", NOW).unwrap(),
            feed(with("artworkData", json!("/9j/BBBB")))
                .track("", NOW)
                .unwrap(),
        );
        assert_eq!(first.id, second.id);
        assert_ne!(first.art_id, second.art_id);
    }

    #[test]
    fn titles_lose_the_upload_notes_and_nothing_else() {
        for (from, to) in [
            (
                "Kita Pernah Sejauh Itu (Official Music Video)",
                "Kita Pernah Sejauh Itu",
            ),
            ("Lagu [Official Audio] [4K]", "Lagu"),
            ("Lagu (Lirik) feat. Sari", "Lagu feat. Sari"),
            ("Lagu (M/V)", "Lagu"),
            ("Heroes (2017 Remaster)", "Heroes (2017 Remaster)"),
            ("Lagu (feat. Audiosong)", "Lagu (feat. Audiosong)"),
            ("Video Killed the Radio Star", "Video Killed the Radio Star"),
            ("(Official Video)", "(Official Video)"),
            ("Belum (selesai", "Belum (selesai"),
            ("夜に駆ける（Official）", "夜に駆ける（Official）"),
            ("", ""),
        ] {
            assert_eq!(clean_title(from), to, "{from}");
        }
        assert_eq!(clean_artist("Sari - Topic"), "Sari");
        assert_eq!(clean_artist("AdeleVEVO"), "Adele");
        assert_eq!(clean_artist("VEVO"), "VEVO");
    }

    #[test]
    fn a_very_long_title_is_cut() {
        let track = feed(with("title", json!("a ".repeat(5_000))))
            .track("", NOW)
            .unwrap();
        assert!(track.title.chars().count() <= TEXT_MAX);
    }

    #[test]
    fn each_track_is_announced_once_and_not_what_already_played() {
        let mut announcer = Announcer::default();
        announcer.restart(NOW);
        let first = feed(song()).track("", NOW).unwrap();
        assert!(!announcer.wants(&first, NOW + 1_000));
        assert!(!announcer.wants(&first, NOW + 60_000));
        let mut second = Track {
            id: "b".into(),
            playing: false,
            ..first.clone()
        };
        // Chosen but paused: it is said when it plays.
        assert!(!announcer.wants(&second, NOW + 60_000));
        second.playing = true;
        assert!(announcer.wants(&second, NOW + 61_000));
        assert!(!announcer.wants(&second, NOW + 62_000));
        assert!(announcer.wants(&first, NOW + 63_000));
        // A short clip is not a song; a live stream is.
        let clip = Track {
            id: "c".into(),
            duration_ms: Some(4_000),
            ..first.clone()
        };
        assert!(!announcer.wants(&clip, NOW + 64_000));
        let live = Track {
            id: "d".into(),
            duration_ms: None,
            ..first
        };
        assert!(announcer.wants(&live, NOW + 65_000));
    }

    #[test]
    fn a_failing_helper_is_tried_a_few_times_with_longer_waits_and_then_given_up() {
        let waits: Vec<_> = (1..=5).map_while(retry_after).collect();
        assert_eq!(waits.len(), 5);
        assert!(waits.windows(2).all(|pair| pair[0] < pair[1]));
        assert_eq!(retry_after(6), None);
    }

    #[test]
    fn preferences_are_off_with_aura_until_changed_and_survive_junk() {
        for stored in [None, Some("oops"), Some("{\"style\":\"neon\"}")] {
            let prefs = MusicPrefs::parse(stored);
            assert_eq!(prefs, MusicPrefs::default());
            assert!(!prefs.enabled && prefs.announce && prefs.style == MusicStyle::Aura);
        }
        let partial = MusicPrefs::parse(Some(r#"{"enabled":true,"style":"tape"}"#));
        assert!(partial.enabled && partial.announce && partial.style == MusicStyle::Tape);
    }
}
