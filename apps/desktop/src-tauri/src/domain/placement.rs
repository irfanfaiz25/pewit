//! Where windows go: sizes, default spots, keeping a window on screen, and which panels to show.
//!
//! All coordinates are logical points with the origin at the top-left of the primary display, the
//! same space Tauri uses. Nothing here touches the operating system.

use serde::{Deserialize, Serialize};

pub const MIN_WIDTH: f64 = 320.0;
pub const MIN_HEIGHT: f64 = 320.0;
pub const MAX_WIDTH: f64 = 720.0;
pub const MAX_HEIGHT: f64 = 900.0;
pub const DEFAULT_WIDTH: f64 = 360.0;
pub const DEFAULT_HEIGHT: f64 = 480.0;
/// Distance kept from the screen edge for a newly placed window.
pub const MARGIN: f64 = 24.0;

/// A window frame.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Placement {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// The visible area of a display.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl ScreenRect {
    fn right(&self) -> f64 {
        self.x + self.width
    }

    fn bottom(&self) -> f64 {
        self.y + self.height
    }

    /// Area of the overlap with a placement (0 when they do not touch).
    fn overlap(&self, placement: &Placement) -> f64 {
        let width =
            (self.right().min(placement.x + placement.width) - self.x.max(placement.x)).max(0.0);
        let height =
            (self.bottom().min(placement.y + placement.height) - self.y.max(placement.y)).max(0.0);
        width * height
    }
}

/// Keeps a size inside the limits of the sticky panel.
pub fn clamp_size(width: f64, height: f64) -> (f64, f64) {
    (
        width.clamp(MIN_WIDTH, MAX_WIDTH),
        height.clamp(MIN_HEIGHT, MAX_HEIGHT),
    )
}

/// Top-right corner of a screen, with a margin: where a sticky panel appears the first time.
pub fn default_placement(screen: ScreenRect) -> Placement {
    let (width, height) = clamp_size(DEFAULT_WIDTH, DEFAULT_HEIGHT);
    fit_placement(
        Placement {
            x: screen.right() - width - MARGIN,
            y: screen.y + MARGIN,
            width,
            height,
        },
        &[screen],
    )
}

/// Returns a placement that is fully visible on one of the screens.
///
/// The size is limited first (also to the screen). The screen with the largest overlap is used, or
/// the first one (the primary display) when the window is on none of them, which happens when a
/// display was unplugged. Then the window is moved just enough to be inside that screen.
pub fn fit_placement(placement: Placement, screens: &[ScreenRect]) -> Placement {
    let (width, height) = clamp_size(placement.width, placement.height);
    fit_within(
        Placement {
            width,
            height,
            ..placement
        },
        screens,
    )
}

/// Like `fit_placement` without the sticky panel's size limits (the caller has its own): the
/// window is only made no larger than its screen and moved just enough to be inside it.
pub fn fit_within(placement: Placement, screens: &[ScreenRect]) -> Placement {
    let Some(screen) = screen_of(placement, screens) else {
        return placement;
    };
    let width = placement.width.min(screen.width);
    let height = placement.height.min(screen.height);
    Placement {
        x: placement
            .x
            .clamp(screen.x, (screen.right() - width).max(screen.x)),
        y: placement
            .y
            .clamp(screen.y, (screen.bottom() - height).max(screen.y)),
        width,
        height,
    }
}

/// A stable name for a display, used to remember a window position per display.
pub fn display_key(name: &str, width: f64, height: f64) -> String {
    format!("{}@{}x{}", name.trim(), width.round(), height.round())
}

