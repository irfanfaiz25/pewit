//! In-app updates (D-061). The only network request Pewit makes, and only when the user asks for
//! it ("Check for updates") or has switched the daily check on. It is a plain GET of a small JSON
//! file; nothing about the user or the Mac is sent besides what any HTTPS request carries.
//!
//! The update is signed with Pewit's own key (not Apple's). The public key is compiled in
//! (`updater.pub`); the plugin verifies the signature of the download against it before anything
//! is installed, and nothing is installed without the user's click.
//!
//! The plugin is registered (`plugin()`): its builder reads state that only registration creates,
//! and without it the first check aborts the app (beta.7). Registering adds no capability: no
//! window's permissions list an `updater:` command, so the pages cannot call the plugin, the
//! content security policy stays closed, and only this file talks to the network.

use std::sync::Mutex;
use std::time::Duration;

use crate::domain::island::IslandKind;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::commands::DataServices;
use crate::domain::update::{Release, UpdateRecord};

/// The public key of the updater, as written by `tauri signer generate`.
const PUBKEY: &str = include_str!("../../updater.pub");
/// Where the feeds live: files of one release that is never a "latest", so a beta is reachable.
const FEED_BASE: &str = "https://github.com/irfanfaiz25/pewit/releases/download/updater-feed";
const SETTINGS_KEY: &str = "updater";
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(90);
const LOOP_EVERY: Duration = Duration::from_secs(60 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);
/// Tells every window to read the updater's state again.
const CHANGED_EVENT: &str = "updater://changed";

/// The updater plugin, with the compiled-in key. `UpdaterExt::updater_builder` panics ("state()
/// called before manage()") when it is not registered. `tauri.conf.json` must carry a
/// `plugins.updater` entry too (the plugin refuses to start without one) with the same key: the
/// Tauri CLI decodes it when it builds the update archive.
pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R, tauri_plugin_updater::Config> {
    tauri_plugin_updater::Builder::new()
        .pubkey(PUBKEY.trim())
        .build()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    /// Releases only.
    Stable,
    /// Betas and releases.
    Beta,
}

/// What is remembered between runs.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Stored {
    /// The daily check is on. Off until the user turns it on.
    #[serde(default)]
    auto: bool,
    #[serde(default)]
    channel: Option<Channel>,
    #[serde(default)]
    last_checked_at: Option<i64>,
    /// The version the user was told about, so a notification comes once per version.
    #[serde(default)]
    notified_version: Option<String>,
    /// What was found, skipped and installed (D-141).
    #[serde(default)]
    record: UpdateRecord,
}

/// A beta follows the beta feed until the user says otherwise; a release follows releases.
fn default_channel(version: &str) -> Channel {
    if version.contains('-') {
        Channel::Beta
    } else {
        Channel::Stable
    }
}

pub fn feed_url(channel: Channel) -> String {
    let file = match channel {
        Channel::Stable => "latest.json",
        Channel::Beta => "latest-beta.json",
    };
    format!("{FEED_BASE}/{file}")
}

/// Whether the build carries a real public key (a placeholder means updates are not set up).
pub fn pubkey_configured(text: &str) -> bool {
    // The key is base64 of the minisign file, which starts with "untrusted comment:".
    text.trim().starts_with("dW50cnVzdGVkIGNvbW1lbnQ6")
}

