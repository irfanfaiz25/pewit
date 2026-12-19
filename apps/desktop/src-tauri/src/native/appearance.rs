//! The look and the language of every window, kept in the preferences and told to all windows. The editor's
//! Markdown marks setting travels with them, since every editor window needs it too (D-099).

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::app_state::AppState;
use crate::store::prefs::{LanguagePref, MarkdownMarks, Prefs, Theme};

/// Event every window listens to.
const CHANGED: &str = "appearance://changed";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    pub theme: Theme,
    pub language: LanguagePref,
    /// Missing from a window built before the setting existed: keep the default.
    #[serde(default)]
    pub markdown_marks: MarkdownMarks,
}

impl Appearance {
    fn of(prefs: &Prefs) -> Self {
        Self {
            theme: prefs.theme,
            language: prefs.language,
            markdown_marks: prefs.markdown_marks,
        }
    }

    fn put(self, prefs: &mut Prefs) {
        prefs.theme = self.theme;
        prefs.language = self.language;
        prefs.markdown_marks = self.markdown_marks;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AppearanceError {
    SaveFailed,
}

#[tauri::command]
pub fn appearance_get(state: State<'_, AppState>) -> Appearance {
    Appearance::of(&state.prefs())
}

#[tauri::command]
pub fn appearance_set(
    app: AppHandle,
    state: State<'_, AppState>,
    appearance: Appearance,
) -> Result<Appearance, AppearanceError> {
    let previous = {
        let mut prefs = state.prefs();
        let before = Appearance::of(&prefs);
        appearance.put(&mut prefs);
        before
    };
    if state.save().is_err() {
        previous.put(&mut state.prefs());
        return Err(AppearanceError::SaveFailed);
    }
    let _ = app.emit(CHANGED, appearance);
    Ok(appearance)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_marks_setting_travels_in_camel_case_and_defaults_when_missing() {
        let old: Appearance =
            serde_json::from_value(json!({"theme": "ink", "language": "id"})).unwrap();
        assert_eq!(old.markdown_marks, MarkdownMarks::Editing);
        let new: Appearance = serde_json::from_value(
            json!({"theme": "system", "language": "auto", "markdownMarks": "never"}),
        )
        .unwrap();
        assert_eq!(new.markdown_marks, MarkdownMarks::Never);
        assert_eq!(serde_json::to_value(new).unwrap()["markdownMarks"], "never");
    }

    #[test]
    fn put_and_of_round_trip_through_the_prefs() {
        let mut prefs = Prefs::default();
        let wanted = Appearance {
            theme: Theme::Paper,
            language: LanguagePref::En,
            markdown_marks: MarkdownMarks::Never,
        };
        wanted.put(&mut prefs);
        assert_eq!(Appearance::of(&prefs), wanted);
    }
}
