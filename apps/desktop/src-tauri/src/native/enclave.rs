//! The Secure Enclave of this Mac, for secret text (D-201, D-210): makes a key in the chip, seals small keys for it, and
//! has them opened again. macOS asks for Touch ID or the password of the Mac by itself, because the key was made that way.
//!
//! Only a blob comes out of the chip, and only the same chip can use it. No Keychain, so no entitlement and no signature
//! is needed. Security.framework is called directly: these few functions are not worth a dependency.

#![allow(unsafe_code)] // Security.framework and LocalAuthentication have no safe bindings here.

use std::ffi::{c_uint, c_ulong};
use std::ptr::{self, NonNull};
use std::sync::Arc;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_core_foundation::{
    CFBoolean, CFData, CFDictionary, CFError, CFNumber, CFRetained, CFString, CFType,
};
use objc2_foundation::NSString;

use crate::services::{Enclave, Opener, SealError};

type Attributes = CFDictionary<CFString, CFType>;

#[link(name = "Security", kind = "framework")]
unsafe extern "C" {
    static kSecAttrTokenID: &'static CFString;
    static kSecAttrTokenIDSecureEnclave: &'static CFString;
    static kSecAttrKeyType: &'static CFString;
    static kSecAttrKeyTypeECSECPrimeRandom: &'static CFString;
    static kSecAttrKeyClass: &'static CFString;
    static kSecAttrKeyClassPrivate: &'static CFString;
    static kSecAttrKeySizeInBits: &'static CFString;
    static kSecPrivateKeyAttrs: &'static CFString;
    static kSecAttrIsPermanent: &'static CFString;
    static kSecAttrAccessControl: &'static CFString;
    static kSecAttrAccessibleWhenUnlockedThisDeviceOnly: &'static CFString;
    static kSecUseAuthenticationContext: &'static CFString;
    static kSecKeyAlgorithmECIESEncryptionCofactorVariableIVX963SHA256AESGCM: &'static CFString;

    fn SecAccessControlCreateWithFlags(
        allocator: *const CFType,
        protection: &CFString,
        flags: c_ulong,
        error: *mut *mut CFError,
    ) -> *mut CFType;
    fn SecKeyCreateRandomKey(parameters: &Attributes, error: *mut *mut CFError) -> *mut CFType;
    fn SecKeyCreateWithData(
        data: &CFData,
        attributes: &Attributes,
        error: *mut *mut CFError,
    ) -> *mut CFType;
    fn SecKeyCopyPublicKey(key: &CFType) -> *mut CFType;
    fn SecKeyCopyAttributes(key: &CFType) -> *mut Attributes;
    fn SecKeyCreateEncryptedData(
        key: &CFType,
        algorithm: &CFString,
        plaintext: &CFData,
        error: *mut *mut CFError,
    ) -> *mut CFData;
    fn SecKeyCreateDecryptedData(
        key: &CFType,
        algorithm: &CFString,
        ciphertext: &CFData,
        error: *mut *mut CFError,
    ) -> *mut CFData;
}

// The class is looked up by its name; this loads it.
#[link(name = "LocalAuthentication", kind = "framework")]
unsafe extern "C" {}

/// `kSecAccessControlUserPresence` and `kSecAccessControlPrivateKeyUsage`.
const USER_PRESENCE: c_ulong = 1;
const PRIVATE_KEY_USAGE: c_ulong = 1 << 30;
/// The blob of a key in the attributes of Security.framework (`kSecAttrTokenOID`, which has no public name).
const TOKEN_OID: &str = "toid";
/// `LAPolicyDeviceOwnerAuthentication`: Touch ID or the password.
const DEVICE_OWNER: isize = 2;

const LOCAL_AUTHENTICATION: &str = "com.apple.LocalAuthentication";
const CRYPTO_TOKEN_KIT: &str = "CryptoTokenKit";
/// `LAError`: the question could not be asked because asking was forbidden.
const NOT_INTERACTIVE: isize = -1004;

/// Takes over what a Create or Copy function returned.
///
/// # Safety
/// `pointer` is null, or the caller owns one reference to it.
unsafe fn owned<T: objc2_core_foundation::Type>(pointer: *mut T) -> Option<CFRetained<T>> {
    // SAFETY: as above.
    NonNull::new(pointer).map(|pointer| unsafe { CFRetained::from_raw(pointer) })
}

/// Why Security.framework said no.
fn reason(error: *mut CFError) -> (String, isize) {
    // SAFETY: an error that was handed out belongs to the caller.
    unsafe { owned(error) }.map_or_else(
        || (String::new(), 0),
        |error| {
            let domain = error.domain().map(|name| name.to_string());
            (domain.unwrap_or_default(), error.code())
        },
    )
}

