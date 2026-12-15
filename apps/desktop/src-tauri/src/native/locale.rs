//! The user's preferred language, to pick the names of the first Spaces.

use objc2_foundation::NSLocale;

/// The first preferred language (for example `id-ID` or `en-US`), or `en` when unknown.
pub fn preferred_language() -> String {
    NSLocale::preferredLanguages()
        .iter()
        .next()
        .map_or_else(|| "en".to_owned(), |language| language.to_string())
}
