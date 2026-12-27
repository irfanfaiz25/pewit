//! Settings: small key-value pairs (the preferences are one of them).

use super::Services;
use crate::domain::error::AppError;
use crate::domain::glass::NotchBackground;
use crate::domain::hover::NotchHover;
use crate::domain::island_modules::IslandModules;
use crate::domain::mascot::MascotMode;
use crate::domain::music::MusicPrefs;
use crate::domain::pill::{self, NotchStyle};
use crate::store::settings as store;

/// "Show alerts in the notch" (D-073): reminders, check-ins and updates grow out of the notch.
const ISLAND_ALERTS: &str = "island_alerts";

/// "Show status in the closed notch" (D-107): the notch widens a little while something needs the person.
const ISLAND_STATUS: &str = "island_status";

/// The notch's hover waits (D-109), in milliseconds.
const HOVER_OPEN_MS: &str = "notch_hover_open_ms";
const HOVER_CLOSE_MS: &str = "notch_hover_close_ms";

/// "Swipe to open and close" (D-111): two-finger swipes on the notch.
const NOTCH_SWIPE: &str = "notch_swipe";

/// Which tabs the dock shows and in what order (D-116), as JSON.
const ISLAND_MODULES: &str = "island_modules";

/// Where the floating pill rests (D-112): points from the middle of the display, along the top.
const PILL_OFFSET: &str = "notch_pill_offset";

/// How the notch looks on a Mac without one (D-137): `floating` (the default) or `attached`.
const NOTCH_STYLE: &str = "notch_style";
const NOTCH_BACKGROUND: &str = "notch_background";

/// How lively the lapwing on the island is (D-125): `off`, `calm` (the default) or `lively`.
const ISLAND_MASCOT: &str = "island_mascot";

/// The music module (D-143): on or off, its look, and whether a new track is said in the island. JSON.
const ISLAND_MUSIC: &str = "island_music";

impl Services {
    pub fn music_prefs_get(&self) -> Result<MusicPrefs, AppError> {
        Ok(MusicPrefs::parse(
            self.settings_get(ISLAND_MUSIC)?.as_deref(),
        ))
    }

    pub fn music_prefs_set(&self, prefs: MusicPrefs) -> Result<(), AppError> {
        let json = serde_json::to_string(&prefs).map_err(AppError::storage)?;
        self.settings_set(ISLAND_MUSIC, &json)
    }

    pub fn island_mascot_get(&self) -> Result<MascotMode, AppError> {
        Ok(MascotMode::parse(
            self.settings_get(ISLAND_MASCOT)?.as_deref(),
        ))
    }

    pub fn island_mascot_set(&self, mode: MascotMode) -> Result<(), AppError> {
        self.settings_set(ISLAND_MASCOT, mode.as_str())
    }

