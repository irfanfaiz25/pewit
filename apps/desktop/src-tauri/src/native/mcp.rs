//! The local socket the `pewit-mcp` helper talks to (Phase 14B, D-094). Only transport lives here: accept, read one
//! bounded line, answer one line. Who may call and what a tool returns are decided in `services/agents.rs` and
//! `services/agent_tools.rs`.
//!
//! The socket is `<data folder>/mcp/pewit.sock`. Its folder is made `0700` before the socket is bound, so no other
//! macOS user can reach it even for the instant before the socket itself is made `0600`. It exists only while
//! Settings → AI access is on; turning it off, or quitting, removes it. No TCP, no network.

use std::collections::HashMap;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::fs::{FileTypeExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crate::domain::agent::{
    self, Answer, CALL_TIME_LIMIT_MS, ErrorCode, MAX_CONNECTIONS, MAX_REQUEST_BYTES,
    REQUESTS_PER_MINUTE, RateLimiter, ToolError, WRITES_PER_MINUTE,
};
use crate::services::{AgentChange, Services};

/// Told about every change an agent made (14D), so windows reload and the island can say so. Runs on the call's
/// thread, after the change is saved.
pub type ChangeHook = Arc<dyn Fn(&AgentChange) + Send + Sync>;

/// A hook that does nothing, for tests and for a server nobody watches.
pub fn quiet() -> ChangeHook {
    Arc::new(|_| {})
}

/// The folder of the socket, inside the data folder.
pub const SOCKET_DIR: &str = "mcp";
/// The socket's file name.
pub const SOCKET_FILE: &str = "pewit.sock";
/// A connection that says nothing for this long is closed.
const IDLE: Duration = Duration::from_secs(120);
/// With every slot taken, a new connection waits this long for one before it is refused. A client that hung up keeps
/// its slot until its thread has seen the end of the stream, which takes a moment on a busy Mac.
const SLOT_WAIT: Duration = Duration::from_millis(500);

/// Counts the open connections.
#[derive(Default)]
struct Slots {
    taken: Mutex<usize>,
    freed: Condvar,
}

impl Slots {
    /// A slot, waiting up to `wait` for one of `max` to come free. `None` when they all stay taken.
    fn take(self: &Arc<Self>, max: usize, wait: Duration) -> Option<Slot> {
        let taken = self.taken.lock().unwrap_or_else(PoisonError::into_inner);
        let (mut taken, _) = self
            .freed
            .wait_timeout_while(taken, wait, |taken| *taken >= max)
            .unwrap_or_else(PoisonError::into_inner);
        if *taken >= max {
            return None;
        }
        *taken += 1;
        Some(Slot(Arc::clone(self)))
    }
}

/// One open connection; dropping it gives the slot back, also when its thread panics.
struct Slot(Arc<Slots>);

impl Drop for Slot {
    fn drop(&mut self) {
        *self.0.taken.lock().unwrap_or_else(PoisonError::into_inner) -= 1;
        self.0.freed.notify_one();
    }
}

pub fn socket_path(data_dir: &Path) -> PathBuf {
    data_dir.join(SOCKET_DIR).join(SOCKET_FILE)
}

/// Answers request lines. Kept apart from the socket so it can be tested without one.
pub struct Handler {
    services: Arc<Services>,
    limits: Mutex<HashMap<String, RateLimiter>>,
    /// Writes have a smaller limit of their own, on top of the one for all requests.
    write_limits: Mutex<HashMap<String, RateLimiter>>,
    on_change: ChangeHook,
    now_ms: Box<dyn Fn() -> i64 + Send + Sync>,
    time_limit: Duration,
    /// Tests hold this lock to keep a call from finishing, so a timeout is certain and does not depend on scheduling.
    #[cfg(test)]
    gate: Option<Arc<Mutex<()>>>,
}

impl Handler {
    pub fn new(services: Arc<Services>) -> Self {
        Self {
            services,
            limits: Mutex::new(HashMap::new()),
            write_limits: Mutex::new(HashMap::new()),
            on_change: quiet(),
            now_ms: Box::new(|| {
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_or(0, |elapsed| {
                        i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
                    })
            }),
            time_limit: Duration::from_millis(CALL_TIME_LIMIT_MS),
            #[cfg(test)]
            gate: None,
        }
    }

    pub fn with_hook(mut self, on_change: ChangeHook) -> Self {
        self.on_change = on_change;
        self
    }

    /// One request line in, one answer line out (without the newline).
    pub fn answer(&self, line: &str) -> String {
        match self.run(line) {
            Ok((result, limit)) => Answer::ok(result).to_line_within(limit),
            Err(error) => Answer::err(error).to_line(),
        }
    }

    /// What the tool answers, and how large the line with it may be.
    fn run(&self, line: &str) -> Result<(serde_json::Value, usize), ToolError> {
        let request = agent::parse_request(line)?;
        let scope = self.services.agent_authenticate(&request.token)?;
        if scope.first_use {
            // The first call ever: Settings can say the agent is connected.
            (self.on_change)(&AgentChange::connected(&scope));
        }
        {
            let mut limits = self.limits.lock().unwrap_or_else(PoisonError::into_inner);
            let limiter = limits.entry(scope.agent_id.clone()).or_default();
            limiter
                .allow((self.now_ms)(), REQUESTS_PER_MINUTE)
                .map_err(ToolError::rate_limited)?;
        }
        if agent::is_write(&request.tool) {
            let mut limits = self
                .write_limits
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            let limiter = limits.entry(scope.agent_id.clone()).or_default();
            limiter
                .allow((self.now_ms)(), WRITES_PER_MINUTE)
                .map_err(ToolError::rate_limited)?;
        }
        // The call runs on its own thread so a slow one cannot hold the connection past its time limit. It still
        // finishes in the background and its answer is dropped. A write that finishes late is saved and logged
        // like any other; the agent's retry with the same idempotency key gets its answer.
        let (send, receive) = mpsc::channel();
        let services = Arc::clone(&self.services);
        let on_change = Arc::clone(&self.on_change);
        let tool = request.tool.clone();
        #[cfg(test)]
        let gate = self.gate.clone();
        thread::spawn(move || {
            #[cfg(test)]
            let _held = gate.as_ref().map(|gate| {
                gate.lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
            });
            let outcome = services
                .agent_run(&scope, &tool, request.args)
                .map(|outcome| {
                    if let Some(change) = &outcome.change {
                        on_change(change);
                    }
                    outcome.result
                });
            let _ = send.send(outcome);
        });
        let outcome = receive.recv_timeout(self.time_limit).unwrap_or_else(|_| {
            Err(ToolError::new(
                ErrorCode::Timeout,
                "Pewit took too long. Try a smaller request.",
            ))
        });
        // Only the tool and the outcome are logged, never what was asked for or returned. The name is the agent's
        // text, so only a known name is written (an unknown one could be long or hold line breaks).
        if let Err(error) = &outcome {
            eprintln!(
                "mcp: {} failed: {:?}",
                agent::log_name(&request.tool),
                error.code
            );
        }
        outcome.map(|result| (result, agent::answer_limit(&request.tool)))
    }
}

/// Reads one line of at most `max` bytes. `None` at the end of the stream; an over-long line is an error.
fn read_line(reader: &mut impl BufRead, max: usize) -> io::Result<Option<String>> {
    let mut bytes = Vec::new();
    let read = reader
        .by_ref()
        .take((max + 1) as u64)
        .read_until(b'\n', &mut bytes)?;
    if read == 0 {
        return Ok(None);
    }
    if bytes.last() == Some(&b'\n') {
        bytes.pop();
    } else if bytes.len() > max {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "line too long"));
    }
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not UTF-8"))
}

