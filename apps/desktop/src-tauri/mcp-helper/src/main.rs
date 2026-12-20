//! Entry point of `pewit-mcp`. The token comes from `PEWIT_TOKEN` (never an argument, so it does not show in `ps`).

use std::io;
use std::path::PathBuf;

use pewit_mcp_helper::{Server, SocketPewit, run, socket_path};

fn main() {
    // `pewit-mcp statusline --out <file>`: Claude Code's status line command (D-120). Not an MCP session.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("statusline") {
        pewit_mcp_helper::statusline::run(&args[1..], io::stdin().lock());
        return;
    }
    let path = socket_path(
        std::env::var_os("HOME").map(PathBuf::from),
        std::env::var_os("PEWIT_SOCKET").map(PathBuf::from),
    );
    let server = Server {
        pewit: SocketPewit { path },
        token: std::env::var("PEWIT_TOKEN").ok(),
    };
    if let Err(error) = run(&server, io::stdin().lock(), io::stdout().lock()) {
        // Only the kind of failure: never a message's content.
        eprintln!("pewit-mcp stopped: {:?}", error.kind());
        std::process::exit(1);
    }
}
