//! Runs the real `pewit-mcp` binary the way an agent does (MCP over stdio) against a fake Pewit socket: the
//! handshake, the tool list, a forwarded call, Pewit not running, and a version refusal. Nothing may hang.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

fn temp_socket(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pmcp-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("s.sock")
}

/// A Pewit that answers each request with `answer(request)` and records nothing else.
fn fake_pewit(path: &Path, answer: fn(&Value) -> Value) {
    let listener = UnixListener::bind(path).unwrap();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut writer = stream.try_clone().unwrap();
            let mut line = String::new();
            BufReader::new(stream).read_line(&mut line).unwrap();
            let request: Value = serde_json::from_str(&line).unwrap();
            writeln!(writer, "{}", answer(&request)).unwrap();
        }
    });
}

/// Sends `messages` to the helper and returns every line it printed.
fn session(socket: &Path, token: Option<&str>, messages: &[Value]) -> Vec<Value> {
    let mut command = Command::new(env!("CARGO_BIN_EXE_pewit-mcp-helper"));
    command
        .env("PEWIT_SOCKET", socket)
        .env_remove("PEWIT_TOKEN")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Some(token) = token {
        command.env("PEWIT_TOKEN", token);
    }
    let started = Instant::now();
    let mut child = command.spawn().unwrap();
    {
        let mut stdin = child.stdin.take().unwrap();
        for message in messages {
            writeln!(stdin, "{message}").unwrap();
        }
    }
    let output = child.wait_with_output().unwrap();
    assert!(
        started.elapsed() < Duration::from_secs(15),
        "the helper must not hang"
    );
    assert!(output.status.success());
    String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn handshake() -> Vec<Value> {
    vec![
        json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}
        }}),
        json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
    ]
}

#[test]
fn an_agent_lists_the_tools_and_reads_through_the_socket() {
    let socket = temp_socket("ok");
    fake_pewit(&socket, |request| {
        assert_eq!(request["v"], 1);
        assert_eq!(request["token"], "pwt_test");
        json!({"ok": true, "result": {"items": [{"id": "s1", "name": "Work", "color": "sage"}]}})
    });
    let mut messages = handshake();
    messages.push(json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "spaces_list", "arguments": {}}}));
    let answers = session(&socket, Some("pwt_test"), &messages);

    // The notification gets no answer: three requests, three answers, in order.
    assert_eq!(answers.len(), 3);
    assert_eq!(answers[0]["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(answers[0]["result"]["serverInfo"]["name"], "pewit");
    assert_eq!(answers[1]["result"]["tools"].as_array().unwrap().len(), 16);
    assert_eq!(answers[2]["id"], 3);
    assert_eq!(answers[2]["result"]["isError"], false);
    assert_eq!(
        answers[2]["result"]["structuredContent"]["items"][0]["name"],
        "Work"
    );
}

#[test]
fn pewit_not_running_is_said_plainly_and_quickly() {
    let socket = temp_socket("missing");
    let answers = session(
        &socket,
        Some("pwt_test"),
        &[
            json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "spaces_list"}}),
        ],
    );
    assert_eq!(answers[0]["result"]["isError"], true);
    assert!(
        answers[0]["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Open Pewit")
    );
}

#[test]
fn a_version_refusal_from_pewit_reaches_the_agent() {
    let socket = temp_socket("version");
    fake_pewit(
        &socket,
        |_| json!({"ok": false, "error": {"code": "version", "message": "This pewit-mcp is older than Pewit."}}),
    );
    let answers = session(
        &socket,
        Some("pwt_test"),
        &[
            json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "spaces_list"}}),
        ],
    );
    let text = answers[0]["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("older than Pewit") && text.contains("(version)"));
}

#[test]
fn without_a_token_nothing_is_sent() {
    let socket = temp_socket("token");
    fake_pewit(&socket, |_| {
        panic!("nothing should reach Pewit without a token")
    });
    let answers = session(
        &socket,
        None,
        &[
            json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "spaces_list"}}),
        ],
    );
    assert!(
        answers[0]["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("PEWIT_TOKEN")
    );
}
