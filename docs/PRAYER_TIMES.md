# Prayer times

How "Prayer times" (Indonesian: "Sholat") works: the official times of the person's city, on their Mac, with the next one always in view.
The tasks are in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), Phase 20 (20C to 20E); the choices and their reasons are D-168 and D-169 in
[`DECISIONS.md`](DECISIONS.md).

> Status (2026-12-30): built: the data (20C), Settings and the tab (20D), Home, the closed notch and the messages (20E), the question before a time ends (21J), a meeting over a prayer (21K), Ramadan and Jumat (22I).

## What it promises

1. **The times are those of the Ministry of Religious Affairs (Kemenag, SIHAT).** Pewit never makes up a time and never shows one without
   saying where it is from.
2. **It works without a connection** once a city was downloaded, for at least a year ahead.
3. **It is never early in silence.** A time that is not the official one is marked "estimate", and is moved to the careful side.

Not in this version: places outside Indonesia, districts (kecamatan), the call to prayer as a sound, the Hijri calendar (only the days of Ramadan are taken from it), the direction of prayer, finding
the city by location (it needs a permission), prayer times for AI agents (MCP).

## Where the times come from

Kemenag has no public API. Its page <https://bimasislam.kemenag.go.id/jadwal-sholat> shows the times, but `robots.txt` closes `/api` to programs, so Pewit does not
read it. [myQuran](https://api.myquran.com/) offers a free API "for applications" and names Bimas Islam, Kemenag as its source.

Measured on 2026-12-27:

| Question                           | Result                                                                                                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is myQuran the same as Kemenag?    | Ten places, December 2026, read from Kemenag's page: never more than a minute off. Nine places have 0 or 1 of 248 times different, Jakarta (Pusat) nine. Maghrib a minute early once (Banda Aceh, 24 December) |
| Could Pewit calculate them itself? | Six cities, four months: mostly within a minute, but Maghrib in Bandung came 4 to 6 minutes **early** (probably its height)                                                                                    |
| Is last year's time good enough?   | Four cities, 2026 to 2028, March and October: 3,968 times, the same or one minute off, never more                                                                                                              |
| What do the times look like?       | Always in order; Imsak is 10 minutes before Subuh; a time moves at most 2 minutes from one day to the next                                                                                                     |
| How much may be asked?             | v3: one month per request, 15 months a minute, then `429` with `Retry-After`; other addresses 120. There is no request for a year                                                                              |
| How many places?                   | 517 cities and regencies. Jakarta is one place here and six at Kemenag                                                                                                                                         |
| How far ahead?                     | 2027 and 2028 are already there                                                                                                                                                                                |

Ten places and one month are a good sample, not proof for 517 places. Jakarta is one place in myQuran: its four other cities are within a minute of it, Kepulauan Seribu within two.

## The API

`GET https://api.myquran.com/v3/sholat/jadwal/{id}/{YYYY-MM}` answers `data.kabko`, `data.prov` and `data.jadwal["YYYY-MM-DD"]` with `imsak, subuh, terbit, dhuha,
dzuhur, ashar, maghrib, isya` as `HH:MM` in the city's own time.

- **From Rust only.** Fixed host, HTTPS, no redirects, no cookies, 10 s timeout, at most 64 KiB per answer. The city's id and the month are all that is sent, with
  `Pewit/<version>` as the user agent. No request before the person picks a city.
- **The list of cities ships with the app** (id, name, province, 32 KB; made by `scripts/make-prayer-places.mjs`), so choosing one sends nothing.
- **An adapter** (`trait PrayerSource`) hides the service, so another source is one file.

## Data

Migration `0022_prayer.sql`, append-only as always.

| Table          | Columns                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| `prayer_days`  | `place_id`, `date` (key together), and the eight times as minutes from midnight                            |
| `prayer_years` | `place_id`, `year` (key together), `fetched_at`, `source`; a row exists only when the whole year is stored |

Settings (`prayer`): on, place, which prayers remind, how many minutes before, also when it begins, shown on Home, shown in the closed notch, "Jumat" on Fridays, and for Ramadan: on, how long before imsak, at Maghrib. They are in the export; the times are not,
since they can be downloaded again. An import takes them only when nothing was chosen here, and switched off, so that it is never an import that starts a download.

### Is an answer right?

A month is taken only when every rule holds; otherwise nothing of it is stored and the old times stay:

- the place asked for (id, name and province, should the service ever number its places anew), every day of the month exactly once, eight times each, all `HH:MM`;
- in order from Imsak to Isya, Imsak 5 to 15 minutes before Subuh;
- at most 3 minutes from one day to the next, over the edge of the month too;
- when last year is stored: at most 3 minutes from the same date.

### Downloading

1. This month and the next first, so the tab is useful after about a second. Then the rest of this year, then the next year.
2. One request at a time. `429` waits for `Retry-After` (at least 5 s, at most 2 min); no answer waits 1, 5, 30 minutes, then until the next start or wake, or six hours. Ten `429` in a row count as no answer.
3. Each month is stored in its own transaction, so a stop at any point goes on where it was.
   A month that is wrong, or that the service does not have (`404`), is left out for a day and does not hold up the others; a year that is not published yet costs one request a day.
4. A new city replaces the old one only when its first two months are stored (in December the first is enough while next year is not published). The old city's times are then deleted.
5. This year and the next are always kept. So each new year brings 12 requests, and years before last year are deleted, once this year is whole (so a clock that is years ahead costs nothing).
6. "Update times" in Settings asks for both years again and swaps a year only when it is whole, in case Kemenag corrects its table.

### When a day is missing

| Stored                                | Shown                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The day itself                        | The official time                                                                                             |
| Only the same date of an earlier year | "Estimate", one minute later for the prayers and one earlier for Imsak and sunrise; 29 February uses the 28th |
| Nothing                               | "Not downloaded yet", with Try again. No time is invented                                                     |

## Time

- **The city's clock counts, not the Mac's.** The province gives the zone (WIB, WITA, WIT) through a table in Rust with a test that all provinces of the bundled list are in it.
  When the Mac is in another zone the tab says "WITA" beside the times. A countdown is the difference of two instants.
- **Next** is the first of the five prayers after now; after Isya it is tomorrow's Subuh. Sunrise ends Subuh and is a mark, not a prayer. Imsak is a line of text.
- A sleep, a wake, midnight, a changed clock and a changed zone each work it out again; a prayer that passed during sleep is not announced later than 10 minutes after it began.

## What a person sees

**Off until wanted.** Settings → Prayer times: a switch, then the city (search by name). It says in one sentence that Pewit asks myQuran for the times and what is sent. Without a
city there is no tab.

**The tab.** The sun's way as an arc of the same ticks as everything else (D-148): lit up to now, the lapwing at now, a longer tick with its name for each prayer, the next
one in ember. In the middle how long until the next prayer, and its name and time. Below it: city, Imsak, sunrise. "Remind me", or the prayers that do, leads to Settings, where they are chosen. A line names the source: "Kemenag, through myQuran" or
"Estimate". Outside the arc's hours the bird waits at its end.
The arc is a half circle from 20 minutes before Subuh to 20 minutes after Isya, a tick every 10 minutes. After Isya nothing on it is ember, since the next prayer is tomorrow's; the middle says "tomorrow".
The tab reads the times once a minute while it is seen, and has no timer otherwise. Turned off while it is open, it gives way to Home.

**Home.** A pin on the day line for each prayer that is still to come. A prayer that reminds leads the headline from its reminder until it began, after a request, a waiting agent and a reminder, and before everything else.
It is not counted as something that needs the person.

**The closed notch.** The last 10 minutes before a prayer, whether it reminds or not: a moon and the minutes, and its name where the middle can be seen. Around a camera housing there is no room for the name; the strip under the
pointer says it, and VoiceOver hears it. A request, a reminder that is due, a download and a running timer come first; late todos and music do not.

**The message** (D-140): "Ashar in 10 minutes", and "It is time for Ashar" when that is on (it is the only one with "at its time"). Quiet, no sound, and one message only: when both would show within a minute, the second one.
It goes where reminders go: the island, or a macOS notification while the screen is locked or asleep. No prayer reminds until it is picked.

- **Never twice.** What was said is stored (`prayer_told`, the last 20). The same prayer less than 30 minutes from one that was said is that one, so a corrected time, a restart, a clock set back or a city nearby does not repeat it.
- **Never late.** After a sleep it says the minutes that are left. Slept over the first message, it says once that the prayer has begun, up to 10 minutes after. A choice or a city picked after a prayer began does not announce it.
- **True when it shows.** A message that waited for the open panel to close is worded anew, or dropped.

**The question** (21J, D-177, D-191): "Prayed Asr yet?", "Maghrib at 18:14, in 30 minutes". Off until a prayer is picked in Settings. It helps to remember and keeps no score: no count, no streak, no history, no red.

| Prayer  | Its time ends at                                                                       |
| ------- | -------------------------------------------------------------------------------------- |
| Subuh   | Sunrise (Terbit)                                                                       |
| Dzuhur  | Ashar                                                                                  |
| Ashar   | Maghrib                                                                                |
| Maghrib | Isya                                                                                   |
| Isya    | An hour the person sets, 20:30 to 03:00, 22:00 at first. Pewit does not say it is over |

- **When.** 15, 30 or 45 minutes before the end, once. After a sleep with the minutes that are left, when there are 5 or more. Never before a prayer has been on for 5 minutes.
- **Later** asks again after 10 minutes, twice at most and never in the last 5. The button is there only when it will ask again; otherwise it says Close. A message that is not answered is not repeated.
- **Done** ends it for the day. The tab has the same mark from the moment the prayer begins, for the prayer that is on, and takes it back. A late click never marks the next prayer.
- **Never beside a reminder.** A question and a message about a prayer are at least 5 minutes apart: it comes 5 minutes earlier when both fall together, waits 5 minutes after one that went out, and Later is not offered when it would land on one.
- **On Home** it leads from its minute until it is answered or over, before the prayer that is near, and is not counted as something that needs the person. It follows "Show on Home". A notification of macOS has no buttons, so there it waits.
- **Pause** rests all questions until a day, 15 days at most, without asking why. That day starts with its Subuh, so Isya of the evening before is still quiet after midnight.
- **What is kept:** two settings, `prayer_asked` and `prayer_pause`. The first is about the day that began with the last Subuh and is emptied at the next one; both go when nothing is asked about any more. Neither is exported or told to agents.
- **A mark is about the prayer and its day,** so it holds after a flight or a corrected time. What was asked is about the end, so the same prayer with another end, two hours away, is asked about again.
- **Edges with a test:** a whole day, Done early and taken back, Later twice, a slow click, a sleep over the question, midnight before Isya's hour, a reminder in the same minute, a pause, WIB to WIT.

**A meeting over a prayer** (21K, D-178, D-192): "Maghrib 18:14", "During Weekly sync, 17:30 to 18:30". Off until a prayer is picked in Settings, and offered there only while the calendar is on. It names both and suggests nothing.

- **Which meetings.** One that has begun before the prayer and ends after it began. Not whole days, not over 4 hours, not cancelled or declined ones. All chosen prayers in it are in one message.
- **When.** 10 minutes before it starts, or at once when it is put on the calendar later than that. Never after it has started. Once per meeting, also when it is on two calendars.
- **Changes.** The calendar is read again right before the message, so a moved, shortened or deleted meeting is not announced as it was. One that was announced and then moves by less than 12 hours is not said again. A message held back by the open panel is dropped when the calendar says something else by then.
- **When the calendar is read for this:** at start, after a wake, when macOS says it changed (every 10 seconds at most), when a choice or the times change, before a message, and every 11 hours, because 12 hours were read.
- **What is kept:** the setting `prayer_meetings`, with the id and the start of what was announced, for about a day. No title. It goes when the choice or the calendar is turned off, and is not exported.
- **On Home** the headline of a meeting has a second line with its prayers. It follows "Show on Home".
- **Edges with a test:** begins or ends with the prayer, exactly 4 hours, moved before and after the message, shortened, made longer, deleted without a word from macOS, a repeating one and an occurrence changed apart, no id, a calendar that keeps changing.

**Jumat** (22I, D-205, D-213). On Fridays, by the city's clock, Dzuhur is called Jumat: tab, Home, closed notch, messages, the question, a meeting. A switch turns it off. Only the name
changes: the prayer that is picked, marked and remembered is still Dzuhur, and Settings calls it that.

**Ramadan** (22I, D-205, D-213). The tab counts down to imsak in the night and to Maghrib ("Buka puasa") in the day, with the next prayer on a line of its own. Home has the same under its headline. The closed notch
also counts the last 10 minutes before imsak, and calls Maghrib "Buka puasa". The times are the stored ones; there is no new request.

- **When it begins** is what the person says. The calendar of macOS (Umm al-Qura) gives a day, for 2027 Monday 8 February with 29 days, so the last day of fasting is 8 March, as Muhammadiyah has it. Kemenag expects 30 days, until 9 March, and decides shortly before; Settings can move the last day.
- **One question,** from five days before, between 09:00 and 21:00 where the city is: "Fasting Monday?", with Yes and Next day. It is said once a year. Without an answer it waits in the tab, on Home (with "Show on Home") and in Settings.
- **Without an answer nothing about Ramadan is shown or said.** After it, Settings can move the first day (one day before the calendar's to two after) and the last (29 or 30 days), or turn it all off.
- **A later first day** keeps the last day of the calendar, unless the month would then have fewer than 29 days.
- **The night before the first day** counts to imsak already; the evening of the last day does not.
- **Reminders,** both off until picked: 10, 30 or 60 minutes before imsak, and at Maghrib. Imsak is never announced after it began. "Time to break the fast" takes the place of "It is time for Maghrib", so it is said once. They follow the
  rules of the others: never twice, never late, true when they show.
- **What is kept:** the setting `prayer_ramadan` with the day that was asked about and the answer. It is not exported.
- **Edges with a test:** every minute from two days before to two days after, in both languages; midnight; the first and the last day; WIB to WIT; a year that is only an estimate.

**Words.** Indonesian: Subuh, Dzuhur, Jumat, Ashar, Maghrib, Isya, Terbit, Imsak, Buka puasa. English: Fajr, Dhuhr, Jumuah, Asr, Maghrib, Isha, Sunrise, Imsak, Iftar.

**For everyone.** The arc is one picture for VoiceOver with a list of times behind it; "next" is said in words as well as in ember; nothing moves under Reduce Motion.

## Edge cases that need a test

First start without a connection; a stop after each month; `429`, `500`, HTML instead of JSON, an answer for another place, a month with a day missing; the city changed during a download;
31 December to 1 January; 29 February; after Isya; the Mac in another zone than the city; the clock set back; asleep over a prayer; a restored backup from last year; the service gone for good.
