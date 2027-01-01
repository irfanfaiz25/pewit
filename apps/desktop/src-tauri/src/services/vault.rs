//! Sealing and opening secret text (D-201, D-210).
//!
//! Every value has a random key of its own, sealed for a key in the Secure Enclave (a *lock*). Sealing needs nobody;
//! opening has macOS ask for Touch ID or the password, and the answer counts for five minutes or until the screen is out
//! of sight. A value that cannot be opened is left as it is: nothing here removes one or writes over it.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use super::Services;
use super::share::random;
use crate::domain::error::{AppError, Entity};
use crate::domain::secret_seal::{SecretKey, SecretsForExport, open_value, seal_value};
use crate::domain::secrets::{Kept, Lock, Sealed, SecretRow, StoredSecret};
use crate::store::secrets as store;

pub use crate::domain::secret_seal::SealError;

/// How long an answer to macOS counts.
const OPEN_FOR: Duration = Duration::from_secs(5 * 60);

/// The Secure Enclave of the Mac (the real one in the app, a fake in tests).
pub trait Enclave: Send + Sync {
    /// Whether macOS can ask who is there: the Mac has a password.
    fn can_ask(&self) -> bool;
    /// Makes a key in the chip and returns its blob. With `ask`, macOS asks before the key opens something.
    fn make(&self, ask: bool) -> Result<Vec<u8>, SealError>;
    /// Whether this chip can use the key of a blob. Never asks.
    fn usable(&self, blob: &[u8]) -> Result<bool, SealError>;
    /// Seals for the key of a blob. Never asks.
    fn seal(&self, blob: &[u8], plain: &[u8]) -> Result<Vec<u8>, SealError>;
    /// The key of a blob, to open with. macOS asks at the first opening, and not again while this lives.
    fn opener(&self, blob: &[u8]) -> Result<Arc<dyn Opener>, SealError>;
}

pub trait Opener: Send + Sync {
    /// Blocks while macOS asks.
    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, SealError>;
}

/// A Mac without an enclave.
struct NoEnclave;

impl Enclave for NoEnclave {
    fn can_ask(&self) -> bool {
        false
    }
    fn make(&self, _: bool) -> Result<Vec<u8>, SealError> {
        Err(SealError::Unavailable)
    }
    fn usable(&self, _: &[u8]) -> Result<bool, SealError> {
        Ok(false)
    }
    fn seal(&self, _: &[u8], _: &[u8]) -> Result<Vec<u8>, SealError> {
        Err(SealError::Unavailable)
    }
    fn opener(&self, _: &[u8]) -> Result<Arc<dyn Opener>, SealError> {
        Err(SealError::Unavailable)
    }
}

/// A lock the person opened, and when.
struct Unlocked {
    lock_id: String,
    opener: Arc<dyn Opener>,
    since: Instant,
}

/// What is open now. `closed` counts how often it was closed, so an answer given just as the screen locked does not stay.
#[derive(Default)]
struct Open {
    now: Option<Unlocked>,
    closed: u64,
}

pub(super) struct Vault {
    pub(super) enclave: Arc<dyn Enclave>,
    open: Arc<Mutex<Open>>,
    /// Held while macOS asks, so two windows never ask at once. Closing does not wait for it.
    asking: Mutex<()>,
    /// Held while locks are made or changed and while a value is sealed for one.
    locks: Mutex<()>,
    pub(super) open_for: Duration,
}

impl Default for Vault {
    fn default() -> Self {
        Self::new(Arc::new(NoEnclave))
    }
}

fn hold<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn close(open: &Mutex<Open>) {
    let mut open = hold(open);
    open.now = None;
    open.closed += 1;
}

impl Vault {
    pub(super) fn new(enclave: Arc<dyn Enclave>) -> Self {
        Self {
            enclave,
            open: Arc::default(),
            asking: Mutex::new(()),
            locks: Mutex::new(()),
            open_for: OPEN_FOR,
        }
    }

    fn unlocked(&self, lock: &Lock) -> Option<Arc<dyn Opener>> {
        let open = hold(&self.open);
        let now = open.now.as_ref()?;
        (now.lock_id == lock.id && now.since.elapsed() < self.open_for)
            .then(|| Arc::clone(&now.opener))
    }

