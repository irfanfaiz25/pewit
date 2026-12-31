//! The wire format of a shared doc or note (D-078, version 1): what Pewit uploads and what the viewer in the
//! browser opens. Pure: the key and the nonce are given, so every result is the same each time and a fixed
//! vector can prove it agrees with the viewer's WebCrypto code (`services/share/format.mjs`).
//!
//! ```text
//! blob = 0x01 || nonce (12 bytes) || AES-256-GCM(plaintext, key, AAD "pewit-share-v1")   (ciphertext || 16-byte tag)
//! ```
//!
//! The key (32 bytes) travels only in the link's fragment, as base64url without padding. A nonce must never be
//! used twice with one key: the caller draws a fresh random one for each `seal` (`services/share.rs`).

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};

pub const VERSION: u8 = 1;
pub const KEY_LENGTH: usize = 32;
pub const NONCE_LENGTH: usize = 12;
pub const TAG_LENGTH: usize = 16;
/// The plaintext of a share is at most 1 MiB.
pub const MAX_PLAINTEXT: usize = 1024 * 1024;
/// Binds a blob to this format, so it cannot be opened as something else.
const AAD: &[u8] = b"pewit-share-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShareCryptoError {
    /// The plaintext is over `MAX_PLAINTEXT`.
    TooLarge,
    /// The key is not 32 bytes.
    BadKey,
    /// Shorter than a version, a nonce and a tag (only `open` says so).
    TooShort,
    /// A version this Pewit does not know (only `open` says so).
    UnknownVersion(u8),
    /// A wrong key, or any change to the bytes.
    Decrypt,
    /// Not canonical base64url without padding.
    BadEncoding,
}

impl std::fmt::Display for ShareCryptoError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let text = match self {
            Self::TooLarge => "the item is too large to share",
            Self::BadKey => "the key has the wrong length",
            Self::TooShort => "the data is too short",
            Self::UnknownVersion(_) => "the data has an unknown version",
            Self::Decrypt => "the data could not be decrypted",
            Self::BadEncoding => "the text is not base64url",
        };
        f.write_str(text)
    }
}

impl std::error::Error for ShareCryptoError {}

fn cipher(key: &[u8]) -> Result<Aes256Gcm, ShareCryptoError> {
    let key = <&Key<Aes256Gcm>>::try_from(key).map_err(|_| ShareCryptoError::BadKey)?;
    Ok(Aes256Gcm::new(key))
}

/// Encrypts `plaintext` into a blob. The nonce must be fresh and random for every call.
pub fn seal(
    key: &[u8],
    nonce: &[u8; NONCE_LENGTH],
    plaintext: &[u8],
) -> Result<Vec<u8>, ShareCryptoError> {
    seal_as(key, nonce, plaintext, AAD)
}

/// As `seal`, for a part that is not the content of the link itself: `aad` says what it is, so it cannot be opened as
/// something else (D-157, `share_findings.rs`).
pub fn seal_as(
    key: &[u8],
    nonce: &[u8; NONCE_LENGTH],
    plaintext: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>, ShareCryptoError> {
    if plaintext.len() > MAX_PLAINTEXT {
        return Err(ShareCryptoError::TooLarge);
    }
    let sealed = cipher(key)?
        .encrypt(
            &Nonce::from(*nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| ShareCryptoError::Decrypt)?;
    let mut blob = Vec::with_capacity(1 + NONCE_LENGTH + sealed.len());
    blob.push(VERSION);
    blob.extend_from_slice(nonce);
    blob.extend_from_slice(&sealed);
    Ok(blob)
}

/// Decrypts a blob made by `seal` (here or in the viewer). Pewit itself never opens a link, only the viewer does;
/// this is the reference the format tests check the vector against.
#[cfg(test)]
pub fn open(key: &[u8], blob: &[u8]) -> Result<Vec<u8>, ShareCryptoError> {
    open_as(key, blob, AAD)
}

/// Decrypts a part of a link that was bound to `aad`, such as what a developer answered.
pub fn open_as(key: &[u8], blob: &[u8], aad: &[u8]) -> Result<Vec<u8>, ShareCryptoError> {
    if blob.len() < 1 + NONCE_LENGTH + TAG_LENGTH {
        return Err(ShareCryptoError::TooShort);
    }
    let (version, rest) = blob.split_at(1);
    if version[0] != VERSION {
        return Err(ShareCryptoError::UnknownVersion(version[0]));
    }
    let (nonce, sealed) = rest.split_at(NONCE_LENGTH);
    let nonce = <&Nonce<_>>::try_from(nonce).map_err(|_| ShareCryptoError::TooShort)?;
    cipher(key)?
        .decrypt(nonce, Payload { msg: sealed, aad })
        .map_err(|_| ShareCryptoError::Decrypt)
}

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// base64url without padding (RFC 4648, section 5).
pub fn to_base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity((bytes.len() * 4).div_ceil(3));
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8)
            | u32::from(*chunk.get(2).unwrap_or(&0));
        let symbols = chunk.len() + 1;
        for i in 0..symbols {
            let index = ((n >> (18 - 6 * i)) & 63) as usize;
            out.push(char::from(ALPHABET[index]));
        }
    }
    out
}