/// The daily check runs when it is on and none was made in the last day.
pub fn auto_check_due(auto: bool, last_checked_at: Option<i64>, now_ms: i64) -> bool {
    auto && last_checked_at.is_none_or(|last| now_ms - last >= DAY_MS || last > now_ms)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdaterError {
    /// This build has no update key (a development or an unreleased build).
    NotConfigured,
    /// The feed could not be reached.
    Network,
    /// The download does not match the key; nothing was installed.
    Signature,
    /// There is nothing to install (check first).
    NothingToInstall,
    /// A download is already running.
    Busy,
    /// Anything else: an unreadable feed, no space, no right to write to the app.
    Failed,
    Storage,
}

impl From<tauri_plugin_updater::Error> for UpdaterError {
    fn from(error: tauri_plugin_updater::Error) -> Self {
        use tauri_plugin_updater::Error;
        match error {
            Error::Reqwest(_) | Error::Network(_) => Self::Network,
            Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => Self::Signature,
            _ => Self::Failed,
        }
    }
}

impl From<crate::domain::error::AppError> for UpdaterError {
    fn from(_: crate::domain::error::AppError) -> Self {
        Self::Storage
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterState {
    /// False when this build has no update key.
    pub configured: bool,
    pub auto: bool,
    pub channel: Channel,
    pub current_version: &'static str,
    pub last_checked_at: Option<i64>,
    /// The newer version the last check found, if any.
    pub available: Option<Release>,
    /// The person skipped `available`: Settings still offers it, the notch keeps quiet.
    pub skipped: bool,
    pub phase: Phase,
    /// What is new in the version now running, until the person has seen it.
    pub whats_new: Option<Release>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CheckResult {
    UpToDate,
    Available {
        version: String,
        /// The release notes, as written in the changelog.
        notes: Option<String>,
    },
}

/// Where an install stands. It lives here, not in a page, so a closed panel loses nothing.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Phase {
    #[default]
    Idle,
    Downloading {
        /// 0 to 100; absent when the server did not say how big the download is.
        percent: Option<u8>,
    },
    Installing,
    Failed {
        error: UpdaterError,
    },
}

/// How far a download is, as a whole number of percent.
fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0)?;
    u8::try_from(done.saturating_mul(100) / total)
        .ok()
        .map(|value| value.min(100))
        .or(Some(100))
}

/// The update found by the last check, waiting for the user's "Install", and where that stands.
#[derive(Default)]
pub struct Pending {
    update: Mutex<Option<Update>>,
    phase: Mutex<Phase>,
}

impl Pending {
    fn update(&self) -> std::sync::MutexGuard<'_, Option<Update>> {
        self.update
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn phase(&self) -> Phase {
        *self
            .phase
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Claims the download: false when one is already running.
    fn begin(&self) -> bool {
        let mut phase = self
            .phase
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if matches!(*phase, Phase::Downloading { .. } | Phase::Installing) {
            return false;
        }
        *phase = Phase::Downloading { percent: None };
        true
    }

    /// True when the phase is a new one, so windows are told only of changes.
    fn set_phase(&self, next: Phase) -> bool {
        let mut phase = self
            .phase
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let changed = *phase != next;
        *phase = next;
        changed
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit(CHANGED_EVENT, ());
}

fn set_phase(app: &AppHandle, phase: Phase) {
    if app.state::<Pending>().set_phase(phase) {
        changed(app);
    }
}

fn load(services: &DataServices) -> Stored {
    services
        .0
        .settings_get(SETTINGS_KEY)
        .ok()
        .flatten()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save(services: &DataServices, stored: &Stored) -> Result<(), UpdaterError> {
    let text = serde_json::to_string(stored).map_err(|_| UpdaterError::Storage)?;
    Ok(services.0.settings_set(SETTINGS_KEY, &text)?)
}

fn channel_of(stored: &Stored) -> Channel {
    stored
        .channel
        .unwrap_or_else(|| default_channel(env!("CARGO_PKG_VERSION")))
}

/// The feed to ask. A development build may point at a local file server (`PEWIT_UPDATE_FEED`).
fn endpoint(channel: Channel) -> String {
    if cfg!(debug_assertions)
        && let Ok(url) = std::env::var("PEWIT_UPDATE_FEED")
    {
        return url;
    }
    feed_url(channel)
}

/// Asks the feed whether a newer version exists. Remembers it for `install`.
async fn check(
    app: &AppHandle,
    services: &DataServices,
    pending: &Pending,
) -> Result<CheckResult, UpdaterError> {
    if !pubkey_configured(PUBKEY) {
        return Err(UpdaterError::NotConfigured);
    }
    let mut stored = load(services);
    let url = endpoint(channel_of(&stored))
        .parse()
        .map_err(|_| UpdaterError::Failed)?;
    let updater = app
        .updater_builder()
        .pubkey(PUBKEY.trim())
        .endpoints(vec![url])?
        .timeout(REQUEST_TIMEOUT)
        .build()?;
    let found = updater.check().await;
    // The time of the attempt is remembered whatever came of it, so a broken feed is asked once a
    // day and not every hour.
    stored.last_checked_at = Some(now_ms());
    let _ = save(services, &stored);
    let found = found?;
    pending.update().clone_from(&found);
    // Read again: the person may have changed a setting while the request was out.
    let mut stored = load(services);
    match &found {
        Some(update) => stored.record.found(
            Release {
                version: update.version.clone(),
                notes: update.body.clone(),
            },
            env!("CARGO_PKG_VERSION"),
        ),
        None => stored.record.clear_found(),
    }
    save(services, &stored)?;
    changed(app);
    Ok(match found {
        Some(update) => CheckResult::Available {
            version: update.version.clone(),
            notes: update.body.clone(),
        },
        None => CheckResult::UpToDate,
    })
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_millis()).unwrap_or(0))
}

fn view(services: &DataServices, pending: &Pending) -> UpdaterState {
    let stored = load(services);
    let current = env!("CARGO_PKG_VERSION");
    let available = stored.record.available(current).cloned();
    UpdaterState {
        configured: pubkey_configured(PUBKEY),
        auto: stored.auto,
        channel: channel_of(&stored),
        current_version: current,
        last_checked_at: stored.last_checked_at,
        skipped: available
            .as_ref()
            .is_some_and(|release| stored.record.is_skipped(&release.version)),
        available,
        phase: pending.phase(),
        whats_new: stored.record.whats_new(current).cloned(),
    }
}

#[tauri::command]
pub fn updater_state(
    services: State<'_, DataServices>,
    pending: State<'_, Pending>,
) -> UpdaterState {
    view(&services, &pending)
}

#[tauri::command]
pub fn updater_set(
    app: AppHandle,
    services: State<'_, DataServices>,
    pending: State<'_, Pending>,
    auto: Option<bool>,
    channel: Option<Channel>,
) -> Result<UpdaterState, UpdaterError> {
    let mut stored = load(&services);
    stored.auto = auto.unwrap_or(stored.auto);
    if let Some(channel) = channel {
        // Another channel is another feed: forget what was found on the old one.
        stored.channel = Some(channel);
        stored.notified_version = None;
        stored.record.clear_found();
        *pending.update() = None;
    }
    save(&services, &stored)?;
    changed(&app);
    Ok(view(&services, &pending))
}

/// "Skip this version": the notch stops showing it; a newer one is told again.
#[tauri::command]
pub fn updater_skip(
    app: AppHandle,
    services: State<'_, DataServices>,
    version: String,
) -> Result<(), UpdaterError> {
    let mut stored = load(&services);
    // Only what was really found can be skipped, so a page cannot silence a future version.
    let known = stored
        .record
        .available(env!("CARGO_PKG_VERSION"))
        .is_some_and(|release| release.version == version);
    if known {
        stored.record.skip(&version);
        save(&services, &stored)?;
        changed(&app);
    }
    Ok(())
}

/// The person has seen what is new in the version now running.
#[tauri::command]
pub fn updater_seen(app: AppHandle, services: State<'_, DataServices>) -> Result<(), UpdaterError> {
    let mut stored = load(&services);
    stored.record.whats_new_seen();
    save(&services, &stored)?;
    changed(&app);
    Ok(())
}

/// "Check for updates": one request, started by the user.
#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    services: State<'_, DataServices>,
    pending: State<'_, Pending>,
) -> Result<CheckResult, UpdaterError> {
    check(&app, &services, &pending).await
}

/// Downloads the update, verifies its signature and installs it, telling the windows how far it
/// is. The caller restarts Pewit afterwards (`app_restart`).
#[tauri::command]
pub async fn updater_install(
    app: AppHandle,
    services: State<'_, DataServices>,
    pending: State<'_, Pending>,
) -> Result<(), UpdaterError> {
    if !pending.begin() {
        // A second click while the first download runs: that one carries on.
        return Err(UpdaterError::Busy);
    }
    changed(&app);
    let result = install(&app, &services, &pending).await;
    set_phase(
        &app,
        match result {
            // It stays "installing" until the restart, so it cannot be started twice.
            Ok(()) => Phase::Installing,
            Err(error) => Phase::Failed { error },
        },
    );
    result
}

async fn install(
    app: &AppHandle,
    services: &DataServices,
    pending: &Pending,
) -> Result<(), UpdaterError> {
    let found = pending.update().take();
    let update = match found {
        Some(update) => update,
        // Found before a restart, or a retry after a failure: ask the feed again.
        None => {
            check(app, services, pending).await?;
            pending
                .update()
                .take()
                .ok_or(UpdaterError::NothingToInstall)?
        }
    };
    let release = Release {
        version: update.version.clone(),
        notes: update.body.clone(),
    };
    let mut done: u64 = 0;
    update
        .download_and_install(
            |chunk, total| {
                done = done.saturating_add(u64::try_from(chunk).unwrap_or(u64::MAX));
                set_phase(
                    app,
                    Phase::Downloading {
                        percent: percent(done, total),
                    },
                );
            },
            || set_phase(app, Phase::Installing),
        )
        .await?;
    let mut stored = load(services);
    stored.record.installed(release);
    // The update is in place; failing to remember what was new must not call it a failure.
    let _ = save(services, &stored);
    Ok(())
}

fn announcement(language: &str, version: &str) -> (&'static str, String) {
    if language.starts_with("id") {
        (
            "Pembaruan Pewit tersedia",
            format!("Versi {version} siap. Lihat apa yang baru."),
        )
    } else {
        (
            "A Pewit update is available",
            format!("Version {version} is ready. See what is new."),
        )
    }
}

fn daily_question(language: &str) -> (&'static str, &'static str) {
    if language.starts_with("id") {
        (
            "Kabari kalau ada versi baru?",
            "Cek sehari sekali ke GitHub.",
        )
    } else {
        ("Hear about new versions?", "One check a day with GitHub.")
    }
}

/// Once, when the daily check is off: asks in the island whether to turn it on. No request is made
/// unless the answer is yes. Without the island (or before the first-run setup is done) it waits
/// for another start; Settings has the switch either way.
fn ask_about_daily_check(app: &AppHandle) {
    let services = app.state::<DataServices>();
    let mut stored = load(&services);
    let onboarded = app
        .try_state::<crate::app_state::AppState>()
        .is_some_and(|state| state.prefs().onboarded);
    if !onboarded || !pubkey_configured(PUBKEY) || !stored.record.should_ask_daily(stored.auto) {
        return;
    }
    let (title, body) = daily_question(&super::locale::preferred_language());
    if super::island::post(app, IslandKind::UpdateAsk, title, body, None) {
        stored.record.asked_daily();
        let _ = save(&services, &stored);
    }
}

/// The daily check, when the user turned it on. It only tells; it never installs.
pub fn start_daily_check(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio_sleep(FIRST_CHECK_DELAY).await;
        ask_about_daily_check(&app);
        loop {
            daily_check(&app).await;
            tokio_sleep(LOOP_EVERY).await;
        }
    });
}