    /// Keeps an answer, unless everything was closed since `closed`.
    fn keep(&self, lock: &Lock, opener: Arc<dyn Opener>, closed: u64) {
        let mut open = hold(&self.open);
        if open.closed != closed {
            return;
        }
        open.now = Some(Unlocked {
            lock_id: lock.id.clone(),
            opener,
            since: Instant::now(),
        });
        // It is let go when its time is over, not only refused.
        let (shared, wait) = (Arc::clone(&self.open), self.open_for);
        thread::spawn(move || {
            thread::sleep(wait);
            let mut open = hold(&shared);
            if open
                .now
                .as_ref()
                .is_some_and(|now| now.since.elapsed() >= wait)
            {
                open.now = None;
            }
        });
    }

    /// Runs `work` with an opened lock. macOS asks when it is not open yet, or always with `again`. What was opened is not
    /// given out when the screen went out of sight meanwhile.
    fn with_lock<T>(
        &self,
        lock: &Lock,
        again: bool,
        work: impl Fn(&dyn Opener) -> Result<T, SealError>,
    ) -> Result<T, SealError> {
        let _one = hold(&self.asking);
        let closed = hold(&self.open).closed;
        let still = |done| match hold(&self.open).closed == closed {
            true => Ok(done),
            false => Err(SealError::Cancelled),
        };
        if !again && let Some(opener) = self.unlocked(lock) {
            match work(opener.as_ref()) {
                // The answer does not count any more: macOS asks again below.
                Err(SealError::Unavailable) => {}
                other => return other.and_then(still),
            }
        }
        if !self.enclave.usable(&lock.blob)? {
            return Err(SealError::NotHere);
        }
        let opener = self.enclave.opener(&lock.blob)?;
        let done = still(work(opener.as_ref())?)?;
        if lock.asks {
            self.keep(lock, opener, closed);
        }
        Ok(done)
    }

    /// Seals a value for a lock, with a key of its own.
    fn seal(&self, lock: &Lock, at: (&str, &str), value: &str) -> Result<Sealed, SealError> {
        let key = SecretKey::new(random());
        let sealed = seal_value(at, value, &key, &random())?;
        if open_value(at, &sealed, &key).as_deref() != Some(value) {
            return Err(SealError::Unavailable);
        }
        Ok(Sealed {
            lock_id: lock.id.clone(),
            key: self.enclave.seal(&lock.blob, key.bytes())?,
            value: sealed,
        })
    }
}

/// The value of a secret and the key it was sealed with.
fn opened(
    opener: &dyn Opener,
    secret: &StoredSecret,
    sealed: &Sealed,
) -> Result<(String, SecretKey), SealError> {
    let key = SecretKey::from_opened(opener.open(&sealed.key)?).ok_or(SealError::NotHere)?;
    open_value((&secret.note_id, &secret.id), &sealed.value, &key)
        .map(|value| (value, key))
        .ok_or(SealError::NotHere)
}

impl Services {
    /// Connects the Secure Enclave.
    pub fn with_enclave(mut self, enclave: Arc<dyn Enclave>) -> Self {
        self.vault = Vault::new(enclave);
        self
    }

    /// Forgets that the person was asked: the screen is out of sight, or Pewit quits.
    pub fn secrets_close(&self) {
        close(&self.vault.open);
    }

    fn locks(&self) -> Result<Vec<Lock>, AppError> {
        self.read(|conn, _| Ok(store::locks(conn)?))
    }

    /// The lock new values are sealed for, made when there is none this Mac can use. The caller holds `vault.locks`.
    fn current_lock(&self) -> Result<Lock, AppError> {
        let locks = self.locks()?;
        for lock in &locks {
            if self.vault.enclave.usable(&lock.blob)? {
                return Ok(lock.clone());
            }
        }
        // On a new Mac it asks as it did on the one before.
        let asks = self.vault.enclave.can_ask() && locks.first().is_none_or(|lock| lock.asks);
        self.new_lock(asks)
    }

    fn new_lock(&self, asks: bool) -> Result<Lock, AppError> {
        let blob = self.vault.enclave.make(asks)?;
        self.write(|tx, moment, ids| {
            let id = ids.new_id();
            let lock = Lock { id, blob, asks };
            store::insert_lock(tx, &lock, moment.now_ms)?;
            Ok(lock)
        })
    }

    /// Seals values for this Mac and hands them to `keep` before a lock can change.
    pub(super) fn sealed<T>(
        &self,
        secrets: &[(&str, &str, &str)],
        keep: impl FnOnce(Vec<Sealed>) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let _still = hold(&self.vault.locks);
        let sealed = if secrets.is_empty() {
            Vec::new()
        } else {
            let lock = self.current_lock()?;
            secrets
                .iter()
                .map(|(note_id, id, value)| self.vault.seal(&lock, (note_id, id), value))
                .collect::<Result<_, _>>()?
        };
        keep(sealed)
    }

