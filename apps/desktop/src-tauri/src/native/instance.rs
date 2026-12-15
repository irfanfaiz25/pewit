//! One Pewit per data folder.
//!
//! Two copies of Pewit on the same data would open the same database, fight over the global shortcut
//! and fire every reminder twice (D-052). A lock on a file in the data folder says "taken": the
//! system releases it when the process ends for any reason, including a crash or a force quit, so
//! there is never a stale lock to clean up.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;

const LOCK_FILE: &str = "pewit.lock";

/// Holds the lock for as long as it lives; keep it for the whole run of the app.
#[derive(Debug)]
pub struct InstanceLock {
    _file: File,
}

/// What asking for the lock found.
#[derive(Debug)]
pub enum Instance {
    /// This is the only Pewit on the folder.
    Only(InstanceLock),
    /// Another Pewit already runs on it.
    Taken,
}

/// Takes the lock of a data folder (the folder must exist).
pub fn acquire(dir: &Path) -> io::Result<Instance> {
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(LOCK_FILE))?;
    match file.try_lock() {
        Ok(()) => Ok(Instance::Only(InstanceLock { _file: file })),
        Err(TryLockError::WouldBlock) => Ok(Instance::Taken),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-lock-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_second_pewit_on_a_folder_is_told_it_is_taken() {
        let dir = temp("second");
        let Instance::Only(first) = acquire(&dir).unwrap() else {
            panic!("the first one must get the lock");
        };
        assert!(matches!(acquire(&dir).unwrap(), Instance::Taken));
        assert!(matches!(acquire(&dir).unwrap(), Instance::Taken));
        drop(first);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_lock_is_free_again_when_the_first_one_ends() {
        let dir = temp("freed");
        let Instance::Only(first) = acquire(&dir).unwrap() else {
            panic!("the first one must get the lock");
        };
        drop(first); // what the system does when the process ends, crash included
        assert!(matches!(acquire(&dir).unwrap(), Instance::Only(_)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn two_folders_are_two_apps() {
        let (a, b) = (temp("a"), temp("b"));
        let first = acquire(&a).unwrap();
        let second = acquire(&b).unwrap();
        assert!(matches!(first, Instance::Only(_)) && matches!(second, Instance::Only(_)));
        let _ = std::fs::remove_dir_all(&a);
        let _ = std::fs::remove_dir_all(&b);
    }

    #[test]
    fn a_missing_folder_is_an_error_not_a_panic() {
        assert!(acquire(Path::new("/nonexistent/pewit/folder")).is_err());
    }
}
