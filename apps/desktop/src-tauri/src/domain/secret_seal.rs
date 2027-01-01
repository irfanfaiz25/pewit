//! How secret text is sealed (D-201, D-210), as values. Pure: keys and nonces are given.
//!
//! ```text
//! a row:      key (32 random bytes)  -> sealed by the Secure Enclave (`native/enclave.rs`)
//!             value                  -> AES-256-GCM with that key, bound to the note and the secret
//! an export:  value                  -> AES-256-GCM with a key made of a password, bound the same way
//! ```

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::secrets::{self, MAX_CHARS, SecretRow};
use super::share_crypto::{
    KEY_LENGTH, NONCE_LENGTH, from_base64url, open_as, seal_as, to_base64url,
};

/// Why a secret was not sealed or opened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SealError {
    /// The person (or macOS, as when the screen locks) put the question away.
    Cancelled,
    /// It was sealed on another Mac, or before this one was erased.
    NotHere,
    /// This Mac has no password, so macOS cannot ask.
    NoPassword,
    /// The Secure Enclave or macOS did not do it now.
    Unavailable,
}

/// A key in memory, written over when it is let go.
pub struct SecretKey([u8; KEY_LENGTH]);

impl SecretKey {
    pub fn new(bytes: [u8; KEY_LENGTH]) -> Self {
        Self(bytes)
    }

    /// The key that was sealed; anything of another length is not one.
    pub fn from_opened(mut bytes: Vec<u8>) -> Option<Self> {
        let key = <[u8; KEY_LENGTH]>::try_from(bytes.as_slice()).ok();
        wipe(&mut bytes);
        key.map(Self)
    }

    pub fn bytes(&self) -> &[u8] {
        &self.0
    }
}

impl Drop for SecretKey {
    fn drop(&mut self) {
        wipe(&mut self.0);
    }
}

/// Zeros the compiler must not leave out, because someone might look.
fn wipe(bytes: &mut [u8]) {
    bytes.fill(0);
    std::hint::black_box(bytes);
}

/// What a sealed value is bound to: moved to another note or secret, it does not open.
fn bound_to(purpose: &str, note_id: &str, id: &str) -> Vec<u8> {
    format!("{purpose}\0{note_id}\0{id}").into_bytes()
}

const ROW: &str = "pewit-secret-v1";
const EXPORT: &str = "pewit-export-secret-v1";

fn seal(
    purpose: &str,
    (note_id, id): (&str, &str),
    value: &str,
    key: &SecretKey,
    nonce: &[u8; NONCE_LENGTH],
) -> Result<Vec<u8>, SealError> {
    let bound = bound_to(purpose, note_id, id);
    seal_as(key.bytes(), nonce, value.as_bytes(), &bound).map_err(|_| SealError::Unavailable)
}

fn open(
    purpose: &str,
    (note_id, id): (&str, &str),
    sealed: &[u8],
    key: &SecretKey,
) -> Option<String> {
    let bytes = open_as(key.bytes(), sealed, &bound_to(purpose, note_id, id)).ok()?;
    String::from_utf8(bytes).ok()
}

/// Seals the value of a row.
pub fn seal_value(
    at: (&str, &str),
    value: &str,
    key: &SecretKey,
    nonce: &[u8; NONCE_LENGTH],
) -> Result<Vec<u8>, SealError> {
    seal(ROW, at, value, key, nonce)
}

/// The value of a row, or `None` when it was not sealed with this key for this place.
pub fn open_value(at: (&str, &str), sealed: &[u8], key: &SecretKey) -> Option<String> {
    open(ROW, at, sealed, key)
}

pub const MIN_PASSWORD: usize = 8;
/// What OWASP asks of PBKDF2 with HMAC-SHA-256. About 80 ms on an M-series Mac.
pub const ROUNDS: u32 = 600_000;
/// More than this is not from Pewit; it would only keep the Mac busy.
const MAX_ROUNDS: u32 = 10_000_000;
pub const SALT_LENGTH: usize = 16;
const KDF: &str = "pbkdf2-hmac-sha256";
const MAX_SECRETS: usize = 100_000;

/// The secrets in an export file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretsForExport {
    /// How the key is made of the password.
    kdf: String,
    pub rounds: u32,
    salt: String,
    values: Vec<ExportedSecret>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportedSecret {
    id: String,
    note_id: String,
    created_at: i64,
    sealed: String,
}

impl SecretsForExport {
    pub fn new(salt: &[u8; SALT_LENGTH]) -> Self {
        Self {
            kdf: KDF.to_owned(),
            rounds: ROUNDS,
            salt: to_base64url(salt),
            values: Vec::new(),
        }
    }

