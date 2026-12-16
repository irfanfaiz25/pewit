//! Natural date and time in a quick-add line, for English and Indonesian.
//!
//! "call vendor tomorrow 9am" gives the title "call vendor", tomorrow's date and 09:00.
//! "besok jam 9 pagi telepon vendor" works the same way. Pure: the current time is a parameter.
//!
//! Rules in short (the tests are the full specification):
//! - Dates: today, tomorrow, the day after, weekdays (`friday`, `next friday`, `senin depan`),
//!   `in 3 days`, `3 hari lagi`, `25 dec`, `dec 25`, `25 desember 2026`, `25/12`, `2026-12-25`,
//!   `tanggal 25`.
//! - Times: `9am`, `9:30pm`, `17:30`, `at 5`, `jam 9 pagi`, `pukul 15.30`, `noon`, `midnight`,
//!   `in 2 hours`, `2 jam lagi`. Day parts (`pagi`, `malam`, `evening`) only count right after a date
//!   or a clock time, so "makan malam" stays a title.
//! - A bare hour without am/pm (`at 5`) is read as a working day would: 1 to 6 is the afternoon,
//!   7 to 11 the morning, 12 is noon.
//! - A time without a date means today, or tomorrow when that time has already passed.
//! - The last date phrase and the last time phrase in the line win; words that stay form the title.

