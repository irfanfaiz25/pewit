-- 0022: prayer times (Phase 20C, D-168, D-169).
--
-- `prayer_days` holds the official times of a place, one row per day, as minutes from midnight on the clock of that place.
-- A month is written whole or not at all. `prayer_years` has a row only when every day of the year is stored; it says
-- when and from whom. What the person chose is in `settings` (`prayer`); these tables can be downloaded again.

CREATE TABLE prayer_days (
    place_id TEXT NOT NULL,
    date     TEXT NOT NULL,
    imsak    INTEGER NOT NULL,
    subuh    INTEGER NOT NULL,
    terbit   INTEGER NOT NULL,
    dhuha    INTEGER NOT NULL,
    dzuhur   INTEGER NOT NULL,
    ashar    INTEGER NOT NULL,
    maghrib  INTEGER NOT NULL,
    isya     INTEGER NOT NULL,
    PRIMARY KEY (place_id, date)
) STRICT, WITHOUT ROWID;

CREATE TABLE prayer_years (
    place_id   TEXT NOT NULL,
    year       INTEGER NOT NULL,
    fetched_at INTEGER NOT NULL,
    source     TEXT NOT NULL,
    PRIMARY KEY (place_id, year)
) STRICT, WITHOUT ROWID;
