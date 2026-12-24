//! The process that reads the system's Now Playing for the music module (D-142, D-143): starting it, reading it line
//! by line, starting it again when it dies, and making sure it never outlives Pewit.
//!
//! It is `/usr/bin/perl` running the vendored `mediaremote-adapter`, because macOS answers only its own programs. It
//! gets fixed arguments, an empty environment and no input; what it prints is parsed as data (`domain/music.rs`).
//!
//! A shell stands between the two and waits on a pipe that only Pewit holds. When Pewit closes it (the module is
//! turned off) or is gone for any reason (quit, crash, `kill -9`), the shell ends the helper. So nothing is left
//! behind and there is no process id to remember between two runs.

use std::io::{self, BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Condvar, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use crate::domain::music::{HEALTHY, LINE_MAX, retry_after};

const PERL: &str = "/usr/bin/perl";
const FRAMEWORK: &str = "MediaRemoteAdapter.framework";
const TEST_CLIENT: &str = "pewit-nowplaying-test";
/// Runs its arguments in the background, then ends them when its own input closes.
const GUARD: &str = r#""$@" & p=$!; exec >&-; read -r _; kill "$p" 2>/dev/null && sleep 1 && kill -9 "$p" 2>/dev/null; exit 0"#;
/// Several changes at once (a new track) come as one line.
const DEBOUNCE_MS: u32 = 120;
/// The self test may wait for a player of its own to show up.
const TEST_LIMIT: Duration = Duration::from_secs(12);
/// Longest wait for a button.
const SEND_LIMIT: Duration = Duration::from_secs(5);

/// Where the helper's parts are.
#[derive(Debug, Clone)]
pub struct Helper {
    program: PathBuf,
    /// What comes before the function's name.
    start: Vec<PathBuf>,
    test_client: PathBuf,
}

impl Helper {
    /// The parts in the app bundle; a debug build uses the ones `build.rs` made.
    pub fn locate() -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let beside = exe.parent()?;
        let bundled = (
            beside.parent()?.join("Frameworks").join(FRAMEWORK),
            beside.join(TEST_CLIENT),
        );
        let built = option_env!("PEWIT_ADAPTER_DIR").map(|dir| {
            let dir = Path::new(dir);
            let client = format!("{TEST_CLIENT}-{}-apple-darwin", std::env::consts::ARCH);
            (dir.join(FRAMEWORK), dir.join(client))
        });
        let (framework, test_client) = built
            .into_iter()
            .chain([bundled])
            .find(|(framework, _)| framework.exists())?;
        Some(Self {
            program: PathBuf::from(PERL),
            start: vec![
                framework.join("Resources/mediaremote-adapter.pl"),
                framework,
            ],
            test_client,
        })
    }

    /// A stand-in for the real one: `sh` running `script`.
    #[cfg(test)]
    fn fake(script: &Path) -> Self {
        Self {
            program: PathBuf::from("/bin/sh"),
            start: vec![script.to_path_buf()],
            test_client: PathBuf::from("/client"),
        }
    }

    fn command(&self, program: &Path) -> Command {
        let mut command = Command::new(program);
        // Nothing of the person's environment (PERL5LIB, for one) changes what runs.
        command
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .stderr(Stdio::null());
        command
    }

    /// Runs one function to its end; `true` when it worked in time.
    fn run(&self, args: &[&std::ffi::OsStr], limit: Duration) -> bool {
        let child = self
            .command(&self.program)
            .args(&self.start)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .spawn();
        match child {
            Ok(child) => ends_well(child, limit),
            Err(error) => {
                eprintln!("music: could not start the helper: {error}");
                false
            }
        }
    }

    /// Whether macOS lets the helper read what plays.
    pub fn works(&self) -> bool {
        self.run(&[self.test_client.as_os_str(), "test".as_ref()], TEST_LIMIT)
    }

    /// Sends one of MediaRemote's commands to the player.
    pub fn send(&self, command: i64) -> bool {
        self.run(&["send".as_ref(), command.to_string().as_ref()], SEND_LIMIT)
    }

    pub fn seek(&self, position_ms: i64) -> bool {
        let micros = position_ms.saturating_mul(1_000).to_string();
        self.run(&["seek".as_ref(), micros.as_ref()], SEND_LIMIT)
    }

    fn stream(&self, artwork: bool) -> io::Result<Child> {
        let mut command = self.command(Path::new("/bin/sh"));
        command
            .args(["-c", GUARD, "pewit-music"])
            .arg(&self.program)
            .args(&self.start)
            .args(["stream", "--micros"])
            .arg(format!("--debounce={DEBOUNCE_MS}"));
        if !artwork {
            command.arg("--no-artwork");
        }
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()
    }
}

