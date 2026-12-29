//! The HTTP client of the two services Pewit talks to by itself (shared links, prayer times). The update check has its own.

use std::time::Duration;

use reqwest::blocking::Client;
use reqwest::redirect::Policy;

/// A client that speaks HTTPS only, follows no redirect, and sends no cookie and no referrer. `None` when the system does not
/// let it be made. `connect` is how long making the connection may take, `timeout` everything.
pub fn client(connect: Duration, timeout: Duration, allow_http: bool) -> Option<Client> {
    // The provider the updater also uses; `reqwest` is built without one. Failing only means one is set.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // The same call the updater makes. The note says the provider has no post-quantum key exchange,
        // which these services do not need: shared data is end-to-end encrypted on top, prayer times are public.
        #[allow(deprecated)]
        let provider = rustls::crypto::ring::default_provider();
        let _ = provider.install_default();
    }
    Client::builder()
        .user_agent(concat!("Pewit/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(connect)
        .timeout(timeout)
        .https_only(!allow_http)
        // The services never redirect; a redirect would be someone else answering.
        .redirect(Policy::none())
        .referer(false)
        .build()
        .ok()
}
