//! Everything that talks to macOS directly. This is the only place `unsafe` may appear.

pub mod about;
pub mod appearance;
pub mod archive;
pub mod backup;
pub mod capture;
pub mod crashlog;
pub mod docs_folder;
pub mod docs_watch;
pub mod editor;
pub mod export;
pub mod instance;
pub mod locale;
pub mod login;
pub mod main_window;
pub mod notch;
pub mod notify;
pub mod ocr;
pub mod onboarding;
pub mod panel_mode;
pub mod panels;
pub mod perf;
pub mod shortcut;
pub mod sticky;
pub mod toast;
pub mod tray;
pub mod updater;
