//! A run of Pewit that ends in any way but by itself is noticed at the next start (21A). Each way needs a process of its own to
//! end, so this test is its own program (`harness = false`): it starts itself again, once for each.

#![allow(unsafe_code, dead_code)]
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

#[path = "../src/domain/stop.rs"]
pub mod stop;
/// Where the modules look for it.
mod domain {
    pub use super::stop;
}
#[path = "../src/native/crashlog.rs"]
mod crashlog;
#[path = "../src/native/last_run.rs"]
mod last_run;

use std::ffi::c_void;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

const WAY: &str = "PEWIT_TEST_WAY";
const DIR: &str = "PEWIT_TEST_DIR";

unsafe extern "C" {
    fn _exit(code: i32) -> !;
    fn dispatch_get_global_queue(identifier: isize, flags: usize) -> *mut c_void;
    fn dispatch_async_f(
        queue: *mut c_void,
        context: *mut c_void,
        work: extern "C-unwind" fn(*mut c_void),
    );
}

/// Ends the program after Pewit's handler, before macOS would write a report about this test into the person's folder.
unsafe extern "C-unwind" fn end(_: *mut objc2::runtime::AnyObject) {
    // SAFETY: ends the process.
    unsafe { _exit(9) }
}

/// Throws as AppKit does, with nothing of Rust above it that could catch it.
extern "C-unwind" fn throw(_: *mut c_void) {
    let list = objc2_foundation::NSArray::<objc2_foundation::NSString>::new();
    // SAFETY: deliberately out of range.
    let _: *mut c_void = unsafe { objc2::msg_send![&list, objectAtIndex: 7usize] };
}

unsafe extern "C" {
    fn NSSetUncaughtExceptionHandler(
        handler: Option<unsafe extern "C-unwind" fn(*mut objc2::runtime::AnyObject)>,
    );
}

fn child(way: &str, dir: &Path) {
    last_run::begin(dir);
    crashlog::install(dir.to_path_buf());
    // SAFETY: a plain function of Foundation.
    unsafe { NSSetUncaughtExceptionHandler(Some(end)) };
    last_run::watch_exceptions();
    match way {
        "quit" => last_run::leave(),
        "panic" => panic!("deliberate"),
        "exception" => {
            // SAFETY: a global queue, and a function without a context.
            unsafe {
                dispatch_async_f(dispatch_get_global_queue(0, 0), std::ptr::null_mut(), throw);
            }
            std::thread::sleep(Duration::from_secs(20));
        }
        _ => std::thread::sleep(Duration::from_secs(20)),
    }
}

fn main() {
    if let (Ok(way), Ok(dir)) = (std::env::var(WAY), std::env::var(DIR)) {
        child(&way, Path::new(&dir));
        return;
    }
    let me = std::env::current_exe().unwrap();
    for (way, said) in [
        ("quit", None),
        ("kill", Some("")),
        ("panic", Some("deliberate")),
        ("exception", Some("NSRangeException")),
    ] {
        let dir = std::env::temp_dir().join(format!("pewit-last-run-{way}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let run = |way: &str| {
            Command::new(&me)
                .env(WAY, way)
                .env(DIR, &dir)
                .stderr(std::process::Stdio::null())
                .spawn()
                .unwrap()
        };
        let mut first = run(way);
        if way == "kill" {
            let mark = dir.join("running.json");
            while !mark.exists() {
                std::thread::sleep(Duration::from_millis(20));
            }
            first.kill().unwrap();
        }
        first.wait().unwrap();
        run("quit").wait().unwrap();

        let stop = last_run::last_stop(&dir);
        assert_eq!(stop.is_some(), said.is_some(), "{way}");
        if let (Some(stop), Some(said)) = (stop, said) {
            let report = stop.report.unwrap_or_default();
            assert!(report.contains(said), "{way}: {report}");
            assert_eq!(report.is_empty(), said.is_empty(), "{way}: {report}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
    println!("quit, kill, panic and exception are told apart");
}