/// Waits for `child`, and ends it when it takes longer than `limit`.
fn ends_well(mut child: Child, limit: Duration) -> bool {
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if started.elapsed() < limit => thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

/// Ends a reader from another thread, at once and wherever it is.
#[derive(Default)]
pub struct Stop {
    state: Mutex<StopState>,
    changed: Condvar,
}

#[derive(Default)]
struct StopState {
    stopped: bool,
    /// Held open while the helper may run (see `GUARD`).
    link: Option<ChildStdin>,
}

impl Stop {
    fn lock(&self) -> std::sync::MutexGuard<'_, StopState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn stop(&self) {
        let mut state = self.lock();
        state.stopped = true;
        state.link = None;
        self.changed.notify_all();
    }

    pub fn stopped(&self) -> bool {
        self.lock().stopped
    }

    /// Keeps the helper alive until `stop` or `unlink`. After a stop it is dropped, which ends the helper.
    fn link(&self, link: Option<ChildStdin>) {
        let mut state = self.lock();
        if !state.stopped {
            state.link = link;
        }
    }

    /// Sleeps for `wait`, or until stopped.
    fn sleep(&self, wait: Duration) {
        let state = self.lock();
        let _unused = self
            .changed
            .wait_timeout_while(state, wait, |state| !state.stopped)
            .unwrap_or_else(PoisonError::into_inner);
    }
}

/// What a reader tells.
#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    /// The helper runs; its lines follow.
    Listening,
    Line(String),
    /// It ended and will be started again.
    Waiting,
    /// It is given up. Nothing follows.
    GaveUp,
}

/// Reads one line of at most `max` bytes. `None` at the end; an error for a longer line.
fn read_line(reader: &mut impl BufRead, max: u64) -> io::Result<Option<String>> {
    let mut bytes = Vec::new();
    let read = reader.take(max).read_until(b'\n', &mut bytes)?;
    if read == 0 {
        return Ok(None);
    }
    if bytes.last() != Some(&b'\n') {
        // Cut off: too long, or the helper died in the middle of it.
        return Err(io::Error::from(io::ErrorKind::InvalidData));
    }
    bytes.pop();
    Ok(Some(String::from_utf8_lossy(&bytes).into_owned()))
}

/// Follows what plays until `stop`, on the calling thread. A helper that fails is started again with longer and longer
/// waits (`wait_for`), and given up when it keeps failing.
pub fn follow(
    helper: &Helper,
    stop: &Stop,
    wait_for: impl Fn(u32) -> Option<Duration>,
    mut tell: impl FnMut(Event),
) {
    let mut failures = 0;
    let mut artwork = true;
    while !stop.stopped() {
        let started = Instant::now();
        if helper.works() && !stop.stopped() {
            match helper.stream(artwork) {
                Ok(mut child) => {
                    stop.link(child.stdin.take());
                    if let Some(output) = child.stdout.take() {
                        let mut reader = BufReader::new(output);
                        tell(Event::Listening);
                        loop {
                            match read_line(&mut reader, LINE_MAX) {
                                Ok(Some(line)) => tell(Event::Line(line)),
                                Ok(None) => break,
                                Err(_) => {
                                    // Most likely a picture beyond every limit: go on without pictures.
                                    artwork = false;
                                    break;
                                }
                            }
                            if stop.stopped() {
                                break;
                            }
                        }
                    }
                    stop.link(None);
                    let _ = child.wait();
                }
                Err(error) => eprintln!("music: could not start the reader: {error}"),
            }
        }
        if stop.stopped() {
            return;
        }
        failures = if started.elapsed() >= HEALTHY {
            1
        } else {
            failures + 1
        };
        let Some(wait) = wait_for(failures) else {
            eprintln!("music: the helper keeps failing; the module is unavailable");
            tell(Event::GaveUp);
            return;
        };
        tell(Event::Waiting);
        stop.sleep(wait);
    }
}