async fn tokio_sleep(duration: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(duration)).await;
}

async fn daily_check(app: &AppHandle) {
    let services = app.state::<DataServices>();
    let pending = app.state::<Pending>();
    let stored = load(&services);
    if !auto_check_due(stored.auto, stored.last_checked_at, now_ms()) {
        return;
    }
    let Ok(CheckResult::Available { version, .. }) = check(app, &services, &pending).await else {
        return;
    };
    let mut stored = load(&services);
    if stored.notified_version.as_deref() == Some(version.as_str())
        || stored.record.is_skipped(&version)
    {
        return;
    }
    let (title, body) = announcement(&super::locale::preferred_language(), &version);
    // The island when someone can see it (D-073), else a notification that waits.
    if super::island::post(app, IslandKind::Update, title, &body, None)
        || app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show()
            .is_ok()
    {
        stored.notified_version = Some(version);
        let _ = save(&services, &stored);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The crash of beta.7: "Check for updates" built an updater while the plugin whose state it
    /// reads was never registered, and the release build aborts on that panic.
    #[test]
    fn an_updater_can_be_built_once_the_plugin_is_registered() {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        let from_config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).expect("tauri.conf.json");
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), from_config["plugins"]["updater"].clone());
        let app = tauri::test::mock_builder()
            .plugin(plugin())
            .build(context)
            .expect("the app starts with the updater plugin");
        let url = feed_url(Channel::Stable).parse().expect("url");
        let built = app
            .handle()
            .updater_builder()
            .pubkey(PUBKEY.trim())
            .endpoints(vec![url])
            .and_then(|builder| builder.build());
        assert!(built.is_ok(), "{:?}", built.err());
    }

    #[test]
    fn the_app_config_carries_the_plugin_entry_the_plugin_needs_to_start() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).expect("tauri.conf.json");
        assert!(config["plugins"]["updater"]["pubkey"].is_string());
    }

    /// The Tauri CLI decodes the key in the config when it builds the update archive, and the
    /// compiled-in key must be the same one: two copies of one key, never two keys.
    #[test]
    fn the_config_key_is_the_compiled_in_key() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).expect("tauri.conf.json");
        assert_eq!(
            config["plugins"]["updater"]["pubkey"]
                .as_str()
                .map(str::trim),
            Some(PUBKEY.trim())
        );
    }

    #[test]
    fn each_channel_has_its_own_feed_in_the_updater_release() {
        assert_eq!(
            feed_url(Channel::Stable),
            "https://github.com/irfanfaiz25/pewit/releases/download/updater-feed/latest.json"
        );
        assert!(feed_url(Channel::Beta).ends_with("/latest-beta.json"));
    }

    #[test]
    fn a_beta_follows_betas_and_a_release_follows_releases_by_default() {
        assert_eq!(default_channel("1.0.0-beta.4"), Channel::Beta);
        assert_eq!(default_channel("1.0.0"), Channel::Stable);
    }

    #[test]
    fn only_a_real_key_counts_as_configured() {
        assert!(
            pubkey_configured(PUBKEY),
            "updater.pub must hold the real public key"
        );
        assert!(!pubkey_configured("PLACEHOLDER: not yet"));
        assert!(!pubkey_configured(""));
        // base64 of "untrusted comment: minisign public key: ABC\nRWQ...".
        assert!(pubkey_configured(
            "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEFCQwpSV1E=\n"
        ));
    }

    #[test]
    fn the_daily_check_is_off_by_default_and_runs_once_a_day() {
        let now = 10 * DAY_MS;
        assert!(!auto_check_due(false, None, now), "off means off");
        assert!(auto_check_due(true, None, now), "never checked");
        assert!(!auto_check_due(true, Some(now - 1000), now), "just checked");
        assert!(auto_check_due(true, Some(now - DAY_MS), now), "a day ago");
        assert!(
            auto_check_due(true, Some(now + DAY_MS), now),
            "a clock that went back"
        );
    }

    #[test]
    fn what_is_stored_survives_a_round_trip_and_unknown_fields_are_ignored() {
        let stored = Stored {
            auto: true,
            channel: Some(Channel::Beta),
            last_checked_at: Some(5),
            notified_version: Some("1.0.0-beta.5".into()),
            record: UpdateRecord::default(),
        };
        let text = serde_json::to_string(&stored).unwrap();
        assert_eq!(serde_json::from_str::<Stored>(&text).unwrap(), stored);
        let old: Stored = serde_json::from_str(r#"{"auto":true,"future":1}"#).unwrap();
        assert!(old.auto && old.channel.is_none());
    }

    #[test]
    fn progress_is_a_percent_only_when_the_size_is_known() {
        assert_eq!(percent(0, Some(200)), Some(0));
        assert_eq!(percent(50, Some(200)), Some(25));
        assert_eq!(percent(300, Some(200)), Some(100), "never past the end");
        assert_eq!(percent(10, None), None);
        assert_eq!(percent(10, Some(0)), None);
    }

    #[test]
    fn a_second_install_is_refused_while_one_runs_and_allowed_after_a_failure() {
        let pending = Pending::default();
        assert!(pending.begin());
        assert!(!pending.begin());
        pending.set_phase(Phase::Installing);
        assert!(!pending.begin());
        pending.set_phase(Phase::Failed {
            error: UpdaterError::Network,
        });
        assert!(pending.begin());
    }

    #[test]
    fn the_announcement_speaks_both_languages() {
        assert_eq!(
            announcement("en-US", "1.0.0").0,
            "A Pewit update is available"
        );
        assert!(announcement("id-ID", "1.0.0").1.contains("1.0.0"));
    }
}