/// What an error of opening means for the person. Only the domain and the code go to the log.
fn meaning(domain: &str, code: isize) -> SealError {
    match (domain, code) {
        // The person, macOS, or Pewit itself put the question away.
        (LOCAL_AUTHENTICATION, -2 | -3 | -4 | -9) => SealError::Cancelled,
        (LOCAL_AUTHENTICATION, -5) => SealError::NoPassword,
        // The blob is of another chip, or what was sealed is not for this key.
        (CRYPTO_TOKEN_KIT, -3) | ("NSOSStatusErrorDomain", -50) => SealError::NotHere,
        // Also -25308 (`errSecInteractionNotAllowed`): the screen is locked.
        _ => {
            eprintln!("secure enclave: {domain} {code}");
            SealError::Unavailable
        }
    }
}

/// What macOS asks with, and remembers the answer in.
struct Context(Retained<AnyObject>);

impl Context {
    fn new() -> Self {
        // SAFETY: `LAContext` is a class of LocalAuthentication, linked above; `new` returns one.
        Self(unsafe { msg_send![class!(LAContext), new] })
    }

    fn silent() -> Self {
        let context = Self::new();
        // SAFETY: a BOOL property of LAContext.
        let () = unsafe { msg_send![&*context.0, setInteractionNotAllowed: true] };
        context
    }

    fn asking(words: &str) -> Self {
        let context = Self::new();
        let words = NSString::from_str(words);
        // SAFETY: an NSString property of LAContext.
        let () = unsafe { msg_send![&*context.0, setLocalizedReason: &*words] };
        context
    }
}

impl Drop for Context {
    fn drop(&mut self) {
        // SAFETY: takes no arguments. From here on the answer the person gave counts for nothing.
        let () = unsafe { msg_send![&*self.0, invalidate] };
    }
}

/// A key of the enclave, ready to be used.
struct Key(CFRetained<CFType>);

impl Key {
    /// The key a blob stands for, or `NotHere` when this chip cannot read the blob. Asks for nothing yet.
    fn load(blob: &[u8], context: &Context) -> Result<Self, SealError> {
        let blob = CFData::from_bytes(blob);
        let oid = CFString::from_static_str(TOKEN_OID);
        let mut error = ptr::null_mut();
        // SAFETY: the constants are strings of Security.framework, `LAContext` is an object like any other to a
        // CFDictionary, and the result is owned (a Create function).
        let key = unsafe {
            let context: &CFType = &*Retained::as_ptr(&context.0).cast::<CFType>();
            let attributes = Attributes::from_slices(
                &[
                    kSecAttrTokenID,
                    kSecAttrKeyType,
                    kSecAttrKeyClass,
                    kSecUseAuthenticationContext,
                    &oid,
                ],
                &[
                    kSecAttrTokenIDSecureEnclave,
                    kSecAttrKeyTypeECSECPrimeRandom,
                    kSecAttrKeyClassPrivate,
                    context,
                    &blob,
                ],
            );
            owned(SecKeyCreateWithData(
                &CFData::from_bytes(&[]),
                &attributes,
                &mut error,
            ))
        };
        key.map(Self).ok_or_else(|| {
            let (domain, code) = reason(error);
            meaning(&domain, code)
        })
    }

    /// Seals for the key. Needs only its public half, so nobody is asked.
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, SealError> {
        let plain = CFData::from_bytes(plain);
        let mut error = ptr::null_mut();
        // SAFETY: a key of Security.framework, and results this code owns (a Copy and a Create function).
        let sealed = unsafe {
            let public = owned(SecKeyCopyPublicKey(&self.0)).ok_or(SealError::Unavailable)?;
            owned(SecKeyCreateEncryptedData(
                &public,
                kSecKeyAlgorithmECIESEncryptionCofactorVariableIVX963SHA256AESGCM,
                &plain,
                &mut error,
            ))
        };
        sealed.map(|sealed| sealed.to_vec()).ok_or_else(|| {
            let (domain, code) = reason(error);
            meaning(&domain, code)
        })
    }

    /// Opens what was sealed for the key, or says with which error that failed. Blocks while macOS asks.
    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, (String, isize)> {
        let sealed = CFData::from_bytes(sealed);
        let mut error = ptr::null_mut();
        // SAFETY: as in `seal`.
        let plain = unsafe {
            owned(SecKeyCreateDecryptedData(
                &self.0,
                kSecKeyAlgorithmECIESEncryptionCofactorVariableIVX963SHA256AESGCM,
                &sealed,
                &mut error,
            ))
        };
        plain
            .map(|plain| plain.to_vec())
            .ok_or_else(|| reason(error))
    }
}

/// A key with the answer the person gave to macOS, for as long as this lives.
struct Opened {
    // Dropped first: the key holds the context too.
    key: Key,
    _context: Context,
}

