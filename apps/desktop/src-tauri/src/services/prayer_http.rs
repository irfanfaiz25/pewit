//! Prayer times from myQuran (D-168), which passes on those of the Ministry of Religious Affairs. The only place in Pewit that
//! talks to it. What it sends: the id of the city and a month. The client is built on the first use, so a Pewit without prayer
//! times loads nothing of this.

use std::collections::BTreeMap;
use std::io::Read;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use reqwest::blocking::Client;
use serde::Deserialize;

use super::http;
use super::prayer::{PrayerSource, SourceError};
use crate::domain::prayer::answer::{Answer, AnswerDay};
use crate::domain::prayer::month::Month;
use crate::domain::prayer::place::PrayerPlace;

const HOST: &str = "https://api.myquran.com";
/// Generous, since nobody waits for one month: on the author's slow line a connection alone took 7 seconds.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const TIMEOUT: Duration = Duration::from_secs(30);
/// A month is about 6 KB; anything much bigger is not one.
const MAX_ANSWER: u64 = 64 * 1024;

pub struct MyQuran {
    base: String,
    /// Built on the first call.
    client: Mutex<Option<Client>>,
    allow_http: bool,
}

#[derive(Deserialize)]
struct Body {
    data: Schedule,
}

#[derive(Deserialize)]
struct Schedule {
    id: String,
    kabko: String,
    prov: String,
    jadwal: BTreeMap<String, Times>,
}

#[derive(Deserialize)]
struct Times {
    imsak: String,
    subuh: String,
    terbit: String,
    dhuha: String,
    dzuhur: String,
    ashar: String,
    maghrib: String,
    isya: String,
}

/// How it says that it has nothing for this month, with status 404.
#[derive(Deserialize)]
struct Nothing {
    status: bool,
}

impl MyQuran {
    pub fn new() -> Self {
        Self {
            base: HOST.to_owned(),
            client: Mutex::new(None),
            allow_http: false,
        }
    }

    #[cfg(test)]
    fn plain_http_for_tests(base: &str) -> Self {
        Self {
            base: base.to_owned(),
            allow_http: true,
            ..Self::new()
        }
    }

    fn client(&self) -> Result<Client, SourceError> {
        let mut slot = self.client.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(client) = slot.as_ref() {
            return Ok(client.clone());
        }
        let client =
            http::client(CONNECT_TIMEOUT, TIMEOUT, self.allow_http).ok_or(SourceError::Offline)?;
        *slot = Some(client.clone());
        Ok(client)
    }
}

impl PrayerSource for MyQuran {
    fn name(&self) -> &'static str {
        "myquran"
    }

    fn month(&self, place: &PrayerPlace, month: Month) -> Result<Answer, SourceError> {
        let url = format!(
            "{}/v3/sholat/jadwal/{}/{}",
            self.base,
            place.id,
            month.text()
        );
        // Any failure before an answer (no network, DNS, TLS, a timeout) is "unreachable".
        let response = self
            .client()?
            .get(&url)
            .send()
            .map_err(|_| SourceError::Offline)?;
        let status = response.status().as_u16();
        if status == 429 {
            let wait = response
                .headers()
                .get("retry-after")
                .and_then(|value| value.to_str().ok())
                .and_then(|text| text.trim().parse().ok())
                .map(Duration::from_secs);
            return Err(SourceError::Limited(wait));
        }
        let mut body = Vec::new();
        response
            .take(MAX_ANSWER + 1)
            .read_to_end(&mut body)
            .map_err(|_| SourceError::Offline)?;
        if body.len() as u64 > MAX_ANSWER {
            return Err(SourceError::Refused);
        }
        match status {
            200 => read(&body).ok_or(SourceError::Refused),
            // Only when the service itself says so: a 404 of something in between is a failure.
            404 if serde_json::from_slice::<Nothing>(&body).is_ok_and(|body| !body.status) => {
                Err(SourceError::Missing)
            }
            _ => Err(SourceError::Refused),
        }
    }
}