use super::civil::{
    self, Date, DateTime, Shift, Time, Weekday, days_from_monday, hours, iso_week, minutes,
    parse_date, shifted,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Parsed {
    pub title: String,
    pub date: Option<Date>,
    pub time: Option<Time>,
    /// "every monday" / "tiap senin": the days of the week it repeats on (Monday is bit 0). The
    /// date is then the first of those days from today (or from the date given).
    pub repeat_days: Option<u8>,
}

const EVERY_DAY: u8 = 0b111_1111;
const WORKDAYS: u8 = 0b001_1111;

fn weekday_bit(day: Weekday) -> u8 {
    1 << day.to_monday_zero_offset()
}

/// "every monday (and thursday)", "every day", "every weekday", "tiap senin (dan kamis)",
/// "setiap hari", "tiap hari kerja": how many tokens, and the days.
fn repeat_phrase(tokens: &[Token], i: usize) -> Option<(usize, u8)> {
    if !matches!(t(tokens, i), "every" | "tiap" | "setiap") {
        return None;
    }
    match t(tokens, i + 1) {
        "day" | "hari" if t(tokens, i + 2) == "kerja" => return Some((3, WORKDAYS)),
        "day" | "hari" => return Some((2, EVERY_DAY)),
        "weekday" | "weekdays" => return Some((2, WORKDAYS)),
        _ => {}
    }
    let mut days = weekday_bit(weekday_of(t(tokens, i + 1))?);
    let mut len = 2;
    while matches!(t(tokens, i + len), "and" | "dan" | "&")
        && let Some(day) = weekday_of(t(tokens, i + len + 1))
    {
        days |= weekday_bit(day);
        len += 2;
    }
    Some((len, days))
}

/// The first day on or after `from` that is one of `days`.
fn first_of(days: u8, from: Date) -> Date {
    (0..7)
        .map(|ahead| from.plus_days(ahead))
        .find(|date| days & weekday_bit(date.weekday()) != 0)
        .unwrap_or(from)
}

#[derive(Debug, Clone, Copy)]
enum Piece {
    Date(Date),
    Time(Time),
    Both(Date, Time),
}

impl Piece {
    fn date(self) -> Option<Date> {
        match self {
            Self::Date(date) | Self::Both(date, _) => Some(date),
            Self::Time(_) => None,
        }
    }

    fn time(self) -> Option<Time> {
        match self {
            Self::Time(time) | Self::Both(_, time) => Some(time),
            Self::Date(_) => None,
        }
    }
}

struct Found {
    start: usize,
    len: usize,
    piece: Piece,
}

struct Token {
    raw: String,
    /// Lowercase, without surrounding punctuation.
    norm: String,
}

fn tokenize(input: &str) -> Vec<Token> {
    input
        .split_whitespace()
        .map(|raw| Token {
            raw: raw.to_owned(),
            norm: raw
                .to_lowercase()
                .trim_matches(|c: char| matches!(c, ',' | ';' | '!' | '?' | '(' | ')' | '"'))
                .trim_end_matches(['.', ':'])
                .to_owned(),
        })
        .collect()
}

fn hm(hour: u32, minute: u32) -> Time {
    civil::time(hour, minute, 0).unwrap_or(Time::midnight())
}

fn weekday_of(word: &str) -> Option<Weekday> {
    Some(match word {
        "monday" | "senin" => Weekday::Monday,
        "tuesday" | "selasa" => Weekday::Tuesday,
        "wednesday" | "rabu" => Weekday::Wednesday,
        "thursday" | "kamis" => Weekday::Thursday,
        "friday" | "jumat" | "jum'at" | "jumaat" => Weekday::Friday,
        "saturday" | "sabtu" => Weekday::Saturday,
        "sunday" | "minggu" | "ahad" => Weekday::Sunday,
        _ => return None,
    })
}

fn month_of(word: &str) -> Option<u32> {
    Some(match word {
        "jan" | "january" | "januari" => 1,
        "feb" | "february" | "februari" => 2,
        "mar" | "march" | "maret" => 3,
        "apr" | "april" => 4,
        "may" | "mei" => 5,
        "jun" | "june" | "juni" => 6,
        "jul" | "july" | "juli" => 7,
        "aug" | "august" | "agu" | "agt" | "agustus" => 8,
        "sep" | "sept" | "september" => 9,
        "oct" | "okt" | "october" | "oktober" => 10,
        "nov" | "november" => 11,
        "dec" | "des" | "december" | "desember" => 12,
        _ => return None,
    })
}

/// Default clock time of a part of the day.
fn period_time(word: &str) -> Option<Time> {
    Some(match word {
        "pagi" | "morning" => hm(9, 0),
        "siang" => hm(12, 0),
        "afternoon" => hm(14, 0),
        "sore" => hm(16, 0),
        "evening" => hm(18, 0),
        "malam" | "night" => hm(20, 0),
        _ => return None,
    })
}

fn number(word: &str) -> Option<u32> {
    if word.is_empty() || word.len() > 4 || !word.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    word.parse().ok()
}

/// "25", "25th", "1st": a day of the month.
fn day_of_month(word: &str) -> Option<u32> {
    let digits = word
        .trim_end_matches("st")
        .trim_end_matches("nd")
        .trim_end_matches("rd")
        .trim_end_matches("th");
    number(digits).filter(|day| (1..=31).contains(day))
}

/// Next time this day and month come around (this year, or next year when it has passed).
fn next_occurrence(today: Date, month: u32, day: u32) -> Option<Date> {
    let this_year = civil::date(i32::from(today.year()), month, day);
    match this_year {
        Some(date) if date >= today => Some(date),
        _ => civil::date(i32::from(today.year()) + 1, month, day),
    }
}

/// The next day with this number: this month when it has not passed, otherwise a later month
/// that has such a day (the 31st skips short months).
fn next_day_of_month(today: Date, day: u32) -> Option<Date> {
    (0..14).find_map(|ahead| {
        let months = i32::from(today.year()) * 12 + i32::from(today.month()) - 1 + ahead;
        let date = civil::date(
            months.div_euclid(12),
            u32::try_from(months.rem_euclid(12)).ok()? + 1,
            day,
        )?;
        (date >= today).then_some(date)
    })
}

/// The next `weekday` strictly after `today`.
fn upcoming(today: Date, weekday: Weekday) -> Date {
    let ahead = (days_from_monday(weekday) - days_from_monday(today.weekday())).rem_euclid(7);
    today.plus_days(if ahead == 0 { 7 } else { ahead })
}

/// "next friday": the friday of next week when the plain one falls in this week.
fn next_weekday(today: Date, weekday: Weekday) -> Date {
    let plain = upcoming(today, weekday);
    if iso_week(plain) == iso_week(today) {
        plain.plus_days(7)
    } else {
        plain
    }
}

fn clock(hour: u32, minute: u32) -> Option<Time> {
    (hour < 24 && minute < 60).then(|| hm(hour, minute))
}

/// A bare hour is read like a working day: 1 to 6 is the afternoon, 7 to 11 the morning.
fn bare_hour(hour: u32) -> u32 {
    if (1..=6).contains(&hour) {
        hour + 12
    } else {
        hour
    }
}

fn with_meridiem(hour: u32, minute: u32, pm: bool) -> Option<Time> {
    if !(1..=12).contains(&hour) {
        return None;
    }
    let base = hour % 12;
    clock(if pm { base + 12 } else { base }, minute)
}

/// Splits "9", "9:30" or "9.30" into hour and minute.
fn hour_minute(word: &str, allow_dot: bool) -> Option<(u32, u32)> {
    let separator = if word.contains(':') {
        ':'
    } else if allow_dot && word.contains('.') {
        '.'
    } else {
        return number(word).map(|hour| (hour, 0));
    };
    let (hour, minute) = word.split_once(separator)?;
    if minute.len() != 2 {
        return None;
    }
    Some((number(hour)?, number(minute)?))
}

/// "9am", "9:30pm", "9.30pm" written as one word.
fn glued_meridiem(word: &str) -> Option<Time> {
    let (rest, pm) = word
        .strip_suffix("pm")
        .map(|rest| (rest, true))
        .or_else(|| word.strip_suffix("am").map(|rest| (rest, false)))?;
    let (hour, minute) = hour_minute(rest, true)?;
    with_meridiem(hour, minute, pm)
}

fn t(tokens: &[Token], index: usize) -> &str {
    tokens.get(index).map_or("", |token| token.norm.as_str())
}

/// The relative phrases: "in 3 days", "3 hari lagi", "in 2 hours", "30 menit lagi".
fn relative(tokens: &[Token], i: usize, now: DateTime) -> Option<(usize, Piece)> {
    let (n, unit, len) = if t(tokens, i) == "in" {
        (number(t(tokens, i + 1))?, t(tokens, i + 2), 3)
    } else if t(tokens, i + 2) == "lagi" {
        (number(t(tokens, i))?, t(tokens, i + 1), 3)
    } else {
        return None;
    };
    let n = i64::from(n);
    let today = now.date();
    let piece = match unit {
        "day" | "days" | "hari" => Piece::Date(today.plus_days(n)),
        "week" | "weeks" | "minggu" | "pekan" => Piece::Date(today.plus_days(7 * n)),
        "hour" | "hours" | "hr" | "hrs" | "jam" => {
            let at = shifted(now, hours(n));
            Piece::Both(
                at.date(),
                hm(at.time().hour_of_day(), at.time().minute_of_hour()),
            )
        }
        "minute" | "minutes" | "min" | "mins" | "menit" => {
            let at = shifted(now, minutes(n));
            Piece::Both(
                at.date(),
                hm(at.time().hour_of_day(), at.time().minute_of_hour()),
            )
        }
        _ => return None,
    };
    Some((len, piece))
}

trait ClockParts {
    fn hour_of_day(&self) -> u32;
    fn minute_of_hour(&self) -> u32;
}

impl ClockParts for Time {
    fn hour_of_day(&self) -> u32 {
        u32::try_from(self.hour()).unwrap_or(0)
    }

    fn minute_of_hour(&self) -> u32 {
        u32::try_from(self.minute()).unwrap_or(0)
    }
}

/// Phrases made of dates.
fn date_phrase(tokens: &[Token], i: usize, today: Date) -> Option<(usize, Piece)> {
    let w0 = t(tokens, i);
    let w1 = t(tokens, i + 1);
    let w2 = t(tokens, i + 2);

    // Several words first, so the longest phrase wins.
    if (w0, w1, w2) == ("day", "after", "tomorrow") {
        return Some((3, Piece::Date(today.plus_days(2))));
    }
    if matches!((w0, w1), ("hari", "ini")) {
        return Some((2, Piece::Date(today)));
    }
    if matches!((w0, w1), ("nanti", "malam") | ("malam", "ini")) {
        return Some((2, Piece::Both(today, hm(20, 0))));
    }
    if w1 == "ini"
        && let Some(time) = period_time(w0)
    {
        return Some((2, Piece::Both(today, time)));
    }
    if w0 == "this"
        && let Some(time) = period_time(w1)
    {
        return Some((2, Piece::Both(today, time)));
    }
    if matches!((w0, w1), ("next", "week") | ("minggu" | "pekan", "depan")) {
        return Some((2, Piece::Date(upcoming(today, Weekday::Monday))));
    }
    if w0 == "next"
        && let Some(weekday) = weekday_of(w1)
    {
        return Some((2, Piece::Date(next_weekday(today, weekday))));
    }
    if w0 == "this"
        && let Some(weekday) = weekday_of(w1)
    {
        return Some((2, Piece::Date(upcoming(today, weekday))));
    }
    if w0 == "hari"
        && let Some(weekday) = weekday_of(w1)
    {
        // "hari senin depan" is handled as "senin depan" with one more word in front.
        if w2 == "depan" {
            return Some((3, Piece::Date(next_weekday(today, weekday))));
        }
        return Some((2, Piece::Date(upcoming(today, weekday))));
    }
    if let Some(weekday) = weekday_of(w0) {
        if w1 == "depan" {
            return Some((2, Piece::Date(next_weekday(today, weekday))));
        }
        return Some((1, Piece::Date(upcoming(today, weekday))));
    }
    if w0 == "tanggal"
        && let Some(day) = day_of_month(w1)
    {
        return next_day_of_month(today, day).map(|date| (2, Piece::Date(date)));
    }

    // "25 dec", "25 december 2026", "dec 25", "december 25th 2026".
    if let (Some(day), Some(month)) = (day_of_month(w0), month_of(w1)) {
        return month_day(today, month, day, w2);
    }
    if let (Some(month), Some(day)) = (month_of(w0), day_of_month(w1)) {
        return month_day(today, month, day, w2);
    }

    match w0 {
        "today" => return Some((1, Piece::Date(today))),
        "tomorrow" | "tmr" | "tmrw" | "besok" => {
            return Some((1, Piece::Date(today.plus_days(1))));
        }
        "lusa" => return Some((1, Piece::Date(today.plus_days(2)))),
        "tonight" => return Some((1, Piece::Both(today, hm(20, 0)))),
        _ => {}
    }

    // "2026-12-25" and "25/12" or "25/12/2026" (day first).
    if let Some(date) = parse_date(w0) {
        return Some((1, Piece::Date(date)));
    }
    if w0.contains('/') {
        let parts: Vec<&str> = w0.split('/').collect();
        if let [day, month] | [day, month, _] = parts.as_slice()
            && let (Some(day), Some(month)) = (number(day), number(month))
        {
            if let [_, _, year] = parts.as_slice() {
                let year = number(year)?;
                let year = if year < 100 { 2000 + year } else { year };
                let date = civil::date(i32::try_from(year).ok()?, month, day)?;
                return Some((1, Piece::Date(date)));
            }
            return next_occurrence(today, month, day).map(|date| (1, Piece::Date(date)));
        }
    }
    None
}

fn month_day(today: Date, month: u32, day: u32, maybe_year: &str) -> Option<(usize, Piece)> {
    if let Some(year) = number(maybe_year).filter(|year| (1900..=2100).contains(year)) {
        let date = civil::date(i32::try_from(year).ok()?, month, day)?;
        return Some((3, Piece::Date(date)));
    }
    next_occurrence(today, month, day).map(|date| (2, Piece::Date(date)))
}

/// Phrases made of clock times.
fn time_phrase(tokens: &[Token], i: usize) -> Option<(usize, Piece)> {
    let w0 = t(tokens, i);
    let w1 = t(tokens, i + 1);
    let w2 = t(tokens, i + 2);

    match w0 {
        "noon" => return Some((1, Piece::Time(hm(12, 0)))),
        "midnight" => return Some((1, Piece::Time(hm(0, 0)))),
        _ => {}
    }
    if matches!((w0, w1), ("tengah", "malam")) {
        return Some((2, Piece::Time(hm(0, 0))));
    }

    // Indonesian: "jam 9", "jam 9 pagi", "pukul 15.30", "jam 3 sore".
    if matches!(w0, "jam" | "pukul")
        && let Some((hour, minute)) = hour_minute(w1, true)
    {
        let (len, period) = match period_time(w2) {
            Some(_) => (3, Some(w2)),
            None => (2, None),
        };
        return indonesian_clock(hour, minute, period).map(|time| (len, Piece::Time(time)));
    }

    // English with "at": "at 5", "at 5pm", "at 5 pm", "at 17:30".
    if matches!(w0, "at" | "@") {
        if let Some(time) = glued_meridiem(w1) {
            return Some((2, Piece::Time(time)));
        }
        if let Some((hour, minute)) = hour_minute(w1, false) {
            if matches!(w2, "am" | "pm") {
                return with_meridiem(hour, minute, w2 == "pm").map(|time| (3, Piece::Time(time)));
            }
            let explicit_colon = w1.contains(':');
            let hour = if explicit_colon {
                hour
            } else {
                bare_hour(hour)
            };
            return clock(hour, minute).map(|time| (2, Piece::Time(time)));
        }
    }

    // Without "at": "9am", "9:30pm", "9 am", "17:30".
    if let Some(time) = glued_meridiem(w0) {
        return Some((1, Piece::Time(time)));
    }
    if matches!(w1, "am" | "pm")
        && let Some((hour, minute)) = hour_minute(w0, false)
    {
        return with_meridiem(hour, minute, w1 == "pm").map(|time| (2, Piece::Time(time)));
    }
    if w0.contains(':')
        && let Some((hour, minute)) = hour_minute(w0, false)
    {
        return clock(hour, minute).map(|time| (1, Piece::Time(time)));
    }
    None
}

/// "jam 9 malam" is 21:00, "jam 3 sore" is 15:00, "jam 9 pagi" is 09:00; a bare "jam 5" is 17:00.
fn indonesian_clock(hour: u32, minute: u32, period: Option<&str>) -> Option<Time> {
    if hour > 23 {
        return None;
    }
    let hour = match period {
        Some("pagi") => hour % 12,
        Some("siang") if hour <= 2 => hour + 12,
        Some("siang") => hour,
        Some("sore") if hour < 12 => hour + 12,
        Some("malam") if (6..12).contains(&hour) => hour + 12,
        Some("malam") if hour == 12 => 0,
        Some(_) => hour,
        None => bare_hour(hour),
    };
    clock(hour, minute)
}

fn match_at(tokens: &[Token], i: usize, now: DateTime) -> Option<(usize, Piece)> {
    let candidates = [
        relative(tokens, i, now),
        date_phrase(tokens, i, now.date()),
        time_phrase(tokens, i),
    ];
    // The longest phrase wins; on a tie the earlier matcher does.
    candidates
        .into_iter()
        .flatten()
        .reduce(|best, next| if next.0 > best.0 { next } else { best })
}

const EDGE_WORDS: [&str; 10] = [
    "on", "at", "by", "due", "pada", "untuk", "jam", "pukul", "@", "-",
];

fn clean_title(words: &[&str]) -> String {
    let mut words: Vec<&str> = words.to_vec();
    let is_edge = |word: &str| EDGE_WORDS.contains(&word.to_lowercase().as_str());
    while words.last().is_some_and(|word| is_edge(word)) {
        words.pop();
    }
    while words.first().is_some_and(|word| is_edge(word)) {
        words.remove(0);
    }
    let joined = words.join(" ");
    joined
        .trim_end_matches([',', ';', ':', '-'])
        .trim()
        .to_owned()
}

/// Reads a quick-add line. `now` is the local current time.
pub fn parse_quick_add(input: &str, now: DateTime) -> Parsed {
    let original = input.split_whitespace().collect::<Vec<_>>().join(" ");
    let tokens = tokenize(input);

    // A repeat phrase is taken first, so its weekday is not read as a date.
    let mut used = vec![false; tokens.len()];
    let mut repeat_days = None;
    if let Some((start, (len, days))) =
        (0..tokens.len()).find_map(|i| repeat_phrase(&tokens, i).map(|found| (i, found)))
    {
        repeat_days = Some(days);
        for slot in &mut used[start..start + len] {
            *slot = true;
        }
    }

    let mut found: Vec<Found> = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        if used[i] {
            i += 1;
            continue;
        }
        match match_at(&tokens, i, now).filter(|(len, _)| !used[i..i + len].contains(&true)) {
            Some((len, piece)) => {
                found.push(Found {
                    start: i,
                    len,
                    piece,
                });
                i += len;
            }
            None => i += 1,
        }
    }

    // The last date phrase and the last time phrase win.
    let date_winner = found.iter().rposition(|f| f.piece.date().is_some());
    let time_winner = found.iter().rposition(|f| f.piece.time().is_some());
    let mut date = None;
    let mut time = None;
    let mut mark = |found: &Found| {
        for slot in &mut used[found.start..found.start + found.len] {
            *slot = true;
        }
    };
    if let Some(index) = date_winner {
        date = found[index].piece.date();
        mark(&found[index]);
    }
    if let Some(index) = time_winner {
        time = found[index].piece.time();
        mark(&found[index]);
    }

    // A part of the day right after a date or a clock time ("tomorrow evening").
    if time.is_none()
        && let Some(index) = date_winner
    {
        let end = found[index].start + found[index].len;
        if let Some(default) = period_time(t(&tokens, end)) {
            time = Some(default);
            used[end] = true;
        }
    }

    let words: Vec<&str> = tokens
        .iter()
        .zip(&used)
        .filter(|(_, used)| !**used)
        .map(|(token, _)| token.raw.as_str())
        .collect();
    let title = clean_title(&words);

    // Nothing is left for a title: the whole line is the title, without a date.
    if title.is_empty() {
        return Parsed {
            title: original,
            date: None,
            time: None,
            repeat_days: None,
        };
    }

    // A repeat starts on its first day from today, or from the date given.
    if let Some(days) = repeat_days {
        date = Some(first_of(days, date.unwrap_or(now.date())));
    }

    // A time alone means today, or tomorrow when it has already passed.
    if date.is_none()
        && let Some(time) = time
    {
        let today = now.date();
        date = Some(if time > now.time() {
            today
        } else {
            today.plus_days(1)
        });
    }
    Parsed {
        title,
        date,
        time,
        repeat_days,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Wednesday 16 December 2026, 10:00.
    fn now() -> DateTime {
        DateTime::constant(2026, 12, 16, 10, 0, 0, 0)
    }

    fn day(y: i32, m: u32, d: u32) -> Option<Date> {
        civil::date(y, m, d)
    }

    fn at(h: u32, m: u32) -> Option<Time> {
        civil::time(h, m, 0)
    }

    /// (input, title, date, time)
    type Case = (&'static str, &'static str, Option<Date>, Option<Time>);

    fn check(cases: &[Case]) {
        for (input, title, date, time) in cases {
            let parsed = parse_quick_add(input, now());
            assert_eq!(parsed.title, *title, "title of {input:?}");
            assert_eq!(parsed.date, *date, "date of {input:?}");
            assert_eq!(parsed.time, *time, "time of {input:?}");
        }
    }

    #[test]
    fn repeat_phrases_in_english_and_indonesian() {
        // Wednesday 16 December 2026.
        type RepeatCase = (
            &'static str,
            &'static str,
            Option<u8>,
            Option<Date>,
            Option<Time>,
        );
        let cases: [RepeatCase; 8] = [
            (
                "report every monday",
                "report",
                Some(1),
                day(2026, 12, 21),
                None,
            ),
            (
                "standup every weekday 9am",
                "standup",
                Some(31),
                day(2026, 12, 16),
                at(9, 0),
            ),
            (
                "gym every monday and thursday",
                "gym",
                Some(1 | 8),
                day(2026, 12, 17),
                None,
            ),
            (
                "lapor tiap senin",
                "lapor",
                Some(1),
                day(2026, 12, 21),
                None,
            ),
            (
                "siram tanaman setiap hari",
                "siram tanaman",
                Some(127),
                day(2026, 12, 16),
                None,
            ),
            (
                "absen tiap hari kerja jam 8",
                "absen",
                Some(31),
                day(2026, 12, 16),
                at(8, 0),
            ),
            (
                "olahraga tiap selasa dan jumat",
                "olahraga",
                Some(2 | 16),
                day(2026, 12, 18),
                None,
            ),
            // "every" without a day is an ordinary word.
            ("every little thing", "every little thing", None, None, None),
        ];
        for (input, title, days, date, time) in cases {
            let parsed = parse_quick_add(input, now());
            assert_eq!(parsed.title, title, "title of {input:?}");
            assert_eq!(parsed.repeat_days, days, "repeat of {input:?}");
            assert_eq!(parsed.date, date, "date of {input:?}");
            assert_eq!(parsed.time, time, "time of {input:?}");
        }
        // A start date given: the first repeat day from there.
        let parsed = parse_quick_add("report every monday from 4 jan", now());
        assert_eq!(parsed.repeat_days, Some(1));
    }

    #[test]
    fn a_plain_line_has_no_date() {
        check(&[
            ("buy milk", "buy milk", None, None),
            ("  buy   milk  ", "buy milk", None, None),
            ("Beli susu", "Beli susu", None, None),
            ("", "", None, None),
        ]);
    }

    #[test]
    fn english_days() {
        check(&[
            (
                "call vendor tomorrow",
                "call vendor",
                day(2026, 12, 17),
                None,
            ),
            (
                "call vendor tomorrow 9am",
                "call vendor",
                day(2026, 12, 17),
                at(9, 0),
            ),
            (
                "tomorrow call vendor",
                "call vendor",
                day(2026, 12, 17),
                None,
            ),
            ("tmr gym", "gym", day(2026, 12, 17), None),
            ("pay rent today", "pay rent", day(2026, 12, 16), None),
            (
                "dentist day after tomorrow",
                "dentist",
                day(2026, 12, 18),
                None,
            ),
            (
                "Call Vendor TOMORROW",
                "Call Vendor",
                day(2026, 12, 17),
                None,
            ),
        ]);
    }

    #[test]
    fn english_weekdays() {
        // Today is Wednesday.
        check(&[
            ("report friday", "report", day(2026, 12, 18), None),
            ("report on friday", "report", day(2026, 12, 18), None),
            ("report next friday", "report", day(2026, 12, 25), None),
            ("report this friday", "report", day(2026, 12, 18), None),
            ("report monday", "report", day(2026, 12, 21), None),
            ("report next monday", "report", day(2026, 12, 21), None),
            ("report wednesday", "report", day(2026, 12, 23), None),
            ("plan next week", "plan", day(2026, 12, 21), None),
        ]);
    }

    #[test]
    fn english_times() {
        check(&[
            ("standup at 9am", "standup", day(2026, 12, 17), at(9, 0)),
            ("standup 9:30pm", "standup", day(2026, 12, 16), at(21, 30)),
            ("standup 9 pm", "standup", day(2026, 12, 16), at(21, 0)),
            ("standup 12am", "standup", day(2026, 12, 17), at(0, 0)),
            ("standup 12pm", "standup", day(2026, 12, 16), at(12, 0)),
            ("lunch at noon", "lunch", day(2026, 12, 16), at(12, 0)),
            ("lunch noon", "lunch", day(2026, 12, 16), at(12, 0)),
            ("deploy midnight", "deploy", day(2026, 12, 17), at(0, 0)),
            ("deploy 17:30", "deploy", day(2026, 12, 16), at(17, 30)),
            ("deploy at 17:30", "deploy", day(2026, 12, 16), at(17, 30)),
            ("call at 5", "call", day(2026, 12, 16), at(17, 0)),
            ("call at 8", "call", day(2026, 12, 17), at(8, 0)),
            ("call at 12", "call", day(2026, 12, 16), at(12, 0)),
            (
                "tomorrow at 8:15am call",
                "call",
                day(2026, 12, 17),
                at(8, 15),
            ),
        ]);
    }

    #[test]
    fn a_time_that_has_passed_means_tomorrow_and_one_to_come_means_today() {
        check(&[
            ("a 09:00", "a", day(2026, 12, 17), at(9, 0)),
            ("a 10:00", "a", day(2026, 12, 17), at(10, 0)),
            ("a 10:01", "a", day(2026, 12, 16), at(10, 1)),
            // An explicit date is never moved: it can be overdue.
            ("a today 09:00", "a", day(2026, 12, 16), at(9, 0)),
        ]);
    }

    #[test]
    fn day_parts_come_with_dates_and_clock_times_only() {
        check(&[
            ("tonight call", "call", day(2026, 12, 16), at(20, 0)),
            ("tomorrow morning run", "run", day(2026, 12, 17), at(9, 0)),
            (
                "tomorrow evening dinner",
                "dinner",
                day(2026, 12, 17),
                at(18, 0),
            ),
            (
                "friday afternoon review",
                "review",
                day(2026, 12, 18),
                at(14, 0),
            ),
            (
                "this evening laundry",
                "laundry",
                day(2026, 12, 16),
                at(18, 0),
            ),
            // No date: "evening" is just a word.
            ("evening routine", "evening routine", None, None),
            ("makan malam", "makan malam", None, None),
        ]);
    }

    #[test]
    fn relative_phrases() {
        check(&[
            ("pay in 3 days", "pay", day(2026, 12, 19), None),
            ("review in 2 weeks", "review", day(2026, 12, 30), None),
            ("call in 2 hours", "call", day(2026, 12, 16), at(12, 0)),
            ("call in 30 minutes", "call", day(2026, 12, 16), at(10, 30)),
            ("call in 15 mins", "call", day(2026, 12, 16), at(10, 15)),
            ("call in 20 hours", "call", day(2026, 12, 17), at(6, 0)),
            ("bayar 3 hari lagi", "bayar", day(2026, 12, 19), None),
            ("review 2 minggu lagi", "review", day(2026, 12, 30), None),
            (
                "telepon 2 jam lagi",
                "telepon",
                day(2026, 12, 16),
                at(12, 0),
            ),
            (
                "telepon 30 menit lagi",
                "telepon",
                day(2026, 12, 16),
                at(10, 30),
            ),
        ]);
    }

    #[test]
    fn calendar_dates() {
        check(&[
            ("party 25 dec", "party", day(2026, 12, 25), None),
            ("party dec 25", "party", day(2026, 12, 25), None),
            ("party december 25th", "party", day(2026, 12, 25), None),
            ("party 1st jan", "party", day(2027, 1, 1), None),
            ("party 25 dec 2027", "party", day(2027, 12, 25), None),
            ("party 25/12", "party", day(2026, 12, 25), None),
            ("party 25/12/2027", "party", day(2027, 12, 25), None),
            ("party 2027-03-05", "party", day(2027, 3, 5), None),
            ("party 15 dec", "party", day(2027, 12, 15), None),
            ("party 16 dec", "party", day(2026, 12, 16), None),
            ("party 30 feb", "party 30 feb", None, None),
            ("party 31/02", "party 31/02", None, None),
        ]);
    }

    #[test]
    fn indonesian_days_and_weekdays() {
        check(&[
            (
                "telepon vendor besok",
                "telepon vendor",
                day(2026, 12, 17),
                None,
            ),
            (
                "besok telepon vendor",
                "telepon vendor",
                day(2026, 12, 17),
                None,
            ),
            ("servis motor lusa", "servis motor", day(2026, 12, 18), None),
            ("laporan hari ini", "laporan", day(2026, 12, 16), None),
            ("rapat jumat", "rapat", day(2026, 12, 18), None),
            ("rapat hari jumat", "rapat", day(2026, 12, 18), None),
            ("rapat jumat depan", "rapat", day(2026, 12, 25), None),
            ("rapat senin depan", "rapat", day(2026, 12, 21), None),
            ("rapat minggu", "rapat", day(2026, 12, 20), None),
            ("rencana minggu depan", "rencana", day(2026, 12, 21), None),
            ("rencana pekan depan", "rencana", day(2026, 12, 21), None),
            ("bayar tanggal 25", "bayar", day(2026, 12, 25), None),
            ("bayar tanggal 5", "bayar", day(2027, 1, 5), None),
            ("bayar tanggal 16", "bayar", day(2026, 12, 16), None),
            ("bayar tanggal 31", "bayar", day(2026, 12, 31), None),
            ("pesta 25 desember", "pesta", day(2026, 12, 25), None),
            ("pesta 17 agustus", "pesta", day(2027, 8, 17), None),
            ("pesta 17 agustus 2027", "pesta", day(2027, 8, 17), None),
        ]);
    }

    #[test]
    fn indonesian_times() {
        check(&[
            (
                "besok jam 9 pagi telepon vendor",
                "telepon vendor",
                day(2026, 12, 17),
                at(9, 0),
            ),
            (
                "telepon vendor besok jam 9",
                "telepon vendor",
                day(2026, 12, 17),
                at(9, 0),
            ),
            ("rapat jam 3 sore", "rapat", day(2026, 12, 16), at(15, 0)),
            ("rapat jam 5", "rapat", day(2026, 12, 16), at(17, 0)),
            ("rapat jam 9 malam", "rapat", day(2026, 12, 16), at(21, 0)),
            ("rapat jam 12 siang", "rapat", day(2026, 12, 16), at(12, 0)),
            ("rapat jam 1 siang", "rapat", day(2026, 12, 16), at(13, 0)),
            ("rapat pukul 15.30", "rapat", day(2026, 12, 16), at(15, 30)),
            ("rapat pukul 15:30", "rapat", day(2026, 12, 16), at(15, 30)),
            ("rapat jam 8 pagi", "rapat", day(2026, 12, 17), at(8, 0)),
            ("rapat tengah malam", "rapat", day(2026, 12, 17), at(0, 0)),
            (
                "besok pagi olahraga",
                "olahraga",
                day(2026, 12, 17),
                at(9, 0),
            ),
            ("besok malam nonton", "nonton", day(2026, 12, 17), at(20, 0)),
            (
                "nanti malam belajar",
                "belajar",
                day(2026, 12, 16),
                at(20, 0),
            ),
            ("malam ini belajar", "belajar", day(2026, 12, 16), at(20, 0)),
            (
                "pagi ini cuci mobil",
                "cuci mobil",
                day(2026, 12, 16),
                at(9, 0),
            ),
        ]);
    }

    #[test]
    fn the_last_phrase_wins_and_the_rest_stays_in_the_title() {
        check(&[
            (
                "move meeting from monday to friday",
                "move meeting from monday to",
                day(2026, 12, 18),
                None,
            ),
            (
                "call tomorrow or friday",
                "call tomorrow or",
                day(2026, 12, 18),
                None,
            ),
            (
                "dinner 7pm friday 8pm",
                "dinner 7pm",
                day(2026, 12, 18),
                at(20, 0),
            ),
        ]);
    }

    #[test]
    fn connectors_next_to_the_phrase_are_dropped() {
        check(&[
            (
                "call vendor by tomorrow",
                "call vendor",
                day(2026, 12, 17),
                None,
            ),
            ("due friday: report", "report", day(2026, 12, 18), None),
            (
                "call vendor, tomorrow",
                "call vendor",
                day(2026, 12, 17),
                None,
            ),
            ("rapat untuk besok", "rapat", day(2026, 12, 17), None),
            ("pay bill - friday", "pay bill", day(2026, 12, 18), None),
        ]);
    }

    #[test]
    fn numbers_in_titles_are_left_alone() {
        check(&[
            (
                "buy 3 apples tomorrow",
                "buy 3 apples",
                day(2026, 12, 17),
                None,
            ),
            ("read chapter 12", "read chapter 12", None, None),
            ("iphone 15 pro", "iphone 15 pro", None, None),
            ("version 2.5 release", "version 2.5 release", None, None),
        ]);
    }

    #[test]
    fn a_line_with_only_a_date_keeps_it_as_the_title() {
        check(&[
            ("tomorrow", "tomorrow", None, None),
            ("besok jam 9", "besok jam 9", None, None),
            ("friday 5pm", "friday 5pm", None, None),
        ]);
    }

    #[test]
    fn unicode_and_odd_input_never_panic() {
        for input in [
            "café ☕ tomorrow",
            "rapat besok 🙂",
            "日本語 tomorrow",
            "😀",
            "9999999999 days",
            "in 99999 days",
            "at 99",
            "jam 99",
            "0/0",
            "99/99/99999",
            "-",
            "@",
            "\t\n ",
        ] {
            let _ = parse_quick_add(input, now());
        }
        check(&[
            ("café ☕ tomorrow", "café ☕", day(2026, 12, 17), None),
            ("in 99999 days", "in 99999 days", None, None),
        ]);
    }
}