    /// The value of one secret. macOS may ask, so nothing else is held meanwhile.
    pub(super) fn secret_opened(&self, secret: &StoredSecret) -> Result<String, AppError> {
        let sealed = match &secret.kept {
            Kept::Plain(plain) => return Ok(plain.clone()),
            Kept::Sealed(sealed) => sealed,
        };
        let locks = self.locks()?;
        let lock = locks
            .iter()
            .find(|lock| lock.id == sealed.lock_id)
            .ok_or_else(|| AppError::not_found(Entity::Secret))?;
        let (value, _) = self
            .vault
            .with_lock(lock, false, |opener| opened(opener, secret, sealed))?;
        Ok(value)
    }

    /// The values of the secrets in use, for an export, and how many cannot be opened on this Mac.
    pub(super) fn secrets_opened(&self) -> Result<(Vec<SecretRow>, usize), AppError> {
        let stored = self.read(|conn, _| Ok(store::in_use(conn)?))?;
        let mut opened = Vec::new();
        let mut failed = 0;
        for secret in stored {
            match self.secret_opened(&secret) {
                Ok(value) => opened.push(SecretRow {
                    id: secret.id,
                    note_id: secret.note_id,
                    value,
                    created_at: secret.created_at,
                }),
                Err(AppError::Secret {
                    why: SealError::NotHere,
                }) => failed += 1,
                Err(error) => return Err(error),
            }
        }
        Ok((opened, failed))
    }

    /// The secrets of an export that are here already and that this Mac cannot open.
    pub(super) fn secrets_closed_here(
        &self,
        file: &SecretsForExport,
    ) -> Result<Vec<StoredSecret>, AppError> {
        let mut foreign = Vec::new();
        for lock in self.locks()? {
            if !self.vault.enclave.usable(&lock.blob)? {
                foreign.push(lock.id);
            }
        }
        if foreign.is_empty() {
            return Ok(Vec::new());
        }
        let in_file = file.by_note();
        let stored = self.read(|conn, _| Ok(store::all(conn)?))?;
        Ok(stored
            .into_iter()
            .filter(|secret| {
                matches!(&secret.kept, Kept::Sealed(sealed) if foreign.contains(&sealed.lock_id))
                    && in_file
                        .get(secret.note_id.as_str())
                        .is_some_and(|ids| ids.contains(&secret.id))
            })
            .collect())
    }

    /// Seals the values that are still plain, from before they were sealed. The backup made before the update has them too.
    /// One at a time, each read back before the plain one goes, so a stop at any point leaves nothing half done; the next
    /// start goes on.
    pub fn secrets_seal_plain(&self) -> Result<usize, AppError> {
        let plain: Vec<StoredSecret> = self
            .read(|conn, _| Ok(store::all(conn)?))?
            .into_iter()
            .filter(|secret| matches!(secret.kept, Kept::Plain(_)))
            .collect();
        for secret in &plain {
            let Kept::Plain(value) = &secret.kept else {
                continue;
            };
            self.sealed(&[(&secret.note_id, &secret.id, value)], |sealed| {
                self.write(|tx, _, _| {
                    for sealed in &sealed {
                        store::replace(tx, secret, sealed)?;
                    }
                    Ok(())
                })
            })?;
        }
        if !plain.is_empty() {
            self.forget_old_pages()?;
        }
        Ok(plain.len())
    }

    /// Takes what was written over out of the write-ahead log too.
    pub(super) fn forget_old_pages(&self) -> Result<(), AppError> {
        self.read(|conn, _| {
            conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
            Ok(())
        })
    }

    /// Whether macOS asks for Touch ID or the password before a secret is shown or copied.
    pub fn secret_ask(&self) -> Result<bool, AppError> {
        let locks = self.locks()?;
        // The one of this Mac counts, also when the data was on another one in between.
        let here = locks
            .iter()
            .find(|lock| self.vault.enclave.usable(&lock.blob) == Ok(true));
        Ok(here
            .or(locks.first())
            .map_or_else(|| self.vault.enclave.can_ask(), |lock| lock.asks))
    }