/// The answer in Pewit's words. Whether it is right is decided in `domain/prayer/answer.rs`.
fn read(body: &[u8]) -> Option<Answer> {
    let Body { data } = serde_json::from_slice(body).ok()?;
    Some(Answer {
        place_id: data.id,
        name: data.kabko,
        province: data.prov,
        days: data
            .jadwal
            .into_iter()
            .map(|(date, t)| AnswerDay {
                date,
                times: [
                    t.imsak, t.subuh, t.terbit, t.dhuha, t.dzuhur, t.ashar, t.maghrib, t.isya,
                ],
            })
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use std::thread;

    use super::*;
    use crate::domain::prayer::place;

    /// One request to a server on localhost that answers `reply`: the result, and the lines it was sent.
    fn ask(reply: String) -> (Result<Answer, SourceError>, Vec<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let lines = BufReader::new(stream.try_clone().unwrap())
                .lines()
                .map_while(Result::ok)
                .take_while(|line| !line.is_empty())
                .collect::<Vec<_>>();
            tx.send(lines).unwrap();
            // The reader may stop early (a body that is too big).
            let _ = stream.write_all(reply.as_bytes());
        });
        let result = MyQuran::plain_http_for_tests(&base).month(&place::all()[0], month("2027-01"));
        (result, rx.recv().unwrap())
    }

    fn month(text: &str) -> Month {
        Month::parse(text).unwrap()
    }

    fn reply(status: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    /// As the service answered on 2026-12-27, cut to one day.
    const JANUARY: &str = r#"{"status":true,"message":"success","data":{"id":"58a2fc6ed39fd083f55d4182bf88826d","kabko":"KOTA JAKARTA","prov":"DKI JAKARTA","jadwal":{"2027-01-01":{"tanggal":"Jumat, 01/01/2027","imsak":"04:09","subuh":"04:19","terbit":"05:38","dhuha":"06:07","dzuhur":"11:59","ashar":"15:25","maghrib":"18:13","isya":"19:29"}}}}"#;

    #[test]
    fn it_asks_for_a_city_and_a_month_and_sends_nothing_else() {
        let (answer, lines) = ask(reply("200 OK", JANUARY));
        let answer = answer.unwrap();
        assert_eq!(answer.name, "KOTA JAKARTA");
        assert_eq!(answer.province, "DKI JAKARTA");
        assert_eq!(answer.days.len(), 1);
        assert_eq!(answer.days[0].date, "2027-01-01");
        assert_eq!(
            answer.days[0].times,
            [
                "04:09", "04:19", "05:38", "06:07", "11:59", "15:25", "18:13", "19:29"
            ]
        );

        assert_eq!(
            lines[0],
            format!(
                "GET /v3/sholat/jadwal/{}/2027-01 HTTP/1.1",
                place::all()[0].id
            )
        );
        let mut names: Vec<_> = lines[1..]
            .iter()
            .map(|line| line.split(':').next().unwrap().to_lowercase())
            .collect();
        names.sort();
        assert_eq!(names, ["accept", "host", "user-agent"]);
        assert!(lines.contains(&format!("user-agent: Pewit/{}", env!("CARGO_PKG_VERSION"))));
    }

    #[test]
    fn too_many_requests_says_how_long_to_wait() {
        let limited = |header: &str| {
            ask(format!(
                "HTTP/1.1 429 Too Many Requests\r\n{header}content-length: 0\r\nconnection: close\r\n\r\n"
            ))
            .0
        };
        assert_eq!(
            limited("retry-after: 42\r\n"),
            Err(SourceError::Limited(Some(Duration::from_secs(42))))
        );
        assert_eq!(limited(""), Err(SourceError::Limited(None)));
        assert_eq!(
            limited("retry-after: soon\r\n"),
            Err(SourceError::Limited(None))
        );
    }

    #[test]
    fn a_month_it_does_not_have_is_not_a_failure() {
        let nothing = r#"{"status":false,"message":"Data tidak ditemukan."}"#;
        assert_eq!(
            ask(reply("404 Not Found", nothing)).0,
            Err(SourceError::Missing)
        );
        assert_eq!(
            ask(reply("404 Not Found", "<html>no such page</html>")).0,
            Err(SourceError::Refused)
        );
    }

    #[test]
    fn anything_else_is_a_failure() {
        for (status, body) in [
            ("500 Internal Server Error", ""),
            ("200 OK", "<html>log in to this Wi-Fi</html>"),
            ("200 OK", r#"{"status":true,"data":{}}"#),
            ("302 Found", JANUARY),
        ] {
            assert_eq!(
                ask(reply(status, body)).0,
                Err(SourceError::Refused),
                "{status} {body}"
            );
        }
        let long = " ".repeat(70 * 1024) + JANUARY;
        assert_eq!(ask(reply("200 OK", &long)).0, Err(SourceError::Refused));
    }

    #[test]
    fn nothing_listening_is_unreachable_and_plain_http_is_never_spoken() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let real = MyQuran {
            base: base.clone(),
            ..MyQuran::new()
        };
        assert_eq!(
            real.month(&place::all()[0], month("2027-01")),
            Err(SourceError::Offline)
        );
        drop(listener);
        assert_eq!(
            MyQuran::plain_http_for_tests(&base).month(&place::all()[0], month("2027-01")),
            Err(SourceError::Offline)
        );
        assert!(MyQuran::new().base.starts_with("https://"));
    }
}
