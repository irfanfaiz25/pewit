//! The stored prayer times: a row per day and place, and which years are whole.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::civil::{Date, format_date, parse_date};
use crate::domain::prayer::PrayerTimes;
use crate::domain::prayer::answer::Days;
use crate::domain::prayer::day::same_day_before;
use crate::domain::prayer::month::Month;

const TIMES: &str = "imsak, subuh, terbit, dhuha, dzuhur, ashar, maghrib, isya";

/// The eight times, from column `first` on.
fn times(row: &Row<'_>, first: usize) -> rusqlite::Result<PrayerTimes> {
    let mut times = [0; 8];
    for (index, time) in times.iter_mut().enumerate() {
        *time = row.get(first + index)?;
    }
    Ok(PrayerTimes::from_array(times))
}

pub fn put_days(conn: &Connection, place: &str, days: &Days) -> rusqlite::Result<()> {
    let mut insert = conn.prepare_cached(&format!(
        "INSERT OR REPLACE INTO prayer_days (place_id, date, {TIMES})
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"
    ))?;
    for (date, times) in days {
        let [a, b, c, d, e, f, g, h] = times.to_array();
        insert.execute(params![place, format_date(*date), a, b, c, d, e, f, g, h])?;
    }
    Ok(())
}

pub fn day(conn: &Connection, place: &str, date: Date) -> rusqlite::Result<Option<PrayerTimes>> {
    conn.query_row(
        &format!("SELECT {TIMES} FROM prayer_days WHERE place_id = ?1 AND date = ?2"),
        params![place, format_date(date)],
        |row| times(row, 0),
    )
    .optional()
}

/// The times of the same date in the latest earlier year that has it (the 28th for 29 February).
pub fn earlier(
    conn: &Connection,
    place: &str,
    date: Date,
) -> rusqlite::Result<Option<PrayerTimes>> {
    let last = format_date(same_day_before(date));
    conn.query_row(
        &format!(
            "SELECT {TIMES} FROM prayer_days
             WHERE place_id = ?1 AND date <= ?2 AND substr(date, 6) = substr(?2, 6)
             ORDER BY date DESC LIMIT 1"
        ),
        params![place, last],
        |row| times(row, 0),
    )
    .optional()
}

/// The stored days from one date to another, both included.
pub fn days(conn: &Connection, place: &str, from: Date, to: Date) -> rusqlite::Result<Days> {
    let mut query = conn.prepare_cached(&format!(
        "SELECT date, {TIMES} FROM prayer_days WHERE place_id = ?1 AND date BETWEEN ?2 AND ?3"
    ))?;
    let rows = query.query_map(params![place, format_date(from), format_date(to)], |row| {
        Ok((row.get::<_, String>(0)?, times(row, 1)?))
    })?;
    let mut days = Days::new();
    for row in rows {
        let (date, times) = row?;
        if let Some(date) = parse_date(&date) {
            days.insert(date, times);
        }
    }
    Ok(days)
}