    /// Changes that. The chip fixes it when a key is made, so a new key takes the place of the old one: every value's key
    /// is opened (macOS asks, also when it was just asked), sealed for the new one and read back, and only then stored.
    pub fn secret_ask_set(&self, on: bool) -> Result<bool, AppError> {
        if on && !self.vault.enclave.can_ask() {
            return Err(SealError::NoPassword.into());
        }
        let _still = hold(&self.vault.locks);
        let locks = self.locks()?;
        if self.secret_ask()? == on && !locks.is_empty() {
            return Ok(on);
        }
        let new = Lock {
            id: self.ids.new_id(),
            blob: self.vault.enclave.make(on)?,
            asks: on,
        };
        let stored = self.read(|conn, _| Ok(store::all(conn)?))?;
        let mut moved: Vec<(StoredSecret, Sealed)> = Vec::new();
        for lock in locks.iter().filter(|lock| lock.asks != on) {
            let theirs: Vec<(&StoredSecret, &Sealed)> = stored
                .iter()
                .filter_map(|secret| match &secret.kept {
                    Kept::Sealed(sealed) if sealed.lock_id == lock.id => Some((secret, sealed)),
                    _ => None,
                })
                .collect();
            // Those of another Mac stay as they are.
            if !self.vault.enclave.usable(&lock.blob)? {
                continue;
            }
            if theirs.is_empty() {
                // Nothing to open, but whoever takes the question away answers it.
                if lock.asks {
                    let probe = self.vault.enclave.seal(&lock.blob, b"pewit")?;
                    self.vault
                        .with_lock(lock, true, |opener| opener.open(&probe).map(|_| ()))?;
                }
                continue;
            }
            let keys = self.vault.with_lock(lock, true, |opener| {
                theirs
                    .iter()
                    .map(|(secret, sealed)| match opened(opener, secret, sealed) {
                        Ok((_, key)) => Ok(Some(key)),
                        // A damaged one is not worse off than before.
                        Err(SealError::NotHere) => Ok(None),
                        Err(error) => Err(error),
                    })
                    .collect::<Result<Vec<_>, _>>()
            })?;
            for ((secret, sealed), key) in theirs.into_iter().zip(keys) {
                let Some(key) = key else { continue };
                let again = Sealed {
                    lock_id: new.id.clone(),
                    key: self.vault.enclave.seal(&new.blob, key.bytes())?,
                    value: sealed.value.clone(),
                };
                moved.push((secret.clone(), again));
            }
        }
        if !moved.is_empty() {
            self.vault.with_lock(&new, true, |opener| {
                moved
                    .iter()
                    .try_for_each(|(secret, sealed)| opened(opener, secret, sealed).map(|_| ()))
            })?;
        }
        self.write(|tx, moment, _| {
            store::insert_lock(tx, &new, moment.now_ms)?;
            for (secret, sealed) in &moved {
                store::replace(tx, secret, sealed)?;
            }
            store::drop_unused_locks(tx, &new.id)?;
            Ok(())
        })?;
        self.forget_old_pages()?;
        Ok(on)
    }
}

#[cfg(test)]
pub mod testing {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

    use super::*;

    /// A chip that keeps its keys as numbers, and counts how often it asked.
    pub struct Chip {
        /// Blobs of another chip are not for this one.
        name: u8,
        made: AtomicU32,
        pub asked: Arc<AtomicU32>,
        /// What the person answers.
        pub refuses: Arc<AtomicBool>,
        pub has_password: AtomicBool,
        /// The screen is locked: the chip does nothing.
        pub locked: Arc<AtomicBool>,
        /// How many times it still seals.
        pub seals: AtomicU32,
    }

    impl Chip {
        pub fn named(name: u8) -> Self {
            Self {
                name,
                made: AtomicU32::new(0),
                asked: Arc::default(),
                refuses: Arc::default(),
                has_password: AtomicBool::new(true),
                locked: Arc::default(),
                seals: AtomicU32::new(u32::MAX),
            }
        }
    }

    impl Default for Chip {
        fn default() -> Self {
            Self::named(1)
        }
    }

    fn key(blob: &[u8]) -> SecretKey {
        let mut key = [0; 32];
        key[..blob.len()].copy_from_slice(blob);
        SecretKey::new(key)
    }

    struct Answer {
        blob: Vec<u8>,
        given: AtomicBool,
        asked: Arc<AtomicU32>,
        refuses: Arc<AtomicBool>,
        locked: Arc<AtomicBool>,
    }

    fn awake(locked: &AtomicBool) -> Result<(), SealError> {
        if locked.load(Ordering::SeqCst) {
            return Err(SealError::Unavailable);
        }
        Ok(())
    }

