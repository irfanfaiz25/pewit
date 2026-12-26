//! The real transport to the share service (D-078): a few HTTPS calls with `reqwest`. It is the only place in
//! Pewit that talks to the share service, and the only network code besides the update check.
//!
//! What it sends: the encrypted blob and, for a change, the delete token. What it never sends: a cookie, a
//! referrer, the key, or anything about the person. The client is built on the first use, so a Pewit that never
//! shares loads nothing of this.

use std::io::Read;
use std::sync::Mutex;
use std::time::Duration;

use reqwest::blocking::Client;
use reqwest::redirect::Policy;
use serde::Deserialize;

use super::share::{Created, Mark, Marks, ShareTransport, Terms, TransportError};
use crate::domain::share_crypto::from_base64url;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const TIMEOUT: Duration = Duration::from_secs(30);
/// The service's answers are tiny; anything bigger is not from it.
const MAX_ANSWER: u64 = 4096;
/// All answers of a link: at most 500 of about 1.4 KB each.
const MAX_MARKS_BODY: u64 = 1024 * 1024;
/// Turns the answers of readers on (the hash of the mark token) or off (`none`), see D-157.
const MARK_HEADER: &str = "x-pewit-mark-hash";

pub struct HttpTransport {
    base: String,
    /// Built on the first call.
    client: Mutex<Option<Client>>,
    allow_http: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreatedBody {
    id: String,
    delete_token: String,
    expires_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExtendedBody {
    expires_at: i64,
}

#[derive(Deserialize)]
struct MarksBody {
    marks: Vec<MarkBody>,
}

#[derive(Deserialize)]
struct MarkBody {
    key: String,
    answer: String,
    at: i64,
    rev: String,
}

/// What the service sent back: the status, the ETag and the body.
struct Reply {
    status: u16,
    tag: Option<String>,
    body: Vec<u8>,
}

fn is_hex(text: &str, length: usize) -> bool {
    text.len() == length && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

impl HttpTransport {
    /// `base` is the service's address, for example `https://share.pewit.my.id`. Only HTTPS is spoken.
    pub fn new(base: &str) -> Self {
        Self {
            base: base.trim_end_matches('/').to_owned(),
            client: Mutex::new(None),
            allow_http: false,
        }
    }

    #[cfg(test)]
    fn plain_http_for_tests(base: &str) -> Self {
        Self {
            allow_http: true,
            ..Self::new(base)
        }
    }

    fn client(&self) -> Result<Client, TransportError> {
        let mut slot = self
            .client
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(client) = slot.as_ref() {
            return Ok(client.clone());
        }
        // The provider the updater also uses; `reqwest` is built without one. Failing only means one is set.
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            // The same call the updater makes. The note says the provider has no post-quantum key exchange,
            // which the share service does not offer either; the data is end-to-end encrypted on top anyway.
            #[allow(deprecated)]
            let provider = rustls::crypto::ring::default_provider();
            let _ = provider.install_default();
        }
        let client = Client::builder()
            .user_agent(concat!("Pewit/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(TIMEOUT)
            .https_only(!self.allow_http)
            // The service never redirects; a redirect would be someone else answering.
            .redirect(Policy::none())
            .referer(false)
            .build()
            .map_err(|_| TransportError::Offline)?;
        *slot = Some(client.clone());
        Ok(client)
    }

    fn send(
        &self,
        request: impl FnOnce(&Client) -> reqwest::blocking::RequestBuilder,
    ) -> Result<(u16, Vec<u8>), TransportError> {
        self.exchange(MAX_ANSWER, request)
            .map(|reply| (reply.status, reply.body))
    }

    /// Sends a request and reads at most `limit` bytes of the answer.
    fn exchange(
        &self,
        limit: u64,
        request: impl FnOnce(&Client) -> reqwest::blocking::RequestBuilder,
    ) -> Result<Reply, TransportError> {
        let client = self.client()?;
        // Any failure before an answer (no network, DNS, TLS, a timeout) is "unreachable".
        let response = request(&client)
            .send()
            .map_err(|_| TransportError::Offline)?;
        let status = response.status().as_u16();
        let tag = response
            .headers()
            .get("etag")
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        let mut body = Vec::new();
        response
            .take(limit)
            .read_to_end(&mut body)
            .map_err(|_| TransportError::Offline)?;
        Ok(Reply { status, tag, body })
    }

    /// What the status of a request about a picture or an answer means. A 404 is "gone" only when the link itself is gone
    /// too: a service from before Phase 19 (after a rollback) knows no such address and says 404 as well, and forgetting
    /// a link means losing the only token that can take it back.
    fn classify_part(&self, id: &str, status: u16) -> Result<(), TransportError> {
        let said = classify(status);
        if said != Err(TransportError::Gone) {
            return said;
        }
        let url = format!("{}/api/v1/shares/{id}", self.base);
        classify(self.exchange(1, |client| client.get(&url))?.status)?;
        Err(TransportError::Busy)
    }
}

/// What an HTTP status means to Pewit.
fn classify(status: u16) -> Result<(), TransportError> {
    match status {
        200..=299 => Ok(()),
        404 => Err(TransportError::Gone),
        // 409: something else changed the link in the same moment; the next try sees that.
        408 | 409 | 429 | 500..=599 => Err(TransportError::Busy),
        _ => Err(TransportError::Refused),
    }
}

fn bearer(token: &str) -> String {
    format!("Bearer {token}")
}

/// A request with an encrypted blob as its body.
fn with_blob(
    request: reqwest::blocking::RequestBuilder,
    blob: &[u8],
) -> reqwest::blocking::RequestBuilder {
    request
        .header("content-type", "application/octet-stream")
        .body(blob.to_vec())
}

impl ShareTransport for HttpTransport {
    fn create(
        &self,
        blob: &[u8],
        days: u32,
        mark: Option<&str>,
    ) -> Result<Created, TransportError> {
        let url = format!("{}/api/v1/shares?expiresInDays={days}", self.base);
        let (status, body) = self.send(|client| {
            let request = with_blob(client.post(&url), blob);
            match mark {
                Some(hash) => request.header(MARK_HEADER, hash),
                None => request,
            }
        })?;
        classify(status)?;
        let parsed: CreatedBody =
            serde_json::from_slice(&body).map_err(|_| TransportError::Refused)?;
        Ok(Created {
            id: parsed.id,
            delete_token: parsed.delete_token,
            expires_at: parsed.expires_at,
        })
    }

    fn update(
        &self,
        id: &str,
        token: &str,
        blob: &[u8],
        terms: Terms<'_>,
    ) -> Result<Option<i64>, TransportError> {
        let mut url = format!("{}/api/v1/shares/{id}", self.base);
        if let Some(days) = terms.days {
            url.push_str(&format!("?expiresInDays={days}"));
        }
        let (status, body) = self.send(|client| {
            let request = with_blob(client.put(&url), blob).header("authorization", bearer(token));
            match terms.mark {
                Some(hash) => request.header(MARK_HEADER, hash),
                None => request,
            }
        })?;
        classify(status)?;
        // The text was replaced, whatever the answer says about the end.
        Ok(serde_json::from_slice::<ExtendedBody>(&body)
            .ok()
            .map(|parsed| parsed.expires_at))
    }

    fn extend(&self, id: &str, token: &str, days: u32) -> Result<i64, TransportError> {
        let url = format!("{}/api/v1/shares/{id}?expiresInDays={days}", self.base);
        let (status, body) =
            self.send(|client| client.patch(&url).header("authorization", bearer(token)))?;
        classify(status)?;
        let parsed: ExtendedBody =
            serde_json::from_slice(&body).map_err(|_| TransportError::Refused)?;
        Ok(parsed.expires_at)
    }

    fn delete(&self, id: &str, token: &str) -> Result<(), TransportError> {
        let url = format!("{}/api/v1/shares/{id}", self.base);
        let (status, _) =
            self.send(|client| client.delete(&url).header("authorization", bearer(token)))?;
        classify(status)
    }

    fn put_file(
        &self,
        id: &str,
        token: &str,
        file: &str,
        blob: &[u8],
    ) -> Result<(), TransportError> {
        let url = format!("{}/api/v1/shares/{id}/files/{file}", self.base);
        let (status, _) = self.send(|client| {
            with_blob(client.put(&url), blob).header("authorization", bearer(token))
        })?;
        self.classify_part(id, status)
    }

    fn delete_file(&self, id: &str, token: &str, file: &str) -> Result<(), TransportError> {
        let url = format!("{}/api/v1/shares/{id}/files/{file}", self.base);
        let (status, _) =
            self.send(|client| client.delete(&url).header("authorization", bearer(token)))?;
        self.classify_part(id, status)
    }

    fn read_marks(&self, id: &str, tag: Option<&str>) -> Result<Marks, TransportError> {
        let url = format!("{}/api/v1/shares/{id}/marks", self.base);
        let reply = self.exchange(MAX_MARKS_BODY, |client| {
            let request = client.get(&url);
            match tag {
                Some(tag) => request.header("if-none-match", tag),
                None => request,
            }
        })?;
        if reply.status == 304 {
            return Ok(Marks::Same);
        }
        self.classify_part(id, reply.status)?;
        let parsed: MarksBody =
            serde_json::from_slice(&reply.body).map_err(|_| TransportError::Refused)?;
        // The key goes into an address again, so only one that Pewit made counts.
        let list = parsed
            .marks
            .into_iter()
            .filter(|mark| is_hex(&mark.key, 16) && is_hex(&mark.rev, 32))
            .map(|mark| Mark {
                blob: from_base64url(&mark.answer).unwrap_or_default(),
                key: mark.key,
                at: mark.at,
                rev: mark.rev,
            })
            .collect();
        Ok(Marks::Now {
            tag: reply.tag,
            list,
        })
    }

    fn delete_mark(&self, id: &str, token: &str, key: &str) -> Result<(), TransportError> {
        let url = format!("{}/api/v1/shares/{id}/marks/{key}", self.base);
        let (status, _) =
            self.send(|client| client.delete(&url).header("authorization", bearer(token)))?;
        self.classify_part(id, status)
    }
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;
    use std::thread;

    use super::*;

    /// What the mock service saw of one request.
    #[derive(Debug)]
    struct Seen {
        line: String,
        headers: Vec<(String, String)>,
        body: Vec<u8>,
    }

    impl Seen {
        fn header(&self, name: &str) -> Option<&str> {
            self.headers
                .iter()
                .find(|(key, _)| key.eq_ignore_ascii_case(name))
                .map(|(_, value)| value.as_str())
        }
    }

    /// A one-request HTTP server on localhost that answers `reply` and reports what it received.
    fn serve(reply: &'static str) -> (String, mpsc::Receiver<Seen>) {
        serve_all(vec![reply])
    }

    /// The same for one request after the other.
    fn serve_all(replies: Vec<&'static str>) -> (String, mpsc::Receiver<Seen>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            for reply in replies {
                let (stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let mut headers = Vec::new();
                let mut length = 0;
                loop {
                    let mut header = String::new();
                    reader.read_line(&mut header).unwrap();
                    let header = header.trim_end().to_owned();
                    if header.is_empty() {
                        break;
                    }
                    if let Some((name, value)) = header.split_once(':') {
                        if name.eq_ignore_ascii_case("content-length") {
                            length = value.trim().parse().unwrap();
                        }
                        headers.push((name.to_owned(), value.trim().to_owned()));
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                tx.send(Seen {
                    line: line.trim_end().to_owned(),
                    headers,
                    body,
                })
                .unwrap();
                let mut stream = stream;
                stream.write_all(reply.as_bytes()).unwrap();
            }
        });
        (base, rx)
    }

    const CREATED: &str = "HTTP/1.1 201 Created\r\ncontent-type: application/json\r\ncontent-length: 78\r\nconnection: close\r\n\r\n{\"id\":\"AAAAAAAAAAAAAAAAAAAAAA\",\"deleteToken\":\"BBBB\",\"expiresAt\":1800000000000}";

    fn status_only(code: &str) -> &'static str {
        Box::leak(
            format!("HTTP/1.1 {code}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
                .into_boxed_str(),
        )
    }

    #[test]
    fn a_create_posts_the_blob_with_the_expiry_and_reads_the_answer() {
        let (base, seen) = serve(CREATED);
        let created = HttpTransport::plain_http_for_tests(&base)
            .create(&[1, 2, 3, 4], 7, None)
            .unwrap();
        assert_eq!(created.id, "AAAAAAAAAAAAAAAAAAAAAA");
        assert_eq!(created.delete_token, "BBBB");
        assert_eq!(created.expires_at, 1_800_000_000_000);

        let seen = seen.recv().unwrap();
        assert_eq!(seen.line, "POST /api/v1/shares?expiresInDays=7 HTTP/1.1");
        assert_eq!(seen.body, [1, 2, 3, 4]);
        assert_eq!(
            seen.header("content-type"),
            Some("application/octet-stream")
        );
        assert!(
            seen.header("user-agent")
                .is_some_and(|agent| agent.starts_with("Pewit/"))
        );
        // Nothing that identifies the person or the page.
        for name in ["cookie", "referer", "authorization", "origin"] {
            assert_eq!(seen.header(name), None, "{name}");
        }
    }

    #[test]
    fn an_update_puts_the_blob_with_the_token_and_a_delete_sends_only_the_token() {
        let (base, seen) = serve(status_only("200 OK"));
        HttpTransport::plain_http_for_tests(&base)
            .update("ID", "TOKEN", &[9, 9], Terms::default())
            .unwrap();
        let put = seen.recv().unwrap();
        assert_eq!(put.line, "PUT /api/v1/shares/ID HTTP/1.1");
        assert_eq!(put.header("authorization"), Some("Bearer TOKEN"));
        assert_eq!(put.body, [9, 9]);

        let (base, seen) = serve(status_only("204 No Content"));
        HttpTransport::plain_http_for_tests(&base)
            .delete("ID", "TOKEN")
            .unwrap();
        let delete = seen.recv().unwrap();
        assert_eq!(delete.line, "DELETE /api/v1/shares/ID HTTP/1.1");
        assert_eq!(delete.header("authorization"), Some("Bearer TOKEN"));
        assert!(delete.body.is_empty());
    }

    #[test]
    fn an_extension_patches_with_the_token_and_no_body_and_reads_the_new_end() {
        let reply = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 27\r\nconnection: close\r\n\r\n{\"expiresAt\":1800000000000}";
        let (base, seen) = serve(reply);
        let end = HttpTransport::plain_http_for_tests(&base)
            .extend("ID", "TOKEN", 30)
            .unwrap();
        assert_eq!(end, 1_800_000_000_000);
        let patch = seen.recv().unwrap();
        assert_eq!(
            patch.line,
            "PATCH /api/v1/shares/ID?expiresInDays=30 HTTP/1.1"
        );
        assert_eq!(patch.header("authorization"), Some("Bearer TOKEN"));
        assert!(patch.body.is_empty());

        // A success without a readable answer is not trusted.
        let (base, _seen) = serve(status_only("200 OK"));
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).extend("ID", "T", 7),
            Err(TransportError::Refused)
        );
        let (base, _seen) = serve(status_only("404 Not Found"));
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).extend("ID", "T", 7),
            Err(TransportError::Gone)
        );
    }

    #[test]
    fn statuses_mean_what_pewit_needs_them_to() {
        assert_eq!(classify(200), Ok(()));
        assert_eq!(classify(201), Ok(()));
        assert_eq!(classify(204), Ok(()));
        assert_eq!(classify(404), Err(TransportError::Gone));
        for busy in [408, 409, 429, 500, 502, 503, 599] {
            assert_eq!(classify(busy), Err(TransportError::Busy), "{busy}");
        }
        for refused in [301, 302, 400, 401, 403, 405, 413, 415] {
            assert_eq!(classify(refused), Err(TransportError::Refused), "{refused}");
        }
    }

    #[test]
    fn the_answers_of_a_real_call_are_classified() {
        for (code, expected) in [
            ("404 Not Found", Err(TransportError::Gone)),
            ("409 Conflict", Err(TransportError::Busy)),
            ("429 Too Many Requests", Err(TransportError::Busy)),
            ("503 Service Unavailable", Err(TransportError::Busy)),
            ("403 Forbidden", Err(TransportError::Refused)),
        ] {
            let (base, _seen) = serve(status_only(code));
            let result = HttpTransport::plain_http_for_tests(&base).update(
                "ID",
                "T",
                &[1],
                Terms::default(),
            );
            assert_eq!(result, expected, "{code}");
        }
    }

    #[test]
    fn a_link_of_findings_says_who_may_answer_and_how_long_it_stays() {
        let (base, seen) = serve(CREATED);
        HttpTransport::plain_http_for_tests(&base)
            .create(&[1], 1, Some("HASH"))
            .unwrap();
        assert_eq!(seen.recv().unwrap().header(MARK_HEADER), Some("HASH"));

        let (base, seen) = serve(
            "HTTP/1.1 200 OK\r\ncontent-length: 27\r\nconnection: close\r\n\r\n{\"expiresAt\":1800000000000}",
        );
        let terms = Terms {
            mark: Some("none"),
            days: Some(30),
        };
        let ends = HttpTransport::plain_http_for_tests(&base).update("ID", "T", &[1], terms);
        assert_eq!(ends, Ok(Some(1_800_000_000_000)));
        let put = seen.recv().unwrap();
        assert_eq!(put.line, "PUT /api/v1/shares/ID?expiresInDays=30 HTTP/1.1");
        assert_eq!(put.header(MARK_HEADER), Some("none"));
    }

    #[test]
    fn a_picture_is_put_and_removed_under_its_link() {
        let (base, seen) = serve(status_only("204 No Content"));
        HttpTransport::plain_http_for_tests(&base)
            .put_file("ID", "TOKEN", "FILE", &[7, 7])
            .unwrap();
        let put = seen.recv().unwrap();
        assert_eq!(put.line, "PUT /api/v1/shares/ID/files/FILE HTTP/1.1");
        assert_eq!(put.header("authorization"), Some("Bearer TOKEN"));
        assert_eq!(put.body, [7, 7]);

        let (base, seen) = serve(status_only("204 No Content"));
        HttpTransport::plain_http_for_tests(&base)
            .delete_file("ID", "TOKEN", "FILE")
            .unwrap();
        let delete = seen.recv().unwrap();
        assert_eq!(delete.line, "DELETE /api/v1/shares/ID/files/FILE HTTP/1.1");
        assert_eq!(delete.header("authorization"), Some("Bearer TOKEN"));
    }

    #[test]
    fn answers_are_read_with_the_tag_of_the_last_time_and_removed_by_key() {
        let rev = "0".repeat(32);
        let key = "a1b2c3d4e5f60718";
        let body = format!(
            r#"{{"marks":[{{"key":"{key}","answer":"AQID","at":5,"rev":"{rev}"}},{{"key":"../../x","answer":"AQID","at":5,"rev":"{rev}"}}]}}"#
        );
        let reply = format!(
            "HTTP/1.1 200 OK\r\netag: \"abc\"\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        );
        let (base, seen) = serve(Box::leak(reply.into_boxed_str()));
        let read = HttpTransport::plain_http_for_tests(&base).read_marks("ID", None);
        let one = Mark {
            key: key.into(),
            blob: vec![1, 2, 3],
            at: 5,
            rev,
        };
        assert_eq!(
            read,
            Ok(Marks::Now {
                tag: Some("\"abc\"".into()),
                list: vec![one],
            }),
            "a key that Pewit did not make is left out"
        );
        let get = seen.recv().unwrap();
        assert_eq!(get.line, "GET /api/v1/shares/ID/marks HTTP/1.1");
        assert_eq!(get.header("if-none-match"), None);
        assert_eq!(get.header("authorization"), None);

        let (base, seen) = serve(status_only("304 Not Modified"));
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).read_marks("ID", Some("\"abc\"")),
            Ok(Marks::Same)
        );
        assert_eq!(
            seen.recv().unwrap().header("if-none-match"),
            Some("\"abc\"")
        );

        let (base, seen) = serve(status_only("204 No Content"));
        HttpTransport::plain_http_for_tests(&base)
            .delete_mark("ID", "TOKEN", key)
            .unwrap();
        let delete = seen.recv().unwrap();
        assert_eq!(
            delete.line,
            format!("DELETE /api/v1/shares/ID/marks/{key} HTTP/1.1")
        );
        assert_eq!(delete.header("authorization"), Some("Bearer TOKEN"));
    }