    /// Whether the closed notch shows a status when something needs the person (on unless turned off).
    pub fn island_status_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ISLAND_STATUS)?.as_deref() != Some("false"))
    }

    pub fn island_status_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ISLAND_STATUS, if enabled { "true" } else { "false" })
    }

    /// How long the notch waits before the peek opens and closes (the defaults until changed).
    pub fn notch_hover_get(&self) -> Result<NotchHover, AppError> {
        let fallback = NotchHover::default();
        Ok(NotchHover {
            open_ms: NotchHover::parse_ms(
                self.settings_get(HOVER_OPEN_MS)?.as_deref(),
                fallback.open_ms,
            ),
            close_ms: NotchHover::parse_ms(
                self.settings_get(HOVER_CLOSE_MS)?.as_deref(),
                fallback.close_ms,
            ),
        })
    }

    /// Saves both waits inside the limits, in one transaction, and returns what was saved.
    pub fn notch_hover_set(&self, hover: NotchHover) -> Result<NotchHover, AppError> {
        let hover = hover.clamped();
        self.write(|tx, _, _| {
            store::set(tx, HOVER_OPEN_MS, &hover.open_ms.to_string())?;
            store::set(tx, HOVER_CLOSE_MS, &hover.close_ms.to_string())?;
            Ok(())
        })?;
        Ok(hover)
    }

    /// Whether swipes open and close the notch (on unless turned off).
    pub fn notch_swipe_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(NOTCH_SWIPE)?.as_deref() != Some("false"))
    }

    pub fn notch_swipe_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(NOTCH_SWIPE, if enabled { "true" } else { "false" })
    }

    /// The dock's tabs: the person's order and the ones they hid (the default until changed).
    pub fn island_modules_get(&self) -> Result<IslandModules, AppError> {
        Ok(IslandModules::parse(
            self.settings_get(ISLAND_MODULES)?.as_deref(),
        ))
    }

    /// Saves the choice with bad entries dropped, and returns what was saved.
    pub fn island_modules_set(&self, modules: IslandModules) -> Result<IslandModules, AppError> {
        let modules = modules.sanitized();
        let json = serde_json::to_string(&modules).map_err(AppError::storage)?;
        self.settings_set(ISLAND_MODULES, &json)?;
        Ok(modules)
    }

    /// Where the floating pill rests, as a distance from the middle (the middle until it is moved).
    pub fn notch_pill_offset_get(&self) -> Result<f64, AppError> {
        Ok(pill::parse_offset(
            self.settings_get(PILL_OFFSET)?.as_deref(),
        ))
    }

    pub fn notch_pill_offset_set(&self, offset: f64) -> Result<(), AppError> {
        self.settings_set(PILL_OFFSET, &offset.to_string())
    }

    /// How the notch looks on a Mac without a hardware notch (the floating pill until `attached` is chosen).
    pub fn notch_style_get(&self) -> Result<NotchStyle, AppError> {
        Ok(NotchStyle::parse(
            self.settings_get(NOTCH_STYLE)?.as_deref(),
        ))
    }

    pub fn notch_style_set(&self, style: NotchStyle) -> Result<(), AppError> {
        self.settings_set(NOTCH_STYLE, style.as_str())
    }

    /// What is behind the open notch panel (glass until solid is chosen, D-167).
    pub fn notch_background_get(&self) -> Result<NotchBackground, AppError> {
        Ok(NotchBackground::parse(
            self.settings_get(NOTCH_BACKGROUND)?.as_deref(),
        ))
    }

    pub fn notch_background_set(&self, background: NotchBackground) -> Result<(), AppError> {
        self.settings_set(NOTCH_BACKGROUND, background.as_str())
    }

    /// Whether alerts show in the island (on unless turned off).
    pub fn island_alerts_get(&self) -> Result<bool, AppError> {
        Ok(self.settings_get(ISLAND_ALERTS)?.as_deref() != Some("false"))
    }

    pub fn island_alerts_set(&self, enabled: bool) -> Result<(), AppError> {
        self.settings_set(ISLAND_ALERTS, if enabled { "true" } else { "false" })
    }

    pub fn settings_get(&self, key: &str) -> Result<Option<String>, AppError> {
        self.read(|conn, _| Ok(store::get(conn, key)?))
    }

    pub fn settings_set(&self, key: &str, value: &str) -> Result<(), AppError> {
        self.write(|tx, _, _| Ok(store::set(tx, key, value)?))
    }
}

#[cfg(test)]
mod tests {
    use crate::domain::island_modules::IslandModules;
    use crate::services::testing::fixture;

    #[test]
    fn a_setting_is_stored_and_replaced() {
        let (services, _) = fixture();
        assert_eq!(services.settings_get("k").unwrap(), None);
        services.settings_set("k", "1").unwrap();
        services.settings_set("k", "2").unwrap();
        assert_eq!(services.settings_get("k").unwrap().as_deref(), Some("2"));
    }

    #[test]
    fn music_is_off_until_turned_on_and_keeps_its_look() {
        use crate::domain::music::{MusicPrefs, MusicStyle};
        let (services, _) = fixture();
        assert!(!services.music_prefs_get().unwrap().enabled);
        let chosen = MusicPrefs {
            enabled: true,
            style: MusicStyle::Sticker,
            announce: false,
        };
        services.music_prefs_set(chosen).unwrap();
        assert_eq!(services.music_prefs_get().unwrap(), chosen);
    }