    impl Opener for Answer {
        fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, SealError> {
            awake(&self.locked)?;
            if self.blob[1] == 1 && !self.given.load(Ordering::SeqCst) {
                self.asked.fetch_add(1, Ordering::SeqCst);
                if self.refuses.load(Ordering::SeqCst) {
                    return Err(SealError::Cancelled);
                }
                self.given.store(true, Ordering::SeqCst);
            }
            crate::domain::share_crypto::open_as(key(&self.blob).bytes(), sealed, b"chip")
                .map_err(|_| SealError::NotHere)
        }
    }

    impl Enclave for Chip {
        fn can_ask(&self) -> bool {
            self.has_password.load(Ordering::SeqCst)
        }
        fn make(&self, ask: bool) -> Result<Vec<u8>, SealError> {
            awake(&self.locked)?;
            let count = self.made.fetch_add(1, Ordering::SeqCst);
            Ok(vec![self.name, u8::from(ask), u8::try_from(count).unwrap()])
        }
        fn usable(&self, blob: &[u8]) -> Result<bool, SealError> {
            awake(&self.locked)?;
            Ok(blob[0] == self.name)
        }
        fn seal(&self, blob: &[u8], plain: &[u8]) -> Result<Vec<u8>, SealError> {
            awake(&self.locked)?;
            if self.seals.load(Ordering::SeqCst) == 0 {
                return Err(SealError::Unavailable);
            }
            self.seals.fetch_sub(1, Ordering::SeqCst);
            Ok(
                crate::domain::share_crypto::seal_as(key(blob).bytes(), &random(), plain, b"chip")
                    .unwrap(),
            )
        }
        fn opener(&self, blob: &[u8]) -> Result<Arc<dyn Opener>, SealError> {
            Ok(Arc::new(Answer {
                blob: blob.to_vec(),
                given: AtomicBool::new(false),
                asked: Arc::clone(&self.asked),
                refuses: Arc::clone(&self.refuses),
                locked: Arc::clone(&self.locked),
            }))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::atomic::Ordering;

    use super::testing::Chip;
    use super::*;
    use crate::domain::clock::SystemClock;
    use crate::domain::model::{NewNote, NewSpace};
    use crate::domain::secrets::{DOTS, reference};
    use crate::services::UuidV7;
    use crate::store::db;
    use crate::store::docfiles::DocFiles;

    const VALUE: &str = "correct-horse-battery";
    const PASSWORD: &str = "a long password";
    const NOT_HERE: AppError = AppError::Secret {
        why: SealError::NotHere,
    };
    const CANCELLED: AppError = AppError::Secret {
        why: SealError::Cancelled,
    };

    /// A data folder that Macs can take turns with.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("pewit-vault-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            Self(dir)
        }