    #[test]
    fn a_full_page_of_answers_fits_and_what_is_not_one_is_refused() {
        let mark = format!(
            r#"{{"key":"a1b2c3d4e5f60718","answer":"{}","at":1797500000000,"rev":"{}"}}"#,
            "A".repeat(1368),
            "f".repeat(32)
        );
        let body = format!(r#"{{"marks":[{}]}}"#, vec![mark; 500].join(","));
        let reply = |body: &str| -> &'static str {
            let text = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            Box::leak(text.into_boxed_str())
        };
        let (base, _seen) = serve(reply(&body));
        match HttpTransport::plain_http_for_tests(&base).read_marks("ID", None) {
            Ok(Marks::Now { list, .. }) => assert_eq!(list.len(), 500),
            other => panic!("{other:?}"),
        }
        let (base, _seen) = serve(reply("not json"));
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).read_marks("ID", None),
            Err(TransportError::Refused)
        );
    }

    #[test]
    fn an_unknown_address_is_no_reason_to_forget_a_link() {
        let missing = || status_only("404 Not Found");
        // A picture or the answers are not there, and neither is the link.
        let (base, seen) = serve_all(vec![missing(), missing()]);
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).read_marks("ID", None),
            Err(TransportError::Gone)
        );
        seen.recv().unwrap();
        assert_eq!(seen.recv().unwrap().line, "GET /api/v1/shares/ID HTTP/1.1");
        // A service that was rolled back: the link is there.
        let (base, _seen) = serve_all(vec![missing(), status_only("200 OK")]);
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).read_marks("ID", None),
            Err(TransportError::Busy)
        );
        let (base, _seen) = serve_all(vec![missing(), status_only("200 OK")]);
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).put_file("ID", "T", "FILE", &[1]),
            Err(TransportError::Busy)
        );
    }

    #[test]
    fn a_redirect_is_not_followed() {
        let (base, _seen) = serve(
            "HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:1/elsewhere\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
        );
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).delete("ID", "T"),
            Err(TransportError::Refused)
        );
    }

    #[test]
    fn a_created_answer_that_is_not_what_the_service_sends_is_refused() {
        let (base, _seen) = serve(
            "HTTP/1.1 201 Created\r\ncontent-length: 9\r\nconnection: close\r\n\r\nnot json!",
        );
        assert_eq!(
            HttpTransport::plain_http_for_tests(&base).create(&[1], 7, None),
            Err(TransportError::Refused)
        );
    }

    #[test]
    fn nothing_listening_is_unreachable() {
        // Bind a port, then free it, so connecting to it is refused.
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let transport = HttpTransport::plain_http_for_tests(&format!("http://127.0.0.1:{port}"));
        assert_eq!(
            transport.create(&[1], 7, None),
            Err(TransportError::Offline)
        );
        assert_eq!(
            transport.update("ID", "T", &[1], Terms::default()),
            Err(TransportError::Offline)
        );
        assert_eq!(transport.delete("ID", "T"), Err(TransportError::Offline));
    }

    #[test]
    fn plain_http_is_never_spoken_by_the_real_transport() {
        let (base, seen) = serve(status_only("204 No Content"));
        // `new` is what the app uses: it refuses an http address without sending anything.
        assert_eq!(
            HttpTransport::new(&base).delete("ID", "T"),
            Err(TransportError::Offline)
        );
        assert!(seen.recv_timeout(Duration::from_millis(300)).is_err());
    }

    /// The real thing, end to end: Pewit's services with the real transport against the dev service
    /// (`share-dev.pewit.my.id`), checked by reading back from it what the viewer would read. Run by hand:
    /// `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml dev_service -- --ignored`.
    #[test]
    #[ignore = "talks to share-dev.pewit.my.id; run by hand"]
    fn dev_service_makes_updates_and_takes_back_a_real_link() {
        use std::sync::Arc;

        use crate::domain::model::{NewNote, NewSpace};
        use crate::domain::share::{ShareKind, parse_link};
        use crate::domain::share_crypto;
        use crate::services::testing::fixture;

        let (services, _clock) = fixture();
        let services = services
            .with_share_transport(Arc::new(HttpTransport::new(crate::domain::share::DEV_HOST)));
        let space = services
            .spaces_create(NewSpace {
                name: "Dev".into(),
                color: None,
            })
            .unwrap()
            .id;
        let note = services
            .notes_create(NewNote {
                space_id: space,
                title: Some("From Rust".into()),
                body: Some("# Hello\n\nmade by the real transport".into()),
            })
            .unwrap();

        let share = services.share_create(ShareKind::Note, &note.id, 1).unwrap();
        let (id, key) = parse_link(&services.share_link(&share.id).unwrap()).unwrap();
        let key = share_crypto::from_base64url(&key).unwrap();
        let read = |what: &str| -> serde_json::Value {
            let response = reqwest::blocking::get(format!(
                "{}/api/v1/shares/{id}",
                crate::domain::share::DEV_HOST
            ))
            .unwrap_or_else(|e| panic!("{what}: {e}"));
            assert_eq!(response.status().as_u16(), 200, "{what}");
            let blob = response.bytes().unwrap();
            serde_json::from_slice(&share_crypto::open(&key, &blob).unwrap()).unwrap()
        };
        assert_eq!(
            read("created")["markdown"],
            "# Hello\n\nmade by the real transport"
        );

        services
            .notes_update(
                &note.id,
                crate::domain::model::NotePatch {
                    body: Some("second".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        services.share_update(&share.id).unwrap();
        assert_eq!(read("updated")["markdown"], "second");

        services.share_revoke(&share.id).unwrap();
        assert!(services.shares_list().unwrap().is_empty());
        let gone = reqwest::blocking::get(format!(
            "{}/api/v1/shares/{id}",
            crate::domain::share::DEV_HOST
        ))
        .unwrap();
        assert_eq!(gone.status().as_u16(), 404);
    }
}