/// Which panels the user wants.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PanelMode {
    /// The notch panel on a Mac with a notch, the sticky panel everywhere else.
    #[default]
    Auto,
    Notch,
    Sticky,
    Both,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EffectivePanels {
    pub notch: bool,
    pub sticky: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrimaryPanel {
    Notch,
    Sticky,
}

pub fn effective_panels(mode: PanelMode, has_notch: bool) -> EffectivePanels {
    match mode {
        PanelMode::Auto => EffectivePanels {
            notch: has_notch,
            sticky: !has_notch,
        },
        PanelMode::Notch => EffectivePanels {
            notch: true,
            sticky: false,
        },
        PanelMode::Sticky => EffectivePanels {
            notch: false,
            sticky: true,
        },
        PanelMode::Both => EffectivePanels {
            notch: true,
            sticky: true,
        },
    }
}

/// Whether the saved mode would show other panels than the ones that are open now. Panels are
/// created at startup, so a change applies the next time Pewit starts.
pub fn restart_needed(saved: PanelMode, has_notch: bool, active: EffectivePanels) -> bool {
    effective_panels(saved, has_notch) != active
}

/// The panel the global shortcut toggles. With both panels it is the one used last (the notch
/// before any was used); with one panel it is that one.
pub fn primary_panel(
    panels: EffectivePanels,
    last_used: Option<PrimaryPanel>,
) -> Option<PrimaryPanel> {
    if panels.notch && panels.sticky && last_used == Some(PrimaryPanel::Sticky) {
        Some(PrimaryPanel::Sticky)
    } else if panels.notch {
        Some(PrimaryPanel::Notch)
    } else if panels.sticky {
        Some(PrimaryPanel::Sticky)
    } else {
        None
    }
}

/// The panel a click on the Dock icon brings back: the sticky panel when there is one (it is the
/// one that can be hidden, closed or collapsed), otherwise the notch panel.
pub fn reopen_target(panels: EffectivePanels) -> Option<PrimaryPanel> {
    if panels.sticky {
        Some(PrimaryPanel::Sticky)
    } else if panels.notch {
        Some(PrimaryPanel::Notch)
    } else {
        None
    }
}

/// Whether the sticky panel sits above ordinary windows. Pinned, it always does. Unpinned, it does
/// while Pewit is the active app (so Cmd+Tab or the Dock brings it over a full-screen app) and
/// falls back to an ordinary window as soon as another app is activated.
pub fn sticky_floats(pinned: bool, app_active: bool) -> bool {
    pinned || app_active
}

/// The screen a window is on: the one it overlaps most, or the primary display (the first) when
/// it is on none of them.
pub fn screen_of(placement: Placement, screens: &[ScreenRect]) -> Option<ScreenRect> {
    if screens.iter().all(|s| s.overlap(&placement) == 0.0) {
        return screens.first().copied();
    }
    screens
        .iter()
        .copied()
        .max_by(|a, b| a.overlap(&placement).total_cmp(&b.overlap(&placement)))
}

/// Height of the collapsed sticky panel: its title row plus the transparent margin around the
/// sheet (12 pt a side, see `DESIGN.md` §7).
pub const COLLAPSED_HEIGHT: f64 = 72.0;

/// The three sizes of the sticky panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StickySize {
    /// The size the user gave it with the grip.
    #[default]
    Normal,
    /// Folded to its title row.
    Collapsed,
    /// As tall as the screen's visible area.
    Expanded,
}

/// The frame for a size, from the normal frame and the screen the panel is on. Collapsing keeps
/// the spot and the width; expanding keeps the width and fills the screen's height. Both are kept
/// fully on that screen. These frames skip the resize limits on purpose (collapsed is shorter than
/// the minimum, expanded may be taller than the maximum).
pub fn sized_frame(size: StickySize, normal: Placement, screen: ScreenRect) -> Placement {
    let (width, height, y) = match size {
        StickySize::Normal => return normal,
        StickySize::Collapsed => (normal.width.min(screen.width), COLLAPSED_HEIGHT, normal.y),
        StickySize::Expanded => (normal.width.min(screen.width), screen.height, screen.y),
    };
    Placement {
        x: normal
            .x
            .clamp(screen.x, (screen.right() - width).max(screen.x)),
        y: y.clamp(screen.y, (screen.bottom() - height).max(screen.y)),
        width,
        height,
    }
}