        fn on(&self, chip: &Arc<Chip>) -> Services {
            Services::new(
                db::open(&self.0, 1).unwrap(),
                Arc::new(SystemClock),
                Arc::new(UuidV7),
                DocFiles::new(self.0.join("Docs")),
            )
            .with_enclave(Arc::clone(chip) as Arc<dyn Enclave>)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn chip(name: u8) -> Arc<Chip> {
        Arc::new(Chip::named(name))
    }

    fn asked(chip: &Chip) -> u32 {
        chip.asked.load(Ordering::SeqCst)
    }

    fn note(services: &Services) -> String {
        let space = services
            .spaces_create(NewSpace {
                name: "Work".into(),
                color: None,
            })
            .unwrap();
        let note = NewNote {
            space_id: space.id,
            title: None,
            body: Some("x".into()),
        };
        services.notes_create(note).unwrap().id
    }

    /// The note says it has these.
    fn refer(services: &Services, note: &str, ids: &[&str]) {
        let body = ids.iter().map(|id| reference(id)).collect::<String>();
        let patch = crate::domain::model::NotePatch {
            body: Some(body),
            ..Default::default()
        };
        services.notes_update(note, patch).unwrap();
    }

    fn rows(services: &Services) -> Vec<StoredSecret> {
        services.read(|conn, _| Ok(store::all(conn)?)).unwrap()
    }

    #[test]
    fn saving_asks_nobody_and_an_answer_counts_until_the_screen_is_gone_or_time_is_over() {
        let folder = Folder::new("asks");
        let chip = chip(1);
        let mut services = folder.on(&chip);
        let note = note(&services);
        let first = services.note_secret_add(&note, VALUE).unwrap();
        let second = services.note_secret_add(&note, "other").unwrap();
        assert_eq!(asked(&chip), 0);
        assert_eq!(services.note_secret_value(&note, &first).unwrap(), VALUE);
        assert_eq!(services.note_secret_value(&note, &second).unwrap(), "other");
        // One more is saved and read while it is open.
        let third = services.note_secret_add(&note, "third").unwrap();
        assert_eq!(services.note_secret_value(&note, &third).unwrap(), "third");
        assert_eq!(asked(&chip), 1);

        services.secrets_close();
        services.note_secret_value(&note, &first).unwrap();
        assert_eq!(asked(&chip), 2);

        services.secrets_close();
        services.vault.open_for = Duration::from_millis(30);
        services.note_secret_value(&note, &first).unwrap();
        thread::sleep(Duration::from_millis(120));
        assert!(hold(&services.vault.open).now.is_none(), "still in memory");
        services.note_secret_value(&note, &first).unwrap();
        assert_eq!(asked(&chip), 4);
    }

    #[test]
    fn a_value_opened_just_as_the_screen_goes_is_not_given_out() {
        let vault = Vault::new(chip(1));
        let lock = Lock {
            id: "l".into(),
            blob: vec![1, 1, 0],
            asks: true,
        };
        let given = vault.with_lock(&lock, false, |_| {
            close(&vault.open);
            Ok("value")
        });
        assert_eq!(given, Err(SealError::Cancelled));
        assert!(vault.unlocked(&lock).is_none());
        assert_eq!(vault.with_lock(&lock, false, |_| Ok("value")), Ok("value"));
    }

    #[test]
    fn taking_the_question_away_asks_also_without_a_secret_to_open() {
        let folder = Folder::new("empty");
        let chip = chip(1);
        let services = folder.on(&chip);
        let note = note(&services);
        services.note_secret_add(&note, VALUE).unwrap();
        services
            .write(|tx, _, _| Ok(tx.execute("DELETE FROM note_secrets", [])?))
            .unwrap();
        chip.refuses.store(true, Ordering::SeqCst);
        assert_eq!(services.secret_ask_set(false), Err(CANCELLED));
        assert!(services.secret_ask().unwrap());
        assert_eq!(asked(&chip), 1);
    }

    #[test]
    fn an_answer_given_while_the_screen_goes_does_not_stay() {
        let vault = Vault::new(chip(1));
        let lock = Lock {
            id: "l".into(),
            blob: vec![1, 1, 0],
            asks: true,
        };
        let closed = hold(&vault.open).closed;
        close(&vault.open);
        vault.keep(&lock, vault.enclave.opener(&lock.blob).unwrap(), closed);
        assert!(vault.unlocked(&lock).is_none());
    }

    #[test]
    fn a_no_changes_nothing_and_can_be_a_yes_later() {
        let folder = Folder::new("no");
        let chip = chip(1);
        let services = folder.on(&chip);
        let note = note(&services);
        let id = services.note_secret_add(&note, VALUE).unwrap();
        let before = rows(&services);
        chip.refuses.store(true, Ordering::SeqCst);
        assert_eq!(services.note_secret_value(&note, &id), Err(CANCELLED));
        assert_eq!(services.secret_ask_set(false), Err(CANCELLED));
        assert!(services.secret_ask().unwrap());
        assert!(rows(&services) == before);
        chip.refuses.store(false, Ordering::SeqCst);
        assert_eq!(services.note_secret_value(&note, &id).unwrap(), VALUE);
    }

    #[test]
    fn on_another_mac_it_stays_closed_and_kept_and_new_ones_work() {
        let folder = Folder::new("macs");
        let (old, new) = (chip(1), chip(2));
        let (note, first) = {
            let services = folder.on(&old);
            let note = note(&services);
            let id = services.note_secret_add(&note, VALUE).unwrap();
            (note, id)
        };
        let second = {
            let services = folder.on(&new);
            assert_eq!(services.note_secret_value(&note, &first), Err(NOT_HERE));
            assert_eq!(asked(&new), 0, "it asked for something it cannot open");
            let id = services.note_secret_add(&note, "new here").unwrap();
            assert_eq!(services.note_secret_value(&note, &id).unwrap(), "new here");
            // Changing the switch leaves the other Mac's alone.
            services.secret_ask_set(false).unwrap();
            assert_eq!(services.note_secret_value(&note, &first), Err(NOT_HERE));

            // An export has what can be opened, dots for the rest, and says how many.
            refer(&services, &note, &[&first, &id]);
            let made = services.export_all(&folder.0, Some(PASSWORD)).unwrap();
            assert_eq!((made.secrets, made.secrets_failed), (1, 1));
            let file = std::path::Path::new(&made.path).join("pewit-export.json");
            let text = std::fs::read_to_string(file).unwrap();
            assert!(!text.contains(&reference(&first)) && text.contains(DOTS));
            assert!(text.contains(&reference(&id)));
            id
        };
        let services = folder.on(&old);
        assert_eq!(services.note_secret_value(&note, &first).unwrap(), VALUE);
        assert_eq!(services.note_secret_value(&note, &second), Err(NOT_HERE));
    }

    #[test]
    fn an_export_opens_again_what_came_to_a_new_mac_closed() {
        let folder = Folder::new("way-back");
        let (old, new) = (chip(1), chip(2));
        let (note, id, export) = {
            let services = folder.on(&old);
            let note = note(&services);
            let id = services.note_secret_add(&note, VALUE).unwrap();
            refer(&services, &note, &[&id]);
            let made = services.export_all(&folder.0, Some(PASSWORD)).unwrap();
            (note, id, PathBuf::from(made.path))
        };
        let services = folder.on(&new);
        let fresh = services.note_secret_add(&note, "new here").unwrap();
        let preview = services.import_from(&export, false, None).unwrap();
        assert_eq!((preview.secrets_closed, preview.notes.added), (1, 0));
        // Without the password nothing changes.
        services.import_from(&export, true, None).unwrap();
        assert_eq!(services.note_secret_value(&note, &id), Err(NOT_HERE));
        services.import_from(&export, true, Some(PASSWORD)).unwrap();
        assert_eq!(services.note_secret_value(&note, &id).unwrap(), VALUE);
        assert_eq!(
            services.note_secret_value(&note, &fresh).unwrap(),
            "new here"
        );
        let again = services.import_from(&export, false, None).unwrap();
        assert_eq!(again.secrets_closed, 0);
    }

    #[test]
    fn a_locked_screen_fails_without_a_new_lock_and_works_after_it() {
        let folder = Folder::new("locked");
        let chip = chip(1);
        let services = folder.on(&chip);
        let note = note(&services);
        let id = services.note_secret_add(&note, VALUE).unwrap();
        services.note_secret_value(&note, &id).unwrap();
        chip.locked.store(true, Ordering::SeqCst);
        let closed = AppError::Secret {
            why: SealError::Unavailable,
        };
        assert_eq!(services.note_secret_add(&note, "x"), Err(closed.clone()));
        assert_eq!(services.note_secret_value(&note, &id), Err(closed.clone()));
        assert_eq!(services.secret_ask_set(false), Err(closed));
        assert_eq!(services.locks().unwrap().len(), 1);
        chip.locked.store(false, Ordering::SeqCst);
        assert_eq!(services.note_secret_value(&note, &id).unwrap(), VALUE);
    }

    #[test]
    fn the_switch_shows_what_this_mac_does() {
        let folder = Folder::new("switches");
        let (one, two) = (chip(1), chip(2));
        folder.on(&one).secret_ask_set(false).unwrap();
        assert!(!folder.on(&two).secret_ask().unwrap());
        folder.on(&two).secret_ask_set(true).unwrap();
        assert!(folder.on(&two).secret_ask().unwrap());
        let services = folder.on(&one);
        assert!(services.secret_ask().unwrap());
        // Back on the first one with a value there: it says what happens there, and can be changed.
        let note = note(&services);
        services.note_secret_add(&note, VALUE).unwrap();
        services.secret_ask_set(false).unwrap();
        let id = folder.on(&two).note_secret_add(&note, VALUE).unwrap();
        folder.on(&two).secret_ask_set(true).unwrap();
        assert!(!services.secret_ask().unwrap());
        assert!(services.secret_ask_set(true).unwrap());
        assert_eq!(
            folder.on(&two).note_secret_value(&note, &id).unwrap(),
            VALUE
        );
    }

    #[test]
    fn the_switch_asks_once_more_and_every_value_still_opens() {
        let folder = Folder::new("switch");
        let chip = chip(1);
        let services = folder.on(&chip);
        assert!(services.secret_ask().unwrap());
        let note = note(&services);
        let ids: Vec<String> = ["a", "b", "c"]
            .iter()
            .map(|value| services.note_secret_add(&note, value).unwrap())
            .collect();
        let all_open = |services: &Services| {
            let values: Vec<String> = ids
                .iter()
                .map(|id| services.note_secret_value(&note, id).unwrap())
                .collect();
            assert_eq!(values, ["a", "b", "c"]);
        };
        all_open(&services);
        assert_eq!(asked(&chip), 1);
        // It was just asked, but this takes the protection away.
        assert!(!services.secret_ask_set(false).unwrap());
        assert_eq!(asked(&chip), 2);
        services.secrets_close();
        all_open(&services);
        assert_eq!(asked(&chip), 2);
        assert!(!services.secret_ask().unwrap());

        // Turning it on asks too: that proves the new key opens them before the old one goes.
        assert!(services.secret_ask_set(true).unwrap());
        assert_eq!(asked(&chip), 3);
        services.secrets_close();
        all_open(&services);
        assert_eq!(asked(&chip), 4);
        assert_eq!(services.locks().unwrap().len(), 1);

        chip.has_password.store(false, Ordering::SeqCst);
        services.secret_ask_set(false).unwrap();
        assert_eq!(
            services.secret_ask_set(true),
            Err(AppError::Secret {
                why: SealError::NoPassword
            })
        );
        all_open(&services);
    }

    #[test]
    fn plain_values_of_before_are_sealed_once_and_a_stop_loses_none() {
        let folder = Folder::new("plain");
        let services = folder.on(&chip(1));
        let note = note(&services);
        let put = |id: &str| {
            services
                .write(|tx, _, _| {
                    tx.execute(
                        "INSERT INTO note_secrets (id, note_id, value, created_at) VALUES (?1, ?2, ?3, 1)",
                        [id, &note, VALUE],
                    )?;
                    Ok(())
                })
                .unwrap();
        };
        put("a1");
        put("b2");
        assert_eq!(services.note_secret_value(&note, "a1").unwrap(), VALUE);

        // A Mac that cannot seal keeps them as they are.
        drop(services);
        let services = Services::new(
            db::open(&folder.0, 1).unwrap(),
            Arc::new(SystemClock),
            Arc::new(UuidV7),
            DocFiles::new(folder.0.join("Docs")),
        );
        assert!(services.secrets_seal_plain().is_err());
        assert_eq!(services.note_secret_value(&note, "b2").unwrap(), VALUE);

        // One that stops after the first goes on with the second.
        drop(services);
        let chip = chip(1);
        let services = folder.on(&chip);
        chip.seals.store(1, Ordering::SeqCst);
        assert!(services.secrets_seal_plain().is_err());
        let plain = |row: &StoredSecret| matches!(row.kept, Kept::Plain(_));
        assert_eq!(rows(&services).iter().filter(|row| plain(row)).count(), 1);
        chip.seals.store(u32::MAX, Ordering::SeqCst);
        assert_eq!(services.secrets_seal_plain().unwrap(), 1);
        assert_eq!(services.secrets_seal_plain().unwrap(), 0);
        assert_eq!(asked(&chip), 0);
        assert!(
            rows(&services)
                .iter()
                .all(|row| matches!(row.kept, Kept::Sealed(_)))
        );
        for file in ["pewit.sqlite3", "pewit.sqlite3-wal"] {
            let bytes = std::fs::read(folder.0.join(file)).unwrap_or_default();
            let there = bytes
                .windows(VALUE.len())
                .any(|part| part == VALUE.as_bytes());
            assert!(!there, "{file}");
        }
        for id in ["a1", "b2"] {
            assert_eq!(services.note_secret_value(&note, id).unwrap(), VALUE);
        }
    }

    /// The whole way with the chip of this Mac, without a question (a CI has no chip).
    #[test]
    fn the_real_enclave_opens_it_again_after_a_restart() {
        let real = || Arc::new(crate::native::enclave::SecureEnclave::new("en"));
        if real().make(false).is_err() {
            return;
        }
        let folder = Folder::new("real");
        let start = || {
            Services::new(
                db::open(&folder.0, 1).unwrap(),
                Arc::new(SystemClock),
                Arc::new(UuidV7),
                DocFiles::new(folder.0.join("Docs")),
            )
            .with_enclave(real())
        };
        let services = start();
        services.secret_ask_set(false).unwrap();
        let note = note(&services);
        let id = services.note_secret_add(&note, VALUE).unwrap();
        drop(services);
        assert_eq!(start().note_secret_value(&note, &id).unwrap(), VALUE);
    }
}