    #[test]
    fn island_status_is_on_until_turned_off_and_apart_from_alerts() {
        let (services, _) = fixture();
        assert!(services.island_status_get().unwrap());
        services.island_status_set(false).unwrap();
        assert!(!services.island_status_get().unwrap());
        assert!(services.island_alerts_get().unwrap());
        services.island_status_set(true).unwrap();
        assert!(services.island_status_get().unwrap());
    }

    #[test]
    fn notch_hover_has_defaults_and_keeps_what_is_saved_inside_the_limits() {
        use crate::domain::hover::{MAX_MS, MIN_MS, NotchHover};
        let (services, _) = fixture();
        assert_eq!(services.notch_hover_get().unwrap(), NotchHover::default());
        let saved = services
            .notch_hover_set(NotchHover {
                open_ms: 20,
                close_ms: 5000,
            })
            .unwrap();
        assert_eq!(
            saved,
            NotchHover {
                open_ms: MIN_MS,
                close_ms: MAX_MS
            }
        );
        assert_eq!(services.notch_hover_get().unwrap(), saved);
    }

    #[test]
    fn notch_swipe_is_on_until_turned_off_and_apart_from_the_other_notch_settings() {
        let (services, _) = fixture();
        assert!(services.notch_swipe_get().unwrap());
        services.notch_swipe_set(false).unwrap();
        assert!(!services.notch_swipe_get().unwrap());
        assert!(services.island_status_get().unwrap());
        services.notch_swipe_set(true).unwrap();
        assert!(services.notch_swipe_get().unwrap());
    }

    #[test]
    fn the_dock_is_the_default_until_the_person_changes_it() {
        let (services, _) = fixture();
        assert_eq!(
            services.island_modules_get().unwrap(),
            IslandModules::default()
        );
        let saved = services
            .island_modules_set(IslandModules {
                order: vec!["notes".into(), "Bad Id".into()],
                hidden: vec!["home".into(), "docs".into()],
            })
            .unwrap();
        assert_eq!(saved.order, vec!["notes".to_owned()]);
        assert_eq!(saved.hidden, vec!["docs".to_owned()]);
        assert_eq!(services.island_modules_get().unwrap(), saved);
    }

    #[test]
    fn the_pill_rests_in_the_middle_until_it_is_moved() {
        let (services, _) = fixture();
        assert!(services.notch_pill_offset_get().unwrap().abs() < f64::EPSILON);
        services.notch_pill_offset_set(-123.5).unwrap();
        assert!((services.notch_pill_offset_get().unwrap() + 123.5).abs() < f64::EPSILON);
    }

    #[test]
    fn the_notch_floats_on_a_mac_without_one_until_attached_is_chosen() {
        use crate::domain::pill::NotchStyle;
        let (services, _) = fixture();
        assert_eq!(services.notch_style_get().unwrap(), NotchStyle::Floating);
        services.notch_style_set(NotchStyle::Attached).unwrap();
        assert_eq!(services.notch_style_get().unwrap(), NotchStyle::Attached);
        services.notch_style_set(NotchStyle::Floating).unwrap();
        assert_eq!(services.notch_style_get().unwrap(), NotchStyle::Floating);
    }

    #[test]
    fn the_panel_is_glass_until_solid_is_chosen() {
        use crate::domain::glass::NotchBackground;
        let (services, _) = fixture();
        assert_eq!(
            services.notch_background_get().unwrap(),
            NotchBackground::Glass
        );
        services
            .notch_background_set(NotchBackground::Solid)
            .unwrap();
        assert_eq!(
            services.notch_background_get().unwrap(),
            NotchBackground::Solid
        );
    }

    #[test]
    fn island_alerts_are_on_until_turned_off() {
        let (services, _) = fixture();
        assert!(services.island_alerts_get().unwrap());
        services.island_alerts_set(false).unwrap();
        assert!(!services.island_alerts_get().unwrap());
        services.island_alerts_set(true).unwrap();
        assert!(services.island_alerts_get().unwrap());
    }
}