// SAFETY: a SecKey and an LAContext may be used from any thread (both are documented as such, and neither belongs to the
// main thread); nothing here changes them after they were made.
unsafe impl Send for Opened {}
// SAFETY: as above.
unsafe impl Sync for Opened {}

impl Opener for Opened {
    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, SealError> {
        self.key
            .open(sealed)
            .map_err(|(domain, code)| meaning(&domain, code))
    }
}

/// Makes a key in the chip and returns its blob.
fn make(ask: bool) -> Result<Vec<u8>, SealError> {
    let flags = PRIVATE_KEY_USAGE | if ask { USER_PRESENCE } else { 0 };
    let mut error = ptr::null_mut();
    // SAFETY: the constants are strings of Security.framework, null is the default allocator, and the results are owned
    // (Create and Copy functions).
    let blob = unsafe {
        let access = owned(SecAccessControlCreateWithFlags(
            ptr::null(),
            kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            flags,
            &mut error,
        ));
        access.and_then(|access| {
            let private = Attributes::from_slices(
                &[kSecAttrIsPermanent, kSecAttrAccessControl],
                &[CFBoolean::new(false), &access],
            );
            let attributes = Attributes::from_slices(
                &[
                    kSecAttrTokenID,
                    kSecAttrKeyType,
                    kSecAttrKeySizeInBits,
                    kSecPrivateKeyAttrs,
                ],
                &[
                    kSecAttrTokenIDSecureEnclave,
                    kSecAttrKeyTypeECSECPrimeRandom,
                    &CFNumber::new_i32(256),
                    private.as_opaque(),
                ],
            );
            let key = owned(SecKeyCreateRandomKey(&attributes, &mut error))?;
            owned(SecKeyCopyAttributes(&key))?
                .get(&CFString::from_static_str(TOKEN_OID))?
                .downcast::<CFData>()
                .ok()
        })
    };
    blob.map(|blob| blob.to_vec()).ok_or_else(|| {
        let (domain, code) = reason(error);
        eprintln!("secure enclave: no key was made ({domain} {code})");
        SealError::Unavailable
    })
}

/// Whether this chip can use the key of a blob: it is asked to open something while asking the person is forbidden. A key
/// that would ask answers so, and one of another chip fails before that.
fn usable(blob: &[u8]) -> Result<bool, SealError> {
    const PROBE: &[u8] = b"pewit";
    let tried = Key::load(blob, &Context::silent()).and_then(|key| {
        let sealed = key.seal(PROBE)?;
        match key.open(&sealed) {
            Ok(plain) => Ok(plain == PROBE),
            Err((domain, NOT_INTERACTIVE)) if domain == LOCAL_AUTHENTICATION => Ok(true),
            Err((domain, code)) => Err(meaning(&domain, code)),
        }
    });
    match tried {
        Err(SealError::NotHere) => Ok(false),
        other => other,
    }
}

/// The enclave of this Mac.
pub struct SecureEnclave {
    /// Ends the sentence macOS shows: "Pewit is trying to …".
    words: &'static str,
}

impl SecureEnclave {
    pub fn new(language: &str) -> Self {
        Self {
            words: if language.starts_with("id") {
                "membuka teks rahasia"
            } else {
                "open secret text"
            },
        }
    }
}

impl Enclave for SecureEnclave {
    fn can_ask(&self) -> bool {
        // SAFETY: takes an LAPolicy and an optional error pointer, and returns a BOOL.
        unsafe {
            msg_send![
                &*Context::new().0,
                canEvaluatePolicy: DEVICE_OWNER,
                error: ptr::null_mut::<*mut AnyObject>()
            ]
        }
    }

    fn make(&self, ask: bool) -> Result<Vec<u8>, SealError> {
        // What is sealed for a key that asks cannot be read back without asking. So the way there and back is tried on
        // this chip with one that does not, and the new key itself as far as it goes.
        let trial = make(false)?;
        let blob = if ask { make(true)? } else { trial.clone() };
        if usable(&trial)? && usable(&blob)? {
            Ok(blob)
        } else {
            Err(SealError::Unavailable)
        }
    }

    fn usable(&self, blob: &[u8]) -> Result<bool, SealError> {
        usable(blob)
    }

    fn seal(&self, blob: &[u8], plain: &[u8]) -> Result<Vec<u8>, SealError> {
        Key::load(blob, &Context::silent())?.seal(plain)
    }

    fn opener(&self, blob: &[u8]) -> Result<Arc<dyn Opener>, SealError> {
        let context = Context::asking(self.words);
        Ok(Arc::new(Opened {
            key: Key::load(blob, &context)?,
            _context: context,
        }))
    }
}

