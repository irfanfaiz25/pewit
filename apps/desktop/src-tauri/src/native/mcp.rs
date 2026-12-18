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
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crate::domain::agent::{
    self, AgentTool, Answer, CALL_TIME_LIMIT_MS, ErrorCode, MAX_CONNECTIONS, MAX_REQUEST_BYTES,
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
        }
    }

    pub fn with_hook(mut self, on_change: ChangeHook) -> Self {
        self.on_change = on_change;
        self
    }

    /// One request line in, one answer line out (without the newline).
    pub fn answer(&self, line: &str) -> String {
        match self.run(line) {
            Ok(result) => Answer::ok(result).to_line(),
            Err(error) => Answer::err(error).to_line(),
        }
    }

    fn run(&self, line: &str) -> Result<serde_json::Value, ToolError> {
        let request = agent::parse_request(line)?;
        let scope = self.services.agent_authenticate(&request.token)?;
        {
            let mut limits = self.limits.lock().unwrap_or_else(PoisonError::into_inner);
            let limiter = limits.entry(scope.agent_id.clone()).or_default();
            limiter
                .allow((self.now_ms)(), REQUESTS_PER_MINUTE)
                .map_err(ToolError::rate_limited)?;
        }
        let write = AgentTool::parse(&request.tool);
        if write.is_some() {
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
        thread::spawn(move || {
            let outcome = match write {
                Some(write) => services
                    .agent_write(&scope, write, request.args)
                    .map(|outcome| {
                        if let Some(change) = &outcome.change {
                            on_change(change);
                        }
                        outcome.result
                    }),
                None => services.agent_call(&scope, &tool, request.args),
            };
            let _ = send.send(outcome);
        });
        let outcome = receive.recv_timeout(self.time_limit).unwrap_or_else(|_| {
            Err(ToolError::new(
                ErrorCode::Timeout,
                "Pewit took too long. Try a smaller request.",
            ))
        });
        // Only the tool and the outcome are logged, never what was asked for or returned.
        if let Err(error) = &outcome {
            eprintln!("mcp: {} failed: {:?}", request.tool, error.code);
        }
        outcome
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
        let active = Arc::new(AtomicUsize::new(0));
        let stopping = Arc::clone(&stop);
        let thread = thread::Builder::new()
            .name("pewit-mcp".into())
            .spawn(move || {
                for incoming in listener.incoming() {
                    if stopping.load(Ordering::SeqCst) {
                        break;
                    }
                    let Ok(mut stream) = incoming else { continue };
                    if active.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
                        active.fetch_sub(1, Ordering::SeqCst);
                        let busy = ToolError::new(
                            ErrorCode::RateLimited,
                            "Too many connections. Try again soon.",
                        );
                        let _ = writeln!(stream, "{}", Answer::err(busy).to_line());
                        continue;
                    }
                    let handler = Arc::clone(&handler);
                    let active = Arc::clone(&active);
                    thread::spawn(move || {
                        serve(stream, &handler);
                        active.fetch_sub(1, Ordering::SeqCst);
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
        assert_eq!(seen.len(), WRITES_PER_MINUTE - 1);
        assert!(seen[0].first_today && !seen[1].first_today);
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
        handler.time_limit = Duration::ZERO;
        let answer = parse(&handler.answer(&request(&t.token, "todos_list", json!({}))));
        // A zero limit cannot be met by any call.
        assert_eq!(answer["error"]["code"], "timeout");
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
                        assert_eq!(answer["ok"], true);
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
}
