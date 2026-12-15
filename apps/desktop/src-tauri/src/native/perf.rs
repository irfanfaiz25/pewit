//! Shortcut-to-visible latency: the time between the global shortcut being pressed and the panel
//! being painted on screen. The budget is 100 ms (docs/PRODUCT.md).
//!
//! The shortcut handler calls `mark`; the UI calls `perf_report_visible` once the panel has been
//! painted, and gets the elapsed time back. Set `PEWIT_PERF_LOG=1` to print each measurement.

use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use tauri::State;

#[derive(Default)]
pub struct Latency(Mutex<Option<Instant>>);

impl Latency {
    /// Remembers the moment the shortcut was pressed.
    pub fn mark(&self) {
        self.mark_at(Instant::now());
    }

    fn mark_at(&self, at: Instant) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(at);
    }

    /// Milliseconds since the mark, once. A second call returns `None` until the next mark, so a
    /// panel that is painted for other reasons is never counted.
    pub fn take_ms(&self) -> Option<u64> {
        self.take_ms_at(Instant::now())
    }

    fn take_ms_at(&self, now: Instant) -> Option<u64> {
        let marked = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()?;
        let elapsed = now.saturating_duration_since(marked);
        Some(u64::try_from(elapsed.as_millis()).unwrap_or(u64::MAX))
    }
}

/// Called by a panel's UI after its first painted frame following the shortcut.
#[tauri::command]
pub fn perf_report_visible(kind: String, latency: State<'_, Latency>) -> Option<u64> {
    let ms = latency.take_ms()?;
    if cfg!(debug_assertions) || std::env::var_os("PEWIT_PERF_LOG").is_some() {
        eprintln!("[perf] shortcut_to_visible kind={kind} ms={ms}");
    }
    Some(ms)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn reports_the_time_since_the_mark_once() {
        let latency = Latency::default();
        let start = Instant::now();
        latency.mark_at(start);
        assert_eq!(
            latency.take_ms_at(start + Duration::from_millis(42)),
            Some(42)
        );
        assert_eq!(latency.take_ms_at(start + Duration::from_millis(90)), None);
    }

    #[test]
    fn nothing_is_reported_without_a_mark() {
        assert_eq!(Latency::default().take_ms(), None);
    }

    #[test]
    fn a_new_mark_replaces_the_old_one() {
        let latency = Latency::default();
        let start = Instant::now();
        latency.mark_at(start);
        latency.mark_at(start + Duration::from_millis(100));
        assert_eq!(
            latency.take_ms_at(start + Duration::from_millis(130)),
            Some(30)
        );
    }
}