/// `follow` with the waits of `domain/music.rs`.
pub fn follow_with_retries(helper: &Helper, stop: &Stop, tell: impl FnMut(Event)) {
    follow(helper, stop, retry_after, tell);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::mpsc;

    struct Script(PathBuf);

    impl Script {
        fn new(name: &str, body: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("pewit-music-{name}-{}.sh", std::process::id()));
            std::fs::write(&path, body).unwrap();
            Self(path)
        }
        fn helper(&self) -> Helper {
            Helper::fake(&self.0)
        }
        /// Processes running this script.
        fn running(&self) -> usize {
            let found = Command::new("/usr/bin/pgrep")
                .args(["-f", &self.0.to_string_lossy()])
                .output()
                .unwrap();
            String::from_utf8_lossy(&found.stdout).lines().count()
        }
        fn wait_until_gone(&self) {
            let started = Instant::now();
            while self.running() > 0 {
                assert!(started.elapsed() < Duration::from_secs(8), "still running");
                thread::sleep(Duration::from_millis(50));
            }
        }
    }

    impl Drop for Script {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    /// `$2` is `test` for the self test (after the client), `$1` is the function otherwise.
    const LISTENS: &str = "[ \"$2\" = test ] && exit 0\necho one\necho two\nexec sleep 60\n";

    fn no_wait(failures: u32) -> Option<Duration> {
        (failures < 3).then_some(Duration::ZERO)
    }

    #[test]
    fn reads_lines_until_stopped_and_leaves_no_process() {
        let script = Script::new("lines", LISTENS);
        let (helper, stop) = (script.helper(), Arc::new(Stop::default()));
        let (send, receive) = mpsc::channel();
        let reader = {
            let stop = Arc::clone(&stop);
            thread::spawn(move || {
                follow(&helper, &stop, no_wait, |event| send.send(event).unwrap())
            })
        };
        let next = || receive.recv_timeout(Duration::from_secs(8)).unwrap();
        assert_eq!(next(), Event::Listening);
        assert_eq!(next(), Event::Line("one".into()));
        assert_eq!(next(), Event::Line("two".into()));
        stop.stop();
        reader.join().unwrap();
        assert!(receive.recv().is_err(), "nothing is told after a stop");
        script.wait_until_gone();
    }

    #[test]
    fn the_helper_ends_when_the_app_is_gone_without_a_word() {
        let script = Script::new("orphan", "trap '' TERM\nexec sleep 60\n");
        let mut child = script.helper().stream(true).unwrap();
        // What the kernel does when Pewit dies: its end of the pipe closes. (Here the helper even ignores SIGTERM.)
        thread::sleep(Duration::from_millis(200));
        assert!(script.running() > 0);
        drop(child.stdin.take());
        assert!(child.wait().is_ok());
        script.wait_until_gone();
    }

    #[test]
    fn a_helper_that_dies_is_started_again_and_then_given_up() {
        let script = Script::new("dies", "[ \"$2\" = test ] && exit 0\necho x\nexit 1\n");
        let mut events = Vec::new();
        follow(&script.helper(), &Stop::default(), no_wait, |event| {
            events.push(event);
        });
        let one = || [Event::Listening, Event::Line("x".into())];
        let expected: Vec<Event> = one()
            .into_iter()
            .chain([Event::Waiting])
            .chain(one())
            .chain([Event::Waiting])
            .chain(one())
            .chain([Event::GaveUp])
            .collect();
        assert_eq!(events, expected);
    }

    #[test]
    fn a_mac_that_refuses_is_given_up_without_listening() {
        let script = Script::new("refused", "exit 1\n");
        let mut events = Vec::new();
        follow(&script.helper(), &Stop::default(), no_wait, |event| {
            events.push(event);
        });
        assert_eq!(events, [Event::Waiting, Event::Waiting, Event::GaveUp]);
        // The same when the program itself is not there (a macOS without perl).
        let mut helper = script.helper();
        helper.program = PathBuf::from("/nowhere/perl");
        assert!(!helper.works() && !helper.send(2));
    }

    #[test]
    fn stopping_during_a_long_wait_returns_at_once() {
        let script = Script::new("wait", "exit 1\n");
        let (helper, stop) = (script.helper(), Arc::new(Stop::default()));
        let (send, receive) = mpsc::channel();
        let reader = {
            let stop = Arc::clone(&stop);
            thread::spawn(move || {
                follow(
                    &helper,
                    &stop,
                    |_| Some(Duration::from_secs(600)),
                    |event| {
                        let _ = send.send(event);
                    },
                );
            })
        };
        assert_eq!(
            receive.recv_timeout(Duration::from_secs(8)).unwrap(),
            Event::Waiting
        );
        let started = Instant::now();
        stop.stop();
        reader.join().unwrap();
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_hanging_command_is_ended() {
        let child = Command::new("/bin/sleep").arg("60").spawn().unwrap();
        let started = Instant::now();
        assert!(!ends_well(child, Duration::from_millis(100)));
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn a_line_beyond_the_limit_or_cut_off_is_an_error_and_odd_bytes_are_not() {
        assert!(read_line(&mut &b"123456789\n"[..], 5).is_err());
        assert!(read_line(&mut &b"cut"[..], 50).is_err());
        assert_eq!(read_line(&mut &b""[..], 50).unwrap(), None);
        let odd = read_line(&mut &b"a\xffb\n"[..], 50).unwrap().unwrap();
        assert!(odd.starts_with('a') && odd.ends_with('b'));
    }

    /// Reads this Mac's real player: `cargo test real_player -- --ignored --nocapture`. It presses nothing.
    #[test]
    #[ignore = "needs a Mac with a session; run by hand"]
    fn follows_the_real_player() {
        let helper = Helper::locate().unwrap();
        assert!(helper.works());
        let stop = Arc::new(Stop::default());
        let later = Arc::clone(&stop);
        let timer = thread::spawn(move || {
            thread::sleep(Duration::from_secs(4));
            later.stop();
        });
        let mut feed = crate::domain::music::Feed::default();
        let mut lines = 0;
        follow_with_retries(&helper, &stop, |event| {
            if let Event::Line(line) = event {
                lines += 1;
                assert!(feed.apply(&line, 0));
            }
        });
        timer.join().unwrap();
        println!(
            "{lines} lines, artwork {}",
            feed.art_url().map_or(0, |url| url.len())
        );
        println!("{:#?}", feed.track("", 0));
        assert!(lines > 0);
    }

    #[test]
    fn the_built_helper_is_found_and_whole() {
        let helper = Helper::locate().unwrap();
        for part in helper.start.iter().chain([&helper.test_client]) {
            assert!(part.exists(), "{}", part.display());
        }
    }
}
