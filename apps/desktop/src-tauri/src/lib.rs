//! Pewit core. Layers (see `docs/ARCHITECTURE.md`): commands -> domain -> store, plus native.
//! Phase 0 only exposes a tiny `app_info` command to prove the IPC path end to end.

#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]

use serde::Serialize;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
}

/// Static facts about this build. Pure, so it is trivially testable.
pub fn app_info_value() -> AppInfo {
    AppInfo {
        name: "Pewit",
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
fn app_info() -> AppInfo {
    app_info_value()
}

pub fn run() {
    let result = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![app_info])
        .run(tauri::generate_context!());

    if let Err(error) = result {
        eprintln!("Pewit failed to start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_reports_name_and_crate_version() {
        let info = app_info_value();
        assert_eq!(info.name, "Pewit");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
    }
}