#[link(name = "System")]
unsafe extern "C" {
    fn CCKeyDerivationPBKDF(
        algorithm: c_uint,
        password: *const u8,
        password_length: usize,
        salt: *const u8,
        salt_length: usize,
        hash: c_uint,
        rounds: c_uint,
        derived: *mut u8,
        derived_length: usize,
    ) -> i32;
}

/// `kCCPBKDF2` and `kCCPRFHmacAlgSHA256`.
const PBKDF2: c_uint = 2;
const HMAC_SHA256: c_uint = 3;

/// A key made of a password (PBKDF2 with HMAC-SHA-256, of CommonCrypto), for an export.
pub fn key_from_password(password: &str, salt: &[u8], rounds: u32) -> Option<[u8; 32]> {
    let mut key = [0; 32];
    // SAFETY: each pointer goes with the length of what it points to, and all of them outlive the call.
    let status = unsafe {
        CCKeyDerivationPBKDF(
            PBKDF2,
            password.as_ptr(),
            password.len(),
            salt.as_ptr(),
            salt.len(),
            HMAC_SHA256,
            rounds,
            key.as_mut_ptr(),
            key.len(),
        )
    };
    (status == 0).then_some(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enclave() -> SecureEnclave {
        SecureEnclave::new("en")
    }

    /// A virtual Mac of a CI has no enclave to test with, and one with a locked screen does not use it.
    fn none_here() -> bool {
        enclave().make(false).is_err()
    }

    #[test]
    fn a_key_that_does_not_ask_opens_what_was_sealed_for_it_and_nothing_else() {
        if none_here() {
            return;
        }
        let blob = enclave().make(false).unwrap();
        let sealed = enclave().seal(&blob, b"key").unwrap();
        assert!(!sealed.windows(3).any(|part| part == b"key"));
        let opener = enclave().opener(&blob).unwrap();
        assert_eq!(opener.open(&sealed).unwrap(), b"key");

        let mut changed = sealed.clone();
        *changed.last_mut().unwrap() ^= 1;
        assert_eq!(opener.open(&changed), Err(SealError::NotHere));
        let other = enclave().make(false).unwrap();
        let other = enclave().opener(&other).unwrap();
        assert_eq!(other.open(&sealed), Err(SealError::NotHere));
    }

    /// No test may make macOS ask, so this one forbids it.
    #[test]
    fn a_key_that_asks_seals_without_asking_and_does_not_open_without() {
        if none_here() || !enclave().can_ask() {
            return;
        }
        let blob = enclave().make(true).unwrap();
        assert_eq!(enclave().usable(&blob), Ok(true));
        let sealed = enclave().seal(&blob, b"key").unwrap();
        let context = Context::silent();
        let silent = Key::load(&blob, &context).unwrap();
        let (domain, code) = silent.open(&sealed).unwrap_err();
        assert_eq!(
            (domain.as_str(), code),
            (LOCAL_AUTHENTICATION, NOT_INTERACTIVE)
        );
        // Letting go of the context takes its answer away from the key (`LAErrorInvalidContext`).
        drop(context);
        assert_eq!(silent.open(&sealed).unwrap_err().1, -10);
    }

    #[test]
    fn a_blob_of_another_chip_is_known_without_asking() {
        if none_here() {
            return;
        }
        for ask in [false, true] {
            let blob = make(ask).unwrap();
            // Its middle and its end, where the chip keeps what only it can read. A blob of another Mac looks the same.
            for at in [blob.len() / 2, blob.len() - 3] {
                let mut other = blob.clone();
                other[at] ^= 1;
                assert_eq!(enclave().usable(&other), Ok(false), "{ask} {at}");
            }
            assert_eq!(enclave().usable(b"not a blob"), Ok(false));
        }
    }

    /// By hand, on a Mac with someone in front of it: `cargo test --lib real_question -- --ignored --nocapture`.
    /// macOS asks once; the second opening must not ask again.
    #[test]
    #[ignore = "macOS asks for Touch ID"]
    fn the_real_question_is_asked_once() {
        let blob = enclave().make(true).unwrap();
        let sealed = enclave().seal(&blob, b"key").unwrap();
        let opener = enclave().opener(&blob).unwrap();
        assert_eq!(opener.open(&sealed).unwrap(), b"key");
        let again = std::time::Instant::now();
        assert_eq!(opener.open(&sealed).unwrap(), b"key");
        assert!(again.elapsed().as_millis() < 500, "it asked again");
    }

    #[test]
    fn a_password_makes_the_key_everyone_else_would_make() {
        let hex = |key: [u8; 32]| key.iter().map(|b| format!("{b:02x}")).collect::<String>();
        // The known answers for PBKDF2-HMAC-SHA-256.
        assert_eq!(
            hex(key_from_password("password", b"salt", 1).unwrap()),
            "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
        );
        assert_eq!(
            hex(key_from_password("password", b"salt", 4096).unwrap()),
            "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"
        );
    }
}