/// The normal frame to remember while the panel is collapsed or expanded and the user moves it:
/// the new spot with the normal size. Expanded keeps the normal top (its own top is the screen's).
pub fn normal_frame(size: StickySize, normal: Placement, current: Placement) -> Placement {
    match size {
        StickySize::Normal => current,
        StickySize::Collapsed => Placement {
            x: current.x,
            y: current.y,
            ..normal
        },
        StickySize::Expanded => Placement {
            x: current.x,
            ..normal
        },
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_normal_frame_follows_moves_but_keeps_its_size() {
        use super::*;
        let normal = Placement {
            x: 100.0,
            y: 100.0,
            width: 360.0,
            height: 480.0,
        };
        let moved = Placement {
            x: 300.0,
            y: 40.0,
            width: 360.0,
            height: COLLAPSED_HEIGHT,
        };
        assert_eq!(normal_frame(StickySize::Normal, normal, moved), moved);
        assert_eq!(
            normal_frame(StickySize::Collapsed, normal, moved),
            Placement {
                x: 300.0,
                y: 40.0,
                ..normal
            }
        );
        assert_eq!(
            normal_frame(StickySize::Expanded, normal, moved),
            Placement { x: 300.0, ..normal }
        );
    }

    #[test]
    fn a_restart_is_needed_only_when_the_panels_would_differ() {
        use super::*;
        // A Mac with a notch, started in Auto: the notch panel only.
        let active = effective_panels(PanelMode::Auto, true);
        assert!(!restart_needed(PanelMode::Auto, true, active));
        assert!(
            !restart_needed(PanelMode::Notch, true, active),
            "same panels"
        );
        assert!(restart_needed(PanelMode::Sticky, true, active));
        assert!(restart_needed(PanelMode::Both, true, active));
        // Without a notch, Auto already means the sticky panel.
        let sticky = effective_panels(PanelMode::Auto, false);
        assert!(!restart_needed(PanelMode::Sticky, false, sticky));
    }

    use super::*;

    const SCREEN: ScreenRect = ScreenRect {
        x: 0.0,
        y: 0.0,
        width: 1800.0,
        height: 1169.0,
    };
    const EXTERNAL: ScreenRect = ScreenRect {
        x: 1800.0,
        y: -200.0,
        width: 2560.0,
        height: 1440.0,
    };

    fn at(x: f64, y: f64, width: f64, height: f64) -> Placement {
        Placement {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn sizes_are_limited() {
        assert_eq!(clamp_size(10.0, 10.0), (MIN_WIDTH, MIN_HEIGHT));
        assert_eq!(clamp_size(5000.0, 5000.0), (MAX_WIDTH, MAX_HEIGHT));
        assert_eq!(clamp_size(400.0, 500.0), (400.0, 500.0));
    }

    #[test]
    fn the_first_placement_is_the_top_right_corner_with_a_margin() {
        let placement = default_placement(SCREEN);
        assert_eq!(placement.width, DEFAULT_WIDTH);
        assert_eq!(placement.y, MARGIN);
        assert_eq!(placement.x + placement.width, SCREEN.width - MARGIN);
    }

    #[test]
    fn a_window_that_fits_is_left_alone() {
        let placement = at(100.0, 100.0, 360.0, 480.0);
        assert_eq!(fit_placement(placement, &[SCREEN]), placement);
    }

    #[test]
    fn a_window_partly_off_screen_is_moved_inside() {
        let fitted = fit_placement(at(1700.0, 1000.0, 360.0, 480.0), &[SCREEN]);
        assert_eq!(fitted, at(1440.0, 689.0, 360.0, 480.0));
    }

    #[test]
    fn a_window_on_an_unplugged_display_returns_to_the_primary_one() {
        let fitted = fit_placement(at(3000.0, 100.0, 360.0, 480.0), &[SCREEN]);
        assert!(fitted.x >= SCREEN.x && fitted.x + fitted.width <= SCREEN.width);
        assert!(fitted.y >= SCREEN.y && fitted.y + fitted.height <= SCREEN.height);
    }

    #[test]
    fn the_display_with_the_largest_overlap_wins() {
        let on_external = at(2000.0, 100.0, 360.0, 480.0);
        let fitted = fit_placement(on_external, &[SCREEN, EXTERNAL]);
        assert_eq!(fitted, on_external);
        // Mostly on the primary screen, a little over the edge: stays on the primary screen.
        let mostly_primary = at(1500.0, 100.0, 400.0, 480.0);
        let fitted = fit_placement(mostly_primary, &[SCREEN, EXTERNAL]);
        assert!(fitted.x + fitted.width <= SCREEN.width);
    }

    #[test]
    fn a_window_bigger_than_the_screen_shrinks() {
        let small = ScreenRect {
            x: 0.0,
            y: 0.0,
            width: 500.0,
            height: 400.0,
        };
        let fitted = fit_placement(at(0.0, 0.0, 700.0, 800.0), &[small]);
        assert_eq!((fitted.width, fitted.height), (500.0, 400.0));
        assert_eq!((fitted.x, fitted.y), (0.0, 0.0));
    }

    #[test]
    fn without_screens_only_the_size_is_limited() {
        let fitted = fit_placement(at(5.0, 6.0, 10.0, 10.0), &[]);
        assert_eq!(fitted, at(5.0, 6.0, MIN_WIDTH, MIN_HEIGHT));
    }

    #[test]
    fn display_keys_are_stable_and_distinguish_displays() {
        assert_eq!(
            display_key(" Built-in Retina Display ", 1800.0, 1169.0),
            "Built-in Retina Display@1800x1169"
        );
        assert_ne!(
            display_key("LG", 2560.0, 1440.0),
            display_key("LG", 3840.0, 2160.0)
        );
    }

    #[test]
    fn auto_mode_uses_the_notch_when_there_is_one_and_the_sticky_panel_otherwise() {
        assert_eq!(
            effective_panels(PanelMode::Auto, true),
            EffectivePanels {
                notch: true,
                sticky: false
            }
        );
        assert_eq!(
            effective_panels(PanelMode::Auto, false),
            EffectivePanels {
                notch: false,
                sticky: true
            }
        );
    }

    #[test]
    fn explicit_modes_ignore_the_hardware() {
        for has_notch in [true, false] {
            assert!(effective_panels(PanelMode::Sticky, has_notch).sticky);
            assert!(!effective_panels(PanelMode::Sticky, has_notch).notch);
            assert!(effective_panels(PanelMode::Notch, has_notch).notch);
            let both = effective_panels(PanelMode::Both, has_notch);
            assert!(both.notch && both.sticky);
        }
    }

    #[test]
    fn the_shortcut_targets_the_notch_first_then_the_sticky_panel() {
        let both = effective_panels(PanelMode::Both, true);
        assert_eq!(primary_panel(both, None), Some(PrimaryPanel::Notch));
        assert_eq!(
            primary_panel(both, Some(PrimaryPanel::Notch)),
            Some(PrimaryPanel::Notch)
        );
        // KI-034: with both panels the shortcut follows the one used last.
        assert_eq!(
            primary_panel(both, Some(PrimaryPanel::Sticky)),
            Some(PrimaryPanel::Sticky)
        );
        let sticky = effective_panels(PanelMode::Sticky, true);
        assert_eq!(primary_panel(sticky, None), Some(PrimaryPanel::Sticky));
        let none = EffectivePanels {
            notch: false,
            sticky: false,
        };
        assert_eq!(primary_panel(none, Some(PrimaryPanel::Sticky)), None);
    }

    #[test]
    fn the_sticky_floats_while_pinned_or_while_pewit_is_active() {
        assert!(sticky_floats(true, false), "pinned: always on top");
        assert!(sticky_floats(true, true));
        assert!(
            sticky_floats(false, true),
            "unpinned, Pewit active: in front"
        );
        assert!(
            !sticky_floats(false, false),
            "unpinned, another app active: an ordinary window"
        );
    }

    #[test]
    fn a_dock_click_opens_the_sticky_when_there_is_one() {
        let both = EffectivePanels {
            notch: true,
            sticky: true,
        };
        let notch = EffectivePanels {
            notch: true,
            sticky: false,
        };
        let none = EffectivePanels {
            notch: false,
            sticky: false,
        };
        assert_eq!(reopen_target(both), Some(PrimaryPanel::Sticky));
        assert_eq!(reopen_target(notch), Some(PrimaryPanel::Notch));
        assert_eq!(reopen_target(none), None);
    }

    #[test]
    fn the_screen_of_a_window_is_the_one_it_overlaps_most() {
        let screens = [SCREEN, EXTERNAL];
        assert_eq!(
            screen_of(at(100.0, 100.0, 360.0, 480.0), &screens),
            Some(SCREEN)
        );
        assert_eq!(
            screen_of(at(2000.0, 100.0, 360.0, 480.0), &screens),
            Some(EXTERNAL)
        );
        assert_eq!(
            screen_of(at(-5000.0, 0.0, 360.0, 480.0), &screens),
            Some(SCREEN),
            "off every screen: the primary one"
        );
        assert_eq!(screen_of(at(0.0, 0.0, 1.0, 1.0), &[]), None);
    }

    #[test]
    fn collapsing_keeps_the_spot_and_only_shortens_the_window() {
        let normal = at(1400.0, 60.0, 360.0, 480.0);
        let collapsed = sized_frame(StickySize::Collapsed, normal, SCREEN);
        assert_eq!(collapsed, at(1400.0, 60.0, 360.0, COLLAPSED_HEIGHT));
        assert_eq!(sized_frame(StickySize::Normal, normal, SCREEN), normal);
    }

    #[test]
    fn expanding_fills_the_screen_height_and_stays_on_screen() {
        let normal = at(1400.0, 60.0, 360.0, 480.0);
        assert_eq!(
            sized_frame(StickySize::Expanded, normal, SCREEN),
            at(1400.0, 0.0, 360.0, 1169.0)
        );
        // The expanded height may pass the resize limit (the screen is the limit).
        let tall = ScreenRect {
            height: 1400.0,
            ..EXTERNAL
        };
        let on_tall = sized_frame(StickySize::Expanded, at(2000.0, 0.0, 360.0, 480.0), tall);
        assert_eq!(on_tall.height, 1400.0);
        assert_eq!(on_tall.y, tall.y);
        // A window hanging past the right edge is pulled in.
        let past = sized_frame(StickySize::Expanded, at(1700.0, 60.0, 360.0, 480.0), SCREEN);
        assert_eq!(past.x, 1800.0 - 360.0);
    }

    #[test]
    fn a_collapsed_window_is_moved_back_on_screen_too() {
        let below = at(1400.0, 1160.0, 360.0, 480.0);
        let collapsed = sized_frame(StickySize::Collapsed, below, SCREEN);
        assert_eq!(collapsed.y, 1169.0 - COLLAPSED_HEIGHT);
    }
}