/// The months of which every day is stored.
pub fn months(conn: &Connection, place: &str) -> rusqlite::Result<HashSet<Month>> {
    let mut query = conn.prepare_cached(
        "SELECT substr(date, 1, 7), COUNT(*) FROM prayer_days WHERE place_id = ?1 GROUP BY 1",
    )?;
    let rows = query.query_map([place], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    let mut months = HashSet::new();
    for row in rows {
        let (text, count) = row?;
        if let Some(month) =
            Month::parse(&text).filter(|month| i64::try_from(month.dates().count()) == Ok(count))
        {
            months.insert(month);
        }
    }
    Ok(months)
}

/// The years that are stored whole, and when each was fetched.
pub fn years(conn: &Connection, place: &str) -> rusqlite::Result<HashMap<i16, i64>> {
    conn.prepare_cached("SELECT year, fetched_at FROM prayer_years WHERE place_id = ?1")?
        .query_map([place], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect()
}

pub fn put_year(
    conn: &Connection,
    place: &str,
    year: i16,
    fetched_at: i64,
    source: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO prayer_years (place_id, year, fetched_at, source) VALUES (?1, ?2, ?3, ?4)",
        params![place, year, fetched_at, source],
    )?;
    Ok(())
}

/// Forgets every other place.
pub fn keep_only(conn: &Connection, place: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM prayer_days WHERE place_id <> ?1", [place])?;
    conn.execute("DELETE FROM prayer_years WHERE place_id <> ?1", [place])?;
    Ok(())
}

/// Forgets the years before this one.
pub fn drop_before(conn: &Connection, place: &str, year: i16) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM prayer_days WHERE place_id = ?1 AND date < ?2",
        params![place, format!("{year:04}-01-01")],
    )?;
    conn.execute(
        "DELETE FROM prayer_years WHERE place_id = ?1 AND year < ?2",
        params![place, year],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::date;
    use crate::domain::prayer::testing::times_of;
    use crate::store::db;

    fn fill(conn: &Connection, place: &str, month: &str) {
        let days = Month::parse(month)
            .unwrap()
            .dates()
            .map(|date| (date, times_of(date)))
            .collect();
        put_days(conn, place, &days).unwrap();
    }

    #[test]
    fn days_come_back_for_their_place_only() {
        let conn = db::open_in_memory().unwrap();
        fill(&conn, "a", "2026-12");
        let new_year = date(2026, 12, 31).unwrap();
        assert_eq!(day(&conn, "a", new_year).unwrap(), Some(times_of(new_year)));
        assert_eq!(day(&conn, "b", new_year).unwrap(), None);
        let found = days(
            &conn,
            "a",
            date(2026, 12, 30).unwrap(),
            date(2027, 1, 5).unwrap(),
        )
        .unwrap();
        assert_eq!(found.len(), 2);
        // Storing a month again replaces it.
        fill(&conn, "a", "2026-12");
        assert_eq!(months(&conn, "a").unwrap().len(), 1);
    }

    #[test]
    fn a_month_counts_only_when_it_is_whole() {
        let conn = db::open_in_memory().unwrap();
        fill(&conn, "a", "2028-02");
        assert!(
            months(&conn, "a")
                .unwrap()
                .contains(&Month::parse("2028-02").unwrap())
        );
        conn.execute("DELETE FROM prayer_days WHERE date = '2028-02-29'", [])
            .unwrap();
        assert!(months(&conn, "a").unwrap().is_empty());
    }

    #[test]
    fn an_earlier_year_is_found_however_old_and_the_29th_of_february_uses_the_28th() {
        let conn = db::open_in_memory().unwrap();
        fill(&conn, "a", "2024-02");
        fill(&conn, "a", "2025-02");
        let found = |y, m, d| earlier(&conn, "a", date(y, m, d).unwrap()).unwrap();
        let on = |y, m, d| Some(times_of(date(y, m, d).unwrap()));
        assert_eq!(found(2026, 2, 3), on(2025, 2, 3));
        assert_eq!(found(2025, 2, 3), on(2024, 2, 3));
        assert_eq!(found(2024, 2, 3), None);
        assert_eq!(found(2028, 2, 29), on(2025, 2, 28));
        assert_eq!(found(2026, 3, 1), None);
    }

    #[test]
    fn other_places_and_old_years_are_forgotten() {
        let conn = db::open_in_memory().unwrap();
        for (place, month) in [("a", "2025-12"), ("a", "2026-12"), ("b", "2026-12")] {
            fill(&conn, place, month);
        }
        put_year(&conn, "a", 2025, 1, "x").unwrap();
        put_year(&conn, "a", 2026, 2, "x").unwrap();
        put_year(&conn, "b", 2026, 3, "x").unwrap();
        keep_only(&conn, "a").unwrap();
        assert!(months(&conn, "b").unwrap().is_empty());
        assert!(years(&conn, "b").unwrap().is_empty());
        drop_before(&conn, "a", 2026).unwrap();
        assert_eq!(months(&conn, "a").unwrap().len(), 1);
        assert_eq!(years(&conn, "a").unwrap(), HashMap::from([(2026, 2)]));
    }
}