/// The usual base64 with padding (RFC 4648, section 4), for a picture in an answer to an agent.
pub fn to_base64(bytes: &[u8]) -> String {
    let mut out = to_base64url(bytes).replace('-', "+").replace('_', "/");
    out.extend(std::iter::repeat_n('=', (4 - out.len() % 4) % 4));
    out
}

/// Strict base64url without padding: padding, `+`, `/`, spaces, a bad length and non-canonical trailing bits
/// are all refused, so one byte string has exactly one text.
pub fn from_base64url(text: &str) -> Result<Vec<u8>, ShareCryptoError> {
    if text.len() % 4 == 1 {
        return Err(ShareCryptoError::BadEncoding);
    }
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    for chunk in text.as_bytes().chunks(4) {
        let mut n: u32 = 0;
        for &byte in chunk {
            let value = ALPHABET
                .iter()
                .position(|&c| c == byte)
                .ok_or(ShareCryptoError::BadEncoding)?;
            n = (n << 6) | value as u32;
        }
        n <<= 6 * (4 - chunk.len());
        out.push((n >> 16) as u8);
        if chunk.len() > 2 {
            out.push((n >> 8) as u8);
        }
        if chunk.len() > 3 {
            out.push(n as u8);
        }
    }
    if to_base64url(&out) != text {
        return Err(ShareCryptoError::BadEncoding);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    /// The vector made by the viewer's WebCrypto code (`services/share/scripts/make-vector.mjs`).
    #[derive(Deserialize)]
    struct Vector {
        key: String,
        nonce: String,
        plaintext: String,
        blob: String,
    }

    fn vector() -> Vector {
        serde_json::from_str(include_str!(
            "../../../../../services/share/vectors/v1.json"
        ))
        .expect("the vector file is valid JSON")
    }

    fn nonce_of(text: &str) -> [u8; NONCE_LENGTH] {
        from_base64url(text)
            .expect("nonce")
            .try_into()
            .expect("12 bytes")
    }

    #[test]
    fn the_viewers_blob_opens_to_its_plaintext() {
        let v = vector();
        let key = from_base64url(&v.key).expect("key");
        let blob = from_base64url(&v.blob).expect("blob");
        assert_eq!(open(&key, &blob).expect("opens"), v.plaintext.as_bytes());
    }

    #[test]
    fn sealing_with_the_vectors_key_and_nonce_gives_the_viewers_blob() {
        let v = vector();
        let key = from_base64url(&v.key).expect("key");
        let blob = seal(&key, &nonce_of(&v.nonce), v.plaintext.as_bytes()).expect("seals");
        assert_eq!(to_base64url(&blob), v.blob);
    }

    #[test]
    fn a_changed_byte_anywhere_is_refused() {
        let v = vector();
        let key = from_base64url(&v.key).expect("key");
        let blob = from_base64url(&v.blob).expect("blob");
        for at in [1, 12, 13, blob.len() - 1] {
            let mut bad = blob.clone();
            bad[at] ^= 1;
            assert_eq!(
                open(&key, &bad),
                Err(ShareCryptoError::Decrypt),
                "byte {at}"
            );
        }
    }

    #[test]
    fn a_wrong_key_version_length_or_size_is_refused() {
        let v = vector();
        let key = from_base64url(&v.key).expect("key");
        let blob = from_base64url(&v.blob).expect("blob");
        let mut other = key.clone();
        other[0] ^= 1;
        assert_eq!(open(&other, &blob), Err(ShareCryptoError::Decrypt));
        let mut v2 = blob.clone();
        v2[0] = 2;
        assert_eq!(open(&key, &v2), Err(ShareCryptoError::UnknownVersion(2)));
        assert_eq!(open(&key, &blob[..20]), Err(ShareCryptoError::TooShort));
        assert_eq!(open(&key[..16], &blob), Err(ShareCryptoError::BadKey));
        let nonce = [0u8; NONCE_LENGTH];
        assert_eq!(
            seal(&key, &nonce, &vec![0; MAX_PLAINTEXT + 1]),
            Err(ShareCryptoError::TooLarge)
        );
        let biggest = seal(&key, &nonce, &vec![0; MAX_PLAINTEXT]).expect("1 MiB fits");
        assert_eq!(biggest.len(), 1 + NONCE_LENGTH + MAX_PLAINTEXT + TAG_LENGTH);
    }

    #[test]
    fn base64url_matches_rfc_4648_and_is_strict() {
        for (text, encoded) in [
            ("", ""),
            ("f", "Zg"),
            ("fo", "Zm8"),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg"),
            ("fooba", "Zm9vYmE"),
            ("foobar", "Zm9vYmFy"),
        ] {
            assert_eq!(to_base64url(text.as_bytes()), encoded);
            assert_eq!(from_base64url(encoded).expect("decodes"), text.as_bytes());
        }
        assert_eq!(to_base64url(&[0xfb, 0xff]), "-_8");
        assert_eq!(to_base64(&[0xfb, 0xff]), "+/8=");
        assert_eq!(to_base64(b"f"), "Zg==");
        assert_eq!(to_base64(b"foo"), "Zm9v");
        for bad in ["Zg==", "Zm9v+", "Zm 9v", "Z", "Zh", "Zm9=", "é"] {
            assert_eq!(
                from_base64url(bad),
                Err(ShareCryptoError::BadEncoding),
                "{bad}"
            );
        }
    }
}