fn serve(stream: UnixStream, handler: &Handler) {
    let _ = stream.set_read_timeout(Some(IDLE));
    let Ok(writer) = stream.try_clone() else {
        return;
    };
    let mut writer = io::BufWriter::new(writer);
    let mut reader = BufReader::new(stream);
    loop {
        let answer = match read_line(&mut reader, MAX_REQUEST_BYTES) {
            Ok(Some(line)) if line.trim().is_empty() => continue,
            Ok(Some(line)) => handler.answer(&line),
            Ok(None) => return,
            Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                // Say why, then hang up: the rest of the stream cannot be trusted to be in step.
                let _ = writeln!(
                    writer,
                    "{}",
                    Answer::err(ToolError::new(
                        ErrorCode::TooLarge,
                        "The request is too large or not text."
                    ))
                    .to_line()
                );
                let _ = writer.flush();
                return;
            }
            Err(_) => return,
        };
        if writeln!(writer, "{answer}")
            .and_then(|()| writer.flush())
            .is_err()
        {
            return;
        }
    }
}

/// A running server; dropping it stops it and removes the socket.
pub struct McpServer {
    path: PathBuf,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// Removes a socket left by a Pewit that crashed. Anything else at that path is left alone.
fn clear_stale(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_socket() => fs::remove_file(path),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "something that is not a socket is in the way",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

impl McpServer {
    /// Binds the socket and starts accepting connections.
    pub fn start(
        services: Arc<Services>,
        data_dir: &Path,
        on_change: ChangeHook,
    ) -> io::Result<Self> {
        let path = socket_path(data_dir);
        let dir = path.parent().unwrap_or(data_dir);
        fs::create_dir_all(dir)?;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
        clear_stale(&path)?;
        let listener = UnixListener::bind(&path)?;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;

        let stop = Arc::new(AtomicBool::new(false));
        let handler = Arc::new(Handler::new(services).with_hook(on_change));
        let slots = Arc::new(Slots::default());
        let stopping = Arc::clone(&stop);
        let thread = thread::Builder::new()
            .name("pewit-mcp".into())
            .spawn(move || {
                for incoming in listener.incoming() {
                    if stopping.load(Ordering::SeqCst) {
                        break;
                    }
                    let Ok(mut stream) = incoming else { continue };
                    let Some(slot) = slots.take(MAX_CONNECTIONS, SLOT_WAIT) else {
                        let busy = ToolError::new(
                            ErrorCode::RateLimited,
                            "Too many connections. Try again soon.",
                        );
                        let _ = writeln!(stream, "{}", Answer::err(busy).to_line());
                        continue;
                    };
                    let handler = Arc::clone(&handler);
                    thread::spawn(move || {
                        let _slot = slot;
                        serve(stream, &handler);
                    });
                }
            })?;
        Ok(Self {
            path,
            stop,
            thread: Some(thread),
        })
    }

    #[cfg(test)]
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for McpServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // Wake the accept loop so it sees the flag.
        let _ = UnixStream::connect(&self.path);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        let _ = fs::remove_file(&self.path);
    }
}

/// The server's on/off state, managed by Tauri. Settings turns it on and off; Pewit starts it when the switch was on.
#[derive(Default)]
pub struct McpControl {
    running: Mutex<Option<McpServer>>,
}

impl McpControl {
    /// Starts or stops the server to match `on`. Starting twice keeps the one that runs.
    pub fn set(
        &self,
        on: bool,
        services: &Arc<Services>,
        data_dir: &Path,
        on_change: ChangeHook,
    ) -> io::Result<()> {
        let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
        if on && running.is_none() {
            *running = Some(McpServer::start(Arc::clone(services), data_dir, on_change)?);
        } else if !on {
            running.take();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::domain::agent::AgentTool;
    use crate::domain::model::NewSpace;
    use crate::services::testing::fixture;

    struct Setup {
        services: Arc<Services>,
        token: String,
        work: String,
    }

    fn setup() -> Setup {
        let (services, _) = fixture();
        let services = Arc::new(services);
        let work = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        let token = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap()
            .token;
        Setup {
            services,
            token,
            work,
        }
    }

    fn request(token: &str, tool: &str, args: Value) -> String {
        json!({"v": 1, "token": token, "tool": tool, "args": args}).to_string()
    }

    fn parse(line: &str) -> Value {
        serde_json::from_str(line).unwrap()
    }

    #[test]
    fn a_good_request_gets_its_result_and_a_bad_one_a_code() {
        let t = setup();
        let handler = Handler::new(Arc::clone(&t.services));
        let ok = parse(&handler.answer(&request(&t.token, "spaces_list", json!({}))));
        assert_eq!(ok["ok"], true);
        assert_eq!(ok["result"]["items"][0]["id"], t.work.as_str());

        let wrong = agent::token_from_bytes(&[3; agent::TOKEN_BYTES]);
        let refused = parse(&handler.answer(&request(&wrong, "spaces_list", json!({}))));
        assert_eq!(refused["ok"], false);
        assert_eq!(refused["error"]["code"], "unauthorized");
        assert_eq!(parse(&handler.answer("{"))["error"]["code"], "invalid");
    }

    #[test]
    fn writes_have_their_own_smaller_limit_and_each_change_reaches_the_hook() {
        let t = setup();
        let agent_id = t.services.agents_list().unwrap()[0].id.clone();
        t.services
            .agent_set_tools(&agent_id, &[AgentTool::TodoAdd])
            .unwrap();
        let seen = Arc::new(Mutex::new(Vec::<AgentChange>::new()));
        let record = Arc::clone(&seen);
        let mut handler =
            Handler::new(Arc::clone(&t.services)).with_hook(Arc::new(move |change| {
                record.lock().unwrap().push(change.clone());
            }));
        handler.now_ms = Box::new(|| 1_000);
        let add = |key: usize| {
            request(
                &t.token,
                "todo_add",
                json!({"space_id": t.work, "title": format!("Todo {key}"), "idempotency_key": key.to_string()}),
            )
        };
        // A write tool that is off answers `forbidden`, and the hook hears nothing. It still counts as a write.
        let note = request(
            &t.token,
            "note_add",
            json!({"space_id": t.work, "text": "x", "idempotency_key": "n"}),
        );
        assert_eq!(parse(&handler.answer(&note))["error"]["code"], "forbidden");
        for key in 1..WRITES_PER_MINUTE {
            assert_eq!(parse(&handler.answer(&add(key)))["ok"], true, "{key}");
        }
        let limited = parse(&handler.answer(&add(WRITES_PER_MINUTE)));
        assert_eq!(limited["error"]["code"], "rate_limited");
        // Reading still works: the write limit is its own.
        assert_eq!(
            parse(&handler.answer(&request(&t.token, "spaces_list", json!({}))))["ok"],
            true
        );
        let seen = seen.lock().unwrap();
        // The agent's first call also tells the hook it connected; that is not a change to an item.
        let (connected, changes): (Vec<_>, Vec<_>) = seen
            .iter()
            .partition(|change| change.entity == crate::domain::error::Entity::Agent);
        assert_eq!(connected.len(), 1);
        assert_eq!(changes.len(), WRITES_PER_MINUTE - 1);
        assert!(changes[0].first_today && !changes[1].first_today);
    }

    #[test]
    fn each_token_has_its_own_minute_of_requests() {
        let t = setup();
        let other = t
            .services
            .agent_create("Other", std::slice::from_ref(&t.work))
            .unwrap()
            .token;
        let mut handler = Handler::new(Arc::clone(&t.services));
        handler.now_ms = Box::new(|| 1_000);
        for _ in 0..REQUESTS_PER_MINUTE {
            assert_eq!(
                parse(&handler.answer(&request(&t.token, "spaces_list", json!({}))))["ok"],
                true
            );
        }
        let limited = parse(&handler.answer(&request(&t.token, "spaces_list", json!({}))));
        assert_eq!(limited["error"]["code"], "rate_limited");
        assert!(limited["error"]["retry_after_ms"].as_i64().unwrap() > 0);
        assert_eq!(
            parse(&handler.answer(&request(&other, "spaces_list", json!({}))))["ok"],
            true
        );
    }

    #[test]
    fn a_call_over_its_time_limit_is_answered_with_timeout() {
        let t = setup();
        let mut handler = Handler::new(Arc::clone(&t.services));
        // The call is held until the test lets go, so it can never beat the limit (no race with the scheduler).
        let gate = Arc::new(Mutex::new(()));
        let held = gate.lock().unwrap();
        handler.gate = Some(Arc::clone(&gate));
        handler.time_limit = Duration::from_millis(50);
        let answer = parse(&handler.answer(&request(&t.token, "todos_list", json!({}))));
        assert_eq!(answer["error"]["code"], "timeout");
        drop(held);
    }

    #[test]
    fn a_line_is_read_up_to_its_limit_and_no_further() {
        let mut short = io::Cursor::new(b"abc\nde".to_vec());
        assert_eq!(read_line(&mut short, 10).unwrap().as_deref(), Some("abc"));
        assert_eq!(read_line(&mut short, 10).unwrap().as_deref(), Some("de"));
        assert_eq!(read_line(&mut short, 10).unwrap(), None);
        let mut long = io::Cursor::new(vec![b'x'; 20]);
        assert!(read_line(&mut long, 10).is_err());
        let mut binary = io::Cursor::new(vec![0xff, 0xfe, b'\n']);
        assert!(read_line(&mut binary, 10).is_err());
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-mcp-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn ask(path: &Path, line: &str) -> Value {
        let stream = UnixStream::connect(path).unwrap();
        let mut writer = stream.try_clone().unwrap();
        writeln!(writer, "{line}").unwrap();
        let mut reader = BufReader::new(stream);
        let mut answer = String::new();
        reader.read_line(&mut answer).unwrap();
        parse(&answer)
    }

    #[test]
    fn the_socket_is_private_answers_over_the_wire_and_goes_away_when_stopped() {
        let t = setup();
        let dir = temp_dir("wire");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let path = server.path().to_path_buf();
        let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&path), 0o600);
        assert_eq!(mode(path.parent().unwrap()), 0o700);

        let answer = ask(&path, &request(&t.token, "spaces_list", json!({})));
        assert_eq!(answer["result"]["items"][0]["name"], "Work");

        drop(server);
        assert!(!path.exists());
        assert!(UnixStream::connect(&path).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_stale_socket_is_replaced_but_a_file_in_the_way_is_not() {
        let t = setup();
        let dir = temp_dir("stale");
        let first = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        // A crash leaves the socket file behind: simulate by forgetting the server without its cleanup.
        std::mem::forget(first);
        let second = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        drop(second);

        fs::write(socket_path(&dir), "not a socket").unwrap();
        assert!(McpServer::start(Arc::clone(&t.services), &dir, quiet()).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn an_oversized_request_is_refused_and_the_connection_closed() {
        let t = setup();
        let dir = temp_dir("big");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let stream = UnixStream::connect(server.path()).unwrap();
        let mut writer = stream.try_clone().unwrap();
        let big = vec![b'x'; MAX_REQUEST_BYTES + 10];
        let _ = writer.write_all(&big);
        let _ = writer.write_all(b"\n");
        let mut reader = BufReader::new(stream);
        let mut answer = String::new();
        reader.read_line(&mut answer).unwrap();
        assert_eq!(parse(&answer)["error"]["code"], "too_large");
        answer.clear();
        assert_eq!(reader.read_line(&mut answer).unwrap(), 0);
        drop(server);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_connection_waits_for_a_slot_that_is_about_to_come_free() {
        let slots = Arc::new(Slots::default());
        let held = slots.take(1, Duration::ZERO).unwrap();
        assert!(slots.take(1, Duration::ZERO).is_none());
        let waiting = {
            let slots = Arc::clone(&slots);
            // Far longer than the test takes: it ends when the slot comes free, not when the time is up.
            thread::spawn(move || slots.take(1, Duration::from_secs(60)).is_some())
        };
        drop(held);
        assert!(waiting.join().unwrap());
        assert_eq!(*slots.taken.lock().unwrap(), 0);
    }

    #[test]
    fn a_slot_comes_back_when_its_connection_panics() {
        let slots = Arc::new(Slots::default());
        let slot = slots.take(1, Duration::ZERO).unwrap();
        let crashed = thread::spawn(move || {
            let _slot = slot;
            panic!("on purpose");
        });
        assert!(crashed.join().is_err());
        assert!(slots.take(1, Duration::ZERO).is_some());
    }

    #[test]
    fn a_connection_over_the_limit_is_refused_until_one_closes() {
        let t = setup();
        let dir = temp_dir("full");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let line = request(&t.token, "spaces_list", json!({}));
        let mut open: Vec<_> = (0..MAX_CONNECTIONS)
            .map(|_| UnixStream::connect(server.path()).unwrap())
            .collect();
        let mut refused = String::new();
        BufReader::new(UnixStream::connect(server.path()).unwrap())
            .read_line(&mut refused)
            .unwrap();
        assert_eq!(parse(&refused)["error"]["code"], "rate_limited");
        open.pop();
        let answer = ask(server.path(), &line);
        assert_eq!(answer["ok"], true, "{answer}");
        drop(open);
        drop(server);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn calls_from_several_connections_run_while_the_app_writes() {
        let t = setup();
        let dir = temp_dir("busy");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let path = server.path().to_path_buf();
        let writer = {
            let services = Arc::clone(&t.services);
            let work = t.work.clone();
            thread::spawn(move || {
                for index in 0..20 {
                    services
                        .todos_create(crate::domain::model::NewTodo {
                            space_id: work.clone(),
                            title: format!("T{index}"),
                            notes: None,
                            due_date: None,
                            due_time: None,
                        })
                        .unwrap();
                }
            })
        };
        let readers: Vec<_> = (0..3)
            .map(|_| {
                let path = path.clone();
                let token = t.token.clone();
                thread::spawn(move || {
                    for _ in 0..5 {
                        let answer =
                            ask(&path, &request(&token, "todos_list", json!({"limit": 100})));
                        assert_eq!(answer["ok"], true, "{answer}");
                    }
                })
            })
            .collect();
        writer.join().unwrap();
        for reader in readers {
            reader.join().unwrap();
        }
        let all = ask(
            &path,
            &request(&t.token, "todos_list", json!({"limit": 100})),
        );
        assert_eq!(all["result"]["items"].as_array().unwrap().len(), 20);
        drop(server);
        let _ = fs::remove_dir_all(dir);
    }

    /// The real helper (`PEWIT_MCP_HELPER`, built by `pnpm build:mcp`) against the real socket: an agent's whole path,
    /// including a hidden Space staying hidden. Skipped when the variable is not set; CI sets it.
    #[test]
    fn the_helper_reads_through_the_real_socket_when_built() {
        let Some(helper) = std::env::var_os("PEWIT_MCP_HELPER") else {
            return;
        };
        let t = setup();
        let hidden = t
            .services
            .spaces_create(NewSpace {
                name: "Hidden".into(),
                color: None,
            })
            .unwrap()
            .id;
        let dir = temp_dir("helper");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let mut child = std::process::Command::new(helper)
            .env("PEWIT_SOCKET", server.path())
            .env("PEWIT_TOKEN", &t.token)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        {
            let mut stdin = child.stdin.take().unwrap();
            for message in [
                json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}}),
                json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "spaces_list", "arguments": {}}}),
                json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "todos_list", "arguments": {"space_id": hidden}}}),
            ] {
                writeln!(stdin, "{message}").unwrap();
            }
        }
        let output = child.wait_with_output().unwrap();
        let answers: Vec<Value> = String::from_utf8(output.stdout)
            .unwrap()
            .lines()
            .map(parse)
            .collect();
        assert_eq!(
            answers[1]["result"]["structuredContent"]["items"][0]["name"],
            "Work"
        );
        assert_eq!(
            answers[1]["result"]["structuredContent"]["items"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(answers[2]["result"]["isError"], true);
        assert!(
            answers[2]["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains("(not_found)")
        );
        drop(server);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn the_control_starts_once_and_stops() {
        let t = setup();
        let dir = temp_dir("control");
        let control = McpControl::default();
        control.set(true, &t.services, &dir, quiet()).unwrap();
        control.set(true, &t.services, &dir, quiet()).unwrap();
        assert!(socket_path(&dir).exists());
        control.set(false, &t.services, &dir, quiet()).unwrap();
        assert!(!socket_path(&dir).exists());
        let _ = fs::remove_dir_all(dir);
    }

    /// A small seeded generator, so a fuzz run is the same every time and needs no new dependency.
    struct Rng(u64, Vec<String>);

    impl Rng {
        fn next(&mut self) -> u64 {
            // xorshift64*
            self.0 ^= self.0 >> 12;
            self.0 ^= self.0 << 25;
            self.0 ^= self.0 >> 27;
            self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
        }

        fn below(&mut self, n: usize) -> usize {
            usize::try_from(self.next() % (n as u64)).unwrap()
        }

        fn text(&mut self, max: usize) -> String {
            const PIECES: [&str; 12] = [
                "a", "Z", " ", "\n", "\"", "\\", "{", "}", "é", "😀", "\u{0}", "../",
            ];
            let len = self.below(max + 1);
            (0..len).map(|_| PIECES[self.below(PIECES.len())]).collect()
        }

        /// Any JSON value, nested a little.
        fn value(&mut self, depth: u32) -> Value {
            match self.below(if depth > 2 { 5 } else { 7 }) {
                0 => Value::Null,
                1 => json!(self.below(2) == 0),
                2 => json!(self.next() as i64),
                // Real ids and dates now and then, so calls get past the first checks.
                3 if !self.1.is_empty() && self.below(2) == 0 => {
                    let pick = self.below(self.1.len());
                    json!(self.1[pick].clone())
                }
                3 => json!(self.text(40)),
                4 => json!(f64::from(u32::try_from(self.below(1000)).unwrap()) / 7.0),
                5 => Value::Array((0..self.below(4)).map(|_| self.value(depth + 1)).collect()),
                _ => {
                    let mut object = serde_json::Map::new();
                    for _ in 0..self.below(5) {
                        let key = match self.below(3) {
                            0 => self.text(8),
                            _ => [
                                "space_id",
                                "id",
                                "title",
                                "text",
                                "query",
                                "limit",
                                "cursor",
                                "due",
                                "time",
                                "date",
                                "status",
                                "offset",
                                "days",
                                "kind",
                                "todo_id",
                                "request_id",
                                "share_id",
                                "idempotency_key",
                            ][self.below(18)]
                            .to_string(),
                        };
                        object.insert(key, self.value(depth + 1));
                    }
                    Value::Object(object)
                }
            }
        }

        /// Arguments shaped by the tool's own schema in `tools.json`: right names and types, odd values.
        fn shaped(&mut self, tool: &str) -> Value {
            let tools: Value =
                serde_json::from_str(include_str!("../../mcp-helper/tools.json")).unwrap();
            let Some(schema) = tools
                .as_array()
                .unwrap()
                .iter()
                .find(|item| item["name"] == tool)
            else {
                return json!({});
            };
            let mut args = serde_json::Map::new();
            let properties = schema["inputSchema"]["properties"].as_object().unwrap();
            for (name, property) in properties {
                let required = schema["inputSchema"]["required"]
                    .as_array()
                    .is_some_and(|list| list.iter().any(|item| item == name));
                if !required && self.below(2) == 0 {
                    continue;
                }
                let value = if let Some(choices) = property["enum"].as_array() {
                    choices[self.below(choices.len())].clone()
                } else if name == "idempotency_key" {
                    json!(format!("k{}", self.below(400)))
                } else if property["type"] == "integer" {
                    json!(self.below(120))
                } else if self.below(4) == 0 {
                    json!(self.text(30))
                } else {
                    let pick = self.below(self.1.len().max(1));
                    json!(self.1.get(pick).cloned().unwrap_or_default())
                };
                args.insert(name.clone(), value);
            }
            Value::Object(args)
        }

        /// A request line: mostly well formed with odd arguments, sometimes broken on purpose.
        fn line(&mut self, token: &str) -> String {
            let tool = match self.below(10) {
                0 => self.text(20),
                _ => agent::TOOL_NAMES[self.below(agent::TOOL_NAMES.len())].to_string(),
            };
            match self.below(10) {
                0 => self.text(200),
                1 => json!({"v": self.value(1), "token": token, "tool": tool, "args": {}})
                    .to_string(),
                2 => json!({"v": 1, "token": self.text(50), "tool": tool, "args": {}}).to_string(),
                3 => json!({"v": 1, "token": token, "tool": tool, "args": self.value(0), "x": 1})
                    .to_string(),
                4..=6 => {
                    json!({"v": 1, "token": token, "tool": tool, "args": self.value(0)}).to_string()
                }
                _ => {
                    let args = self.shaped(&tool);
                    json!({"v": 1, "token": token, "tool": tool, "args": args}).to_string()
                }
            }
        }
    }

    fn check_answer(answer: &str, context: &str) {
        assert!(!answer.contains('\n'), "one line: {context}");
        assert!(
            answer.len() <= agent::MAX_ANSWER_BYTES,
            "bounded: {context}"
        );
        let answer: Value =
            serde_json::from_str(answer).unwrap_or_else(|_| panic!("JSON: {context}"));
        match answer["ok"].as_bool() {
            Some(true) => assert!(answer.get("result").is_some(), "{context}"),
            Some(false) => {
                let code = answer["error"]["code"].as_str().unwrap_or_default();
                assert!(
                    [
                        "unauthorized",
                        "forbidden",
                        "not_found",
                        "invalid",
                        "conflict",
                        "rate_limited",
                        "too_large",
                        "timeout",
                        "version",
                        "internal",
                    ]
                    .contains(&code),
                    "known code {code}: {context}"
                );
                assert!(
                    !answer["error"]["message"]
                        .as_str()
                        .unwrap_or_default()
                        .is_empty()
                );
            }
            None => panic!("ok must be a boolean: {context}"),
        }
    }

    /// Thousands of odd requests: every answer is one line of JSON with a known code, nothing panics, and nothing
    /// reaches a Space outside the agent's scope, even with every write tool on.
    #[test]
    fn fuzzed_requests_get_well_formed_answers_and_never_cross_the_scope() {
        // A real (temporary) docs folder: the fuzz creates docs too.
        let (services, _, _docs) = crate::services::testing::docs_fixture();
        let services = Arc::new(services);
        let work = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap()
            .id;
        let token = services
            .agent_create("APX", std::slice::from_ref(&work))
            .unwrap()
            .token;
        let t = Setup {
            services,
            token,
            work,
        };
        let home = t
            .services
            .spaces_create(NewSpace {
                name: "Home".into(),
                color: None,
            })
            .unwrap()
            .id;
        let agent_id = t.services.agents_list().unwrap()[0].id.clone();
        let clock = Arc::new(std::sync::atomic::AtomicI64::new(0));
        let tick = Arc::clone(&clock);
        let mut handler = Handler::new(Arc::clone(&t.services));
        // Two seconds between calls, so the limits never hide a bug.
        handler.now_ms = Box::new(move || tick.fetch_add(2_000, Ordering::SeqCst));
        let work_todo = t
            .services
            .todos_create(crate::domain::model::NewTodo {
                space_id: t.work.clone(),
                title: "Seed".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
            .id;
        let home_todo = t
            .services
            .todos_create(crate::domain::model::NewTodo {
                space_id: home.clone(),
                title: "Private".into(),
                notes: None,
                due_date: None,
                due_time: None,
            })
            .unwrap()
            .id;
        let finding = |space: &str| {
            use crate::domain::findings::{FindingInput, FindingKind, page::Seen};
            let draft = t
                .services
                .findings_draft(Some(space), Seen::default(), None)
                .unwrap();
            let input = FindingInput {
                space_id: space.into(),
                project_id: None,
                kind: FindingKind::Issue,
                urgent: false,
                title: "Seen".into(),
                expected: String::new(),
                address: String::new(),
                page_title: String::new(),
                system: String::new(),
                pictures: Vec::new(),
                draft: false,
            };
            t.services.findings_save(&draft.id, input).unwrap()
        };
        let (work_finding, home_finding) = (finding(&t.work), finding(&home));
        let known = vec![
            work_finding.id,
            home_finding.id.clone(),
            t.work.clone(),
            home.clone(),
            work_todo,
            home_todo.clone(),
            "2026-12-20".into(),
            "09:30".into(),
            "Plan".into(),
        ];
        let mut rng = Rng(0x5EED_1234_ABCD_0001, known);
        let mut oks = 0;
        for round in 0..4_000 {
            if round == 1_000 {
                t.services
                    .agent_set_tools(&agent_id, &AgentTool::ALL)
                    .unwrap();
            }
            let line = rng.line(&t.token);
            let answer = handler.answer(&line);
            check_answer(&answer, &line);
            oks += usize::from(answer.starts_with("{\"ok\":true"));
        }
        // The run did reach the tools, writes included.
        let tools: std::collections::BTreeSet<AgentTool> = t
            .services
            .agent_activity_list()
            .unwrap()
            .into_iter()
            .map(|entry| entry.tool)
            .collect();
        assert!(oks > 150, "only {oks} calls succeeded");
        assert!(tools.len() >= 3, "writes reached only {tools:?}");
        assert!(!t.services.agent_activity_list().unwrap().is_empty());
        let kept = t.services.findings_get(&home_finding.id).unwrap();
        assert_eq!(kept, home_finding);
        // Whatever the fuzz added, it added in Work only.
        let hidden = |space: &str| {
            t.services
                .todos_list(&crate::domain::model::TodoQuery {
                    space_id: Some(space.into()),
                    view: crate::domain::model::TodoView::All,
                    include_done: true,
                })
                .unwrap()
                .len()
                + t.services.notes_list(Some(space)).unwrap().len()
        };
        // The hidden Space has only its own todo, still open.
        assert_eq!(hidden(&home), 1);
        let private = t
            .services
            .todos_list(&crate::domain::model::TodoQuery {
                space_id: Some(home.clone()),
                view: crate::domain::model::TodoView::All,
                include_done: true,
            })
            .unwrap();
        assert!(private[0].done_at.is_none() && private[0].id == home_todo);
        assert!(
            t.services.agent_approvals().len() <= crate::domain::approval::MAX_WAITING_PER_AGENT
        );
    }

    /// Raw bytes over the real socket (broken UTF-8, no newline, over-long lines): the server answers or hangs up,
    /// and a good request on a new connection still works after each.
    #[test]
    fn fuzzed_bytes_on_the_socket_never_stop_the_server() {
        let t = setup();
        let dir = temp_dir("fuzz");
        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let path = server.path().to_path_buf();
        let mut rng = Rng(0xF00D_CAFE_0000_0042, Vec::new());
        for _ in 0..40 {
            let stream = UnixStream::connect(&path).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut writer = stream.try_clone().unwrap();
            let len = match rng.below(4) {
                0 => MAX_REQUEST_BYTES + 1 + rng.below(1000),
                _ => rng.below(300),
            };
            let bytes: Vec<u8> = (0..len).map(|_| (rng.next() & 0xFF) as u8).collect();
            let _ = writer.write_all(&bytes);
            let _ = writer.write_all(b"\n");
            let _ = writer.shutdown(std::net::Shutdown::Write);
            let mut reader = BufReader::new(stream);
            let mut answer = String::new();
            while reader.read_line(&mut answer).unwrap_or(0) > 0 {
                check_answer(answer.trim_end(), "raw bytes");
                answer.clear();
            }
        }
        let answer = ask(&path, &request(&t.token, "spaces_list", json!({})));
        assert_eq!(answer["ok"], true);
        drop(server);
        let _ = fs::remove_dir_all(dir);
    }

    /// CPU time (ms) and resident memory (KiB) of this process, from `ps`.
    fn usage() -> (f64, u64) {
        let out = std::process::Command::new("/bin/ps")
            .args(["-o", "cputime=,rss=", "-p", &std::process::id().to_string()])
            .output()
            .unwrap();
        let text = String::from_utf8(out.stdout).unwrap();
        let mut parts = text.split_whitespace();
        let time = parts.next().unwrap();
        let rss: u64 = parts.next().unwrap().parse().unwrap();
        // `[[h:]m]m:ss.cc`
        let seconds = time.split(':').fold(0.0, |total, part| {
            total * 60.0 + part.parse::<f64>().unwrap()
        });
        (seconds * 1000.0, rss)
    }

    /// The budget check of 14F (`docs/PERFORMANCE.md`): with the server off nothing runs; with it on and idle it
    /// costs no CPU and little memory. Run alone, so other tests do not use CPU meanwhile:
    /// `cargo test --lib budget_idle -- --ignored --nocapture --test-threads=1`.
    #[test]
    #[ignore = "measures the whole process; run alone"]
    fn budget_idle_server() {
        let t = setup();
        let dir = temp_dir("budget");
        let idle = Duration::from_secs(5);

        let (cpu_off, rss_off) = usage();
        thread::sleep(idle);
        let (cpu_off_after, _) = usage();

        let server = McpServer::start(Arc::clone(&t.services), &dir, quiet()).unwrap();
        let (_, rss_started) = usage();
        // One call, as an agent would make at start, then nothing.
        assert_eq!(
            ask(server.path(), &request(&t.token, "spaces_list", json!({})))["ok"],
            true
        );
        let (cpu_on, rss_on) = usage();
        thread::sleep(idle);
        let (cpu_on_after, _) = usage();
        drop(server);

        let off = cpu_off_after - cpu_off;
        let on = cpu_on_after - cpu_on;
        let started = rss_started.saturating_sub(rss_off);
        let grew = rss_on.saturating_sub(rss_off);
        eprintln!(
            "budget: idle CPU over {}s: off {off:.0} ms, on {on:.0} ms; memory +{started} KiB when started, \
             +{grew} KiB after the first call",
            idle.as_secs()
        );
        // `ps` counts in 10 ms steps; an accept loop that spins would use thousands.
        assert!(on <= off + 20.0, "the idle server used CPU: {on} ms");
        // Starting is one thread blocked in accept(); the first call adds its threads' stacks and SQLite's cache.
        assert!(started < 1024, "starting the server added {started} KiB");
        assert!(grew < 4 * 1024, "the server added {grew} KiB");
        let _ = fs::remove_dir_all(dir);
    }
}
