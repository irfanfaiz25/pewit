//! What is behind the open notch panel (D-167): dark glass, or solid black. Pure, so the rules are tested here.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The person's choice in Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum NotchBackground {
    /// Black under the tabs, fading into what is behind the panel, blurred and darkened.
    #[default]
    Glass,
    Solid,
}

impl NotchBackground {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Glass => "glass",
            Self::Solid => "solid",
        }
    }

    /// The stored text, or glass for anything missing or unknown.
    pub fn parse(stored: Option<&str>) -> Self {
        match stored.map(str::trim) {
            Some("solid") => Self::Solid,
            _ => Self::Glass,
        }
    }
}

/// What decides whether the glass may show.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Conditions {
    pub background: NotchBackground,
    /// The effect was made and is behind the page.
    pub ready: bool,
    /// Accessibility settings of macOS.
    pub reduce_transparency: bool,
    pub increase_contrast: bool,
}

impl Conditions {
    /// Glass only when it was chosen, works, and macOS asks for neither less transparency nor more contrast.
    pub fn glass(self) -> bool {
        self.background == NotchBackground::Glass
            && self.ready
            && !self.reduce_transparency
            && !self.increase_contrast
    }
}

/// The page's motion tokens the glass moves with (`styles/tokens.css`; a test keeps them equal).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GlassMotion {
    /// Reduce Motion: the shape is just there.
    None,
    Expand,
    Collapse,
    Peek,
    Island,
}

/// A duration in seconds and the control points of its curve.
pub type Curve = (f64, [f32; 4]);

impl GlassMotion {
    pub const fn curve(self) -> Option<Curve> {
        match self {
            Self::None => None,
            Self::Expand => Some((0.32, [0.32, 1.12, 0.52, 1.0])),
            Self::Collapse => Some((0.22, [0.32, 0.72, 0.0, 1.0])),
            Self::Peek => Some((0.26, SPRING)),
            Self::Island => Some((0.34, SPRING)),
        }
    }
}

const SPRING: [f32; 4] = [0.34, 1.22, 0.64, 1.0];

/// The black shape as the page draws it, in points: centred in the window, `gap` under its top.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlassShape {
    pub width: f64,
    pub height: f64,
    pub radius: f64,
    /// 0 for a notch glued to the edge, `radius` for a floating pill.
    pub top_radius: f64,
}

impl GlassShape {
    /// Kept inside a window of this size; `None` when a number is not one.
    pub fn fitted(self, width: f64, height: f64) -> Option<Self> {
        let all = [self.width, self.height, self.radius, self.top_radius];
        if !all.iter().all(|value| value.is_finite()) {
            return None;
        }
        let width = self.width.clamp(0.0, width.max(0.0));
        let height = self.height.clamp(0.0, height.max(0.0));
        let most = (width / 2.0).min(height / 2.0);
        Some(Self {
            width,
            height,
            radius: self.radius.clamp(0.0, most),
            top_radius: self.top_radius.clamp(0.0, most),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glass_is_the_default_and_solid_is_kept() {
        assert_eq!(NotchBackground::parse(None), NotchBackground::Glass);
        assert_eq!(
            NotchBackground::parse(Some("paper")),
            NotchBackground::Glass
        );
        for background in [NotchBackground::Glass, NotchBackground::Solid] {
            assert_eq!(
                NotchBackground::parse(Some(background.as_str())),
                background
            );
        }
    }

    #[test]
    fn any_one_reason_makes_it_solid() {
        let fine = Conditions {
            ready: true,
            ..Conditions::default()
        };
        assert!(fine.glass());
        for solid in [
            Conditions {
                ready: false,
                ..fine
            },
            Conditions {
                background: NotchBackground::Solid,
                ..fine
            },
            Conditions {
                reduce_transparency: true,
                ..fine
            },
            Conditions {
                increase_contrast: true,
                ..fine
            },
        ] {
            assert!(!solid.glass(), "{solid:?}");
        }
    }

    #[test]
    fn a_shape_stays_in_the_window_and_nonsense_is_refused() {
        let shape = GlassShape {
            width: 900.0,
            height: -4.0,
            radius: 34.0,
            top_radius: 0.0,
        };
        let fitted = shape.fitted(640.0, 580.0).unwrap();
        assert_eq!(
            (fitted.width, fitted.height, fitted.radius),
            (640.0, 0.0, 0.0)
        );
        let nan = GlassShape {
            width: f64::NAN,
            ..shape
        };
        assert_eq!(nan.fitted(640.0, 580.0), None);
    }

    /// The glass and the page's `clip-path` must move together, or the glass sticks out of the shape.
    #[test]
    fn the_curves_are_the_ones_in_tokens_css() {
        let css = include_str!("../../../src/styles/tokens.css");
        let value = |name: &str| {
            let start = css.find(&format!("  {name}: ")).unwrap() + name.len() + 4;
            css[start..].split(';').next().unwrap().to_owned()
        };
        let numbers = |text: &str| -> Vec<f32> {
            text.split_once("cubic-bezier(")
                .unwrap()
                .1
                .trim_end_matches(')')
                .split(',')
                .map(|part| part.trim().parse().unwrap())
                .collect()
        };
        for (motion, token) in [
            (GlassMotion::Expand, "--motion-expand"),
            (GlassMotion::Collapse, "--motion-collapse"),
            (GlassMotion::Peek, "--motion-peek"),
            (GlassMotion::Island, "--motion-shape-grow"),
        ] {
            let text = value(token);
            let (ms, curve) = text.split_once("ms ").unwrap();
            let curve = if curve.starts_with("var(") {
                value(curve.trim_start_matches("var(").trim_end_matches(')'))
            } else {
                curve.to_owned()
            };
            let (seconds, points) = motion.curve().unwrap();
            assert!(
                (seconds * 1000.0 - ms.parse::<f64>().unwrap()).abs() < 1e-6,
                "{token}"
            );
            assert_eq!(numbers(&curve), points, "{token}");
        }
    }
}
