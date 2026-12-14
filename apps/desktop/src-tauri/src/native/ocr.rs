//! On-device text and QR recognition with Apple Vision. Nothing leaves the machine.
//!
//! `recognize` takes the path of an image file and returns the text and any QR or barcode
//! payloads found in it. It is synchronous and CPU heavy, so call it off the main thread.

#![allow(unsafe_code)] // Vision requests are Objective-C calls.

use std::path::Path;
use std::time::Instant;

use objc2::AnyThread;
use objc2::runtime::AnyObject;
use objc2_foundation::{NSArray, NSDictionary, NSString, NSURL};
use objc2_vision::{
    VNDetectBarcodesRequest, VNImageRequestHandler, VNRecognizeTextRequest, VNRequest,
    VNRequestTextRecognitionLevel,
};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedCode {
    pub payload: String,
    pub symbology: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recognition {
    /// Recognized text, one line per text block, in reading order.
    pub text: String,
    pub codes: Vec<RecognizedCode>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OcrError {
    /// The path is not valid UTF-8 or does not exist.
    BadPath,
    /// Vision rejected the request (unreadable image, no inference engine, ...).
    VisionFailed,
}

pub fn recognize(path: &Path) -> Result<Recognition, OcrError> {
    let started = Instant::now();
    let path_str = path.to_str().ok_or(OcrError::BadPath)?;
    if !path.is_file() {
        return Err(OcrError::BadPath);
    }

    let url = NSURL::fileURLWithPath(&NSString::from_str(path_str));
    let options = NSDictionary::<NSString, AnyObject>::new();
    // SAFETY: `options` is an empty dictionary, which is valid for any option type.
    let handler = unsafe {
        VNImageRequestHandler::initWithURL_options(VNImageRequestHandler::alloc(), &url, &options)
    };

    let text_request = VNRecognizeTextRequest::new();
    text_request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    text_request.setUsesLanguageCorrection(true);
    text_request.setAutomaticallyDetectsLanguage(true);
    // SAFETY: a plain `new` on a Vision request class, with no arguments.
    let barcode_request = unsafe { VNDetectBarcodesRequest::new() };

    let text_as_request: &VNRequest = &text_request;
    let barcode_as_request: &VNRequest = &barcode_request;
    let requests = NSArray::from_slice(&[text_as_request, barcode_as_request]);
    handler
        .performRequests_error(&requests)
        .map_err(|_| OcrError::VisionFailed)?;

    let mut lines = Vec::new();
    if let Some(results) = text_request.results() {
        for observation in results.iter() {
            let candidates = observation.topCandidates(1);
            if let Some(best) = candidates.iter().next() {
                lines.push(best.string().to_string());
            }
        }
    }

    let mut codes = Vec::new();
    // SAFETY: read the results of the request that has just been performed.
    if let Some(results) = unsafe { barcode_request.results() } {
        for observation in results.iter() {
            // SAFETY: plain property getters on an observation we just received.
            let (payload, symbology) = unsafe {
                (
                    observation.payloadStringValue(),
                    observation.symbology().to_string(),
                )
            };
            if let Some(payload) = payload {
                codes.push(RecognizedCode {
                    payload: payload.to_string(),
                    symbology,
                });
            }
        }
    }

    Ok(Recognition {
        text: lines.join("\n"),
        codes,
        elapsed_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
    })
}

/// Languages Vision can recognize in accurate mode on this Mac (diagnostics for tests).
#[cfg(test)]
fn supported_languages() -> Vec<String> {
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    // SAFETY: getter without side effects.
    let languages = unsafe { request.supportedRecognitionLanguagesAndReturnError() };
    languages
        .map(|list| list.iter().map(|name| name.to_string()).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixture(name: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name)
    }

    #[test]
    fn rejects_a_missing_file() {
        assert_eq!(
            recognize(Path::new("/definitely/not/here.png")),
            Err(OcrError::BadPath)
        );
    }

    // The tests below need the Vision inference engine, which virtualized CI runners may lack.
    // Run them on a real Mac: `cargo test -- --ignored`.

    #[test]
    #[ignore = "needs Vision on real hardware"]
    fn reads_english_text() {
        let result = recognize(&fixture("ocr-en.png")).unwrap();
        println!("{result:#?}");
        assert!(result.text.contains("Payment failed"), "{}", result.text);
        assert!(result.text.contains("4012"), "{}", result.text);
        assert!(result.text.contains("INV-2041"), "{}", result.text);
    }

    #[test]
    #[ignore = "needs Vision on real hardware"]
    fn reads_indonesian_text() {
        let result = recognize(&fixture("ocr-id.png")).unwrap();
        println!("{result:#?}");
        assert!(result.text.contains("Pembayaran gagal"), "{}", result.text);
        assert!(result.text.contains("4012"), "{}", result.text);
        assert!(result.text.contains("INV-2041"), "{}", result.text);
    }

    #[test]
    #[ignore = "needs Vision on real hardware"]
    fn reads_a_qr_code() {
        let result = recognize(&fixture("qr-url.png")).unwrap();
        println!("{result:#?}");
        assert_eq!(result.codes.len(), 1);
        assert_eq!(
            result.codes.first().map(|code| code.payload.as_str()),
            Some("https://pewit.dev/pay/INV-2041")
        );
    }

    #[test]
    #[ignore = "needs Vision on real hardware"]
    fn lists_supported_languages() {
        let languages = supported_languages();
        println!("{languages:?}");
        assert!(languages.iter().any(|name| name.starts_with("en")));
    }
}