    pub fn add(
        &mut self,
        secret: &SecretRow,
        key: &SecretKey,
        nonce: &[u8; NONCE_LENGTH],
    ) -> Result<(), SealError> {
        let at = (secret.note_id.as_str(), secret.id.as_str());
        let sealed = seal(EXPORT, at, &secret.value, key, nonce)?;
        self.values.push(ExportedSecret {
            id: secret.id.clone(),
            note_id: secret.note_id.clone(),
            created_at: secret.created_at,
            sealed: to_base64url(&sealed),
        });
        Ok(())
    }

    /// Whether Pewit can do something with it.
    pub fn is_fine(&self) -> bool {
        self.kdf == KDF
            && (1..=MAX_ROUNDS).contains(&self.rounds)
            && self.salt().is_some()
            && !self.values.is_empty()
            && self.values.len() <= MAX_SECRETS
    }

    pub fn salt(&self) -> Option<Vec<u8>> {
        from_base64url(&self.salt)
            .ok()
            .filter(|salt| salt.len() == SALT_LENGTH)
    }

    pub fn count(&self) -> usize {
        self.values.len()
    }

    /// The ids of the secrets in the file, by their note.
    pub fn by_note(&self) -> HashMap<&str, Vec<String>> {
        let mut notes: HashMap<&str, Vec<String>> = HashMap::new();
        for secret in &self.values {
            notes
                .entry(&secret.note_id)
                .or_default()
                .push(secret.id.clone());
        }
        notes
    }

    /// Those this key opens. None at all: it is not the key.
    pub fn open(&self, key: &SecretKey) -> Vec<SecretRow> {
        self.values
            .iter()
            .filter_map(|secret| {
                let sealed = from_base64url(&secret.sealed).ok()?;
                let value = open(EXPORT, (&secret.note_id, &secret.id), &sealed, key)?;
                let fine = !secret.id.is_empty()
                    && secret.id == secrets::id_from(&secret.id)
                    && !value.trim().is_empty()
                    && value.chars().count() <= MAX_CHARS;
                fine.then(|| SecretRow {
                    id: secret.id.clone(),
                    note_id: secret.note_id.clone(),
                    value,
                    created_at: secret.created_at,
                })
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONCE: [u8; NONCE_LENGTH] = [7; NONCE_LENGTH];

    fn key(byte: u8) -> SecretKey {
        SecretKey::new([byte; KEY_LENGTH])
    }

    #[test]
    fn a_value_opens_only_in_its_place_with_its_key() {
        let sealed = seal_value(("n1", "a1"), "hunter2", &key(1), &NONCE).unwrap();
        assert!(!sealed.windows(7).any(|part| part == b"hunter2"));
        let open = |at, key| open_value(at, &sealed, &key);
        assert_eq!(open(("n1", "a1"), key(1)).as_deref(), Some("hunter2"));
        assert_eq!(open(("n1", "a2"), key(1)), None);
        assert_eq!(open(("n2", "a1"), key(1)), None);
        assert_eq!(open(("n1", "a1"), key(2)), None);
        for at in 0..sealed.len() {
            let mut changed = sealed.clone();
            changed[at] ^= 1;
            assert_eq!(open_value(("n1", "a1"), &changed, &key(1)), None, "{at}");
        }
        assert!(SecretKey::from_opened(vec![1; 31]).is_none());
    }

    #[test]
    fn an_export_opens_with_its_password_only_and_leaves_out_what_was_changed() {
        let mut file = SecretsForExport::new(&[3; SALT_LENGTH]);
        assert!(!file.is_fine());
        for (id, value) in [("a1", "hunter2"), ("b2", "other")] {
            let secret = SecretRow {
                id: id.into(),
                note_id: "n1".into(),
                value: value.into(),
                created_at: 5,
            };
            file.add(&secret, &key(1), &NONCE).unwrap();
        }
        let text = serde_json::to_string(&file).unwrap();
        assert!(!text.contains("hunter2"));
        let mut back: SecretsForExport = serde_json::from_str(&text).unwrap();
        assert!(back.is_fine());
        assert_eq!(back.by_note()["n1"], ["a1", "b2"]);
        assert_eq!(back.by_note().len(), 1);
        assert!(back.open(&key(2)).is_empty());
        let values = |file: &SecretsForExport| -> Vec<String> {
            file.open(&key(1))
                .into_iter()
                .map(|one| one.value)
                .collect()
        };
        assert_eq!(values(&back), ["hunter2", "other"]);
        // Two values that were swapped do not open.
        let (first, second) = back.values.split_at_mut(1);
        std::mem::swap(&mut first[0].sealed, &mut second[0].sealed);
        assert!(values(&back).is_empty());

        back.rounds = MAX_ROUNDS + 1;
        assert!(!back.is_fine());
    }
}
