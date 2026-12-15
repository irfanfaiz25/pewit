//! A small notice at the top right of the screen, for Macs without a notch and for the sticky
//! panel (D-054): "Text copied", with the first words of it.
//!
//! It is a native panel with no web view (a web view costs 40 to 50 MB while it lives, and the
//! memory budget is already full): it never takes the focus, ignores the pointer, fades in and out
//! (not with Reduce Motion), follows the Mac's light or dark look or the one chosen in Settings,
//! and is announced to VoiceOver. The words come from the page, already translated.

#![allow(unsafe_code)] // AppKit constants and a few Objective-C messages without typed bindings.

use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{MainThreadMarker, msg_send};
use objc2_app_kit::{
    NSAccessibilityAnnouncementKey, NSAccessibilityAnnouncementRequestedNotification,
    NSAccessibilityPostNotificationWithUserInfo, NSAnimationContext, NSAppearance,
    NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSApplication,
    NSBackingStoreType, NSColor, NSEvent, NSFont, NSImage, NSImageView, NSPanel, NSScreen,
    NSTextField, NSView, NSVisualEffectBlendingMode, NSVisualEffectMaterial, NSVisualEffectState,
    NSVisualEffectView, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::app_state::AppState;
use crate::store::prefs::Theme;

const WIDTH: f64 = 320.0;
const HEIGHT: f64 = 64.0;
const MARGIN: f64 = 16.0;
const RADIUS: f64 = 14.0;
const TITLE_MAX: usize = 40;
const DETAIL_MAX: usize = 70;
/// How long it stays, and how long it takes to fade.
const STAY: Duration = Duration::from_millis(2200);
const FADE_SECONDS: f64 = 0.18;
/// `NSStatusWindowLevel`: above ordinary windows, below the system's own alerts.
const STATUS_LEVEL: isize = 25;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ToastError {
    /// The panel could not be made (not on the main thread).
    Unavailable,
}

/// One line of text for the toast: white space (including line breaks) becomes single spaces, and a
/// long text is cut with an ellipsis. Counts characters, not bytes.
pub fn one_line(text: &str, max: usize) -> String {
    let joined = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if joined.chars().count() <= max {
        return joined;
    }
    let cut: String = joined.chars().take(max.saturating_sub(1)).collect();
    format!("{}…", cut.trim_end())
}

/// Where the toast goes in a screen's usable area (below the menu bar): the top right corner. The
/// origin of Cocoa coordinates is the bottom left.
pub fn top_right(visible: (f64, f64, f64, f64), size: (f64, f64)) -> (f64, f64) {
    let (x, y, width, height) = visible;
    let (w, h) = size;
    // On a screen smaller than the toast and its margin, it sits at the left and top edge instead.
    let left = (x + width - w - MARGIN).max(x);
    let bottom = (y + height - h - MARGIN).max(y);
    (left, bottom)
}

struct Toast {
    panel: Retained<NSPanel>,
    effect: Retained<NSVisualEffectView>,
    icon: Retained<NSImageView>,
    title: Retained<NSTextField>,
    detail: Retained<NSTextField>,
}

thread_local! {
    /// Made on first use, on the main thread, and kept (hidden) for the next time.
    static TOAST: RefCell<Option<Toast>> = const { RefCell::new(None) };
}

/// Counts shows, so a hide that was planned for an older toast does not cut a newer one short.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn build(mtm: MainThreadMarker) -> Toast {
    let rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(WIDTH, HEIGHT));
    let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        mtm.alloc(),
        rect,
        style,
        NSBackingStoreType::Buffered,
        false,
    );
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(true);
    panel.setIgnoresMouseEvents(true);
    panel.setHidesOnDeactivate(false);
    panel.setFloatingPanel(true);
    panel.setLevel(STATUS_LEVEL);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    // The panel is closed with `orderOut`, never released by AppKit behind our back.
    // SAFETY: `setReleasedWhenClosed:` takes a BOOL and is valid on any NSWindow.
    unsafe { panel.setReleasedWhenClosed(false) };

    let effect = NSVisualEffectView::initWithFrame(mtm.alloc(), rect);
    effect.setMaterial(NSVisualEffectMaterial::HUDWindow);
    effect.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
    effect.setState(NSVisualEffectState::Active);
    effect.setWantsLayer(true);
    if let Some(layer) = effect.layer() {
        // SAFETY: plain setters of CALayer, with a CGFloat and a BOOL.
        unsafe {
            let _: () = msg_send![&layer, setCornerRadius: RADIUS];
            let _: () = msg_send![&layer, setMasksToBounds: true];
        }
    }

    let icon = NSImageView::new(mtm);
    icon.setFrame(NSRect::new(
        NSPoint::new(16.0, 20.0),
        NSSize::new(24.0, 24.0),
    ));
    let title = label(mtm, 13.0, true);
    title.setFrame(NSRect::new(
        NSPoint::new(52.0, 33.0),
        NSSize::new(WIDTH - 68.0, 18.0),
    ));
    let detail = label(mtm, 12.0, false);
    detail.setFrame(NSRect::new(
        NSPoint::new(52.0, 13.0),
        NSSize::new(WIDTH - 68.0, 16.0),
    ));
    detail.setTextColor(Some(&NSColor::secondaryLabelColor()));

    effect.addSubview(&icon);
    effect.addSubview(&title);
    effect.addSubview(&detail);
    panel.setContentView(Some(&effect));
    Toast {
        panel,
        effect,
        icon,
        title,
        detail,
    }
}

fn label(mtm: MainThreadMarker, size: f64, bold: bool) -> Retained<NSTextField> {
    let field = NSTextField::labelWithString(&NSString::from_str(""), mtm);
    let font = if bold {
        NSFont::boldSystemFontOfSize(size)
    } else {
        NSFont::systemFontOfSize(size)
    };
    field.setFont(Some(&font));
    field.setLineBreakMode(objc2_app_kit::NSLineBreakMode::ByTruncatingTail);
    field
}

/// The screen the pointer is on, or the first one.
fn pointer_screen(mtm: MainThreadMarker) -> Option<Retained<NSScreen>> {
    let at = NSEvent::mouseLocation();
    let screens = NSScreen::screens(mtm);
    screens
        .iter()
        .find(|screen| {
            let f = screen.frame();
            at.x >= f.origin.x
                && at.x < f.origin.x + f.size.width
                && at.y >= f.origin.y
                && at.y < f.origin.y + f.size.height
        })
        .or_else(|| screens.iter().next())
}

fn reduce_motion() -> bool {
    // SAFETY: a plain BOOL getter of the shared workspace.
    unsafe {
        let workspace: Retained<AnyObject> = msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
        msg_send![&workspace, accessibilityDisplayShouldReduceMotion]
    }
}

fn appearance_for(theme: Theme) -> Option<Retained<NSAppearance>> {
    // SAFETY: the two names are constants of AppKit.
    let name = match theme {
        Theme::System => return None,
        Theme::Paper => unsafe { NSAppearanceNameAqua },
        Theme::Ink => unsafe { NSAppearanceNameDarkAqua },
    };
    NSAppearance::appearanceNamed(name)
}

fn announce(text: &str) {
    // SAFETY: a constant of AppKit.
    let key = unsafe { NSAccessibilityAnnouncementKey };
    let value: Retained<AnyObject> =
        Retained::into_super(Retained::into_super(NSString::from_str(text)));
    let info = NSDictionary::<NSString, AnyObject>::from_retained_objects(&[key], &[value]);
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    // SAFETY: the element is the application, the notification a constant of AppKit and the user
    // info a dictionary with the one key it documents.
    unsafe {
        NSAccessibilityPostNotificationWithUserInfo(
            &app,
            NSAccessibilityAnnouncementRequestedNotification,
            Some(&info),
        );
    }
}

/// Shows the toast (main thread only), then hides it after a moment.
fn show(app: &AppHandle, title: &str, detail: &str, theme: Theme) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let calm = reduce_motion();
    TOAST.with(|cell| {
        let mut slot = cell.borrow_mut();
        let toast = slot.get_or_insert_with(|| build(mtm));
        toast.title.setStringValue(&NSString::from_str(title));
        toast.detail.setStringValue(&NSString::from_str(detail));
        toast.detail.setHidden(detail.is_empty());
        toast.icon.setImage(
            NSImage::imageWithSystemSymbolName_accessibilityDescription(
                &NSString::from_str("checkmark.circle.fill"),
                None,
            )
            .as_deref(),
        );
        toast
            .icon
            .setContentTintColor(Some(&NSColor::controlAccentColor()));
        let appearance = appearance_for(theme);
        toast.panel.setAppearance(appearance.as_deref());
        toast.effect.setAppearance(appearance.as_deref());
        let _: &NSView = &toast.effect;
        if let Some(screen) = pointer_screen(mtm) {
            let v = screen.visibleFrame();
            let (x, y) = top_right(
                (v.origin.x, v.origin.y, v.size.width, v.size.height),
                (WIDTH, HEIGHT),
            );
            toast.panel.setFrameOrigin(NSPoint::new(x, y));
        }
        toast.panel.setAlphaValue(if calm { 1.0 } else { 0.0 });
        toast.panel.orderFrontRegardless();
        if !calm {
            NSAnimationContext::beginGrouping();
            NSAnimationContext::currentContext().setDuration(FADE_SECONDS);
            // SAFETY: `animator` returns a proxy of the panel that takes the same messages.
            unsafe {
                let proxy: Retained<AnyObject> = msg_send![&toast.panel, animator];
                let _: () = msg_send![&proxy, setAlphaValue: 1.0f64];
            }
            NSAnimationContext::endGrouping();
        }
    });
    announce(&if detail.is_empty() {
        title.to_owned()
    } else {
        format!("{title}. {detail}")
    });

    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(STAY);
        let again = handle.clone();
        let _ = handle.run_on_main_thread(move || hide(&again, generation, calm));
    });
}

/// Fades the toast out and takes it off the screen, unless a newer toast came meanwhile.
fn hide(app: &AppHandle, generation: u64, calm: bool) {
    if GENERATION.load(Ordering::SeqCst) != generation {
        return;
    }
    TOAST.with(|cell| {
        let slot = cell.borrow();
        let Some(toast) = slot.as_ref() else { return };
        if calm {
            toast.panel.orderOut(None);
            return;
        }
        NSAnimationContext::beginGrouping();
        NSAnimationContext::currentContext().setDuration(FADE_SECONDS);
        // SAFETY: as in `show`.
        unsafe {
            let proxy: Retained<AnyObject> = msg_send![&toast.panel, animator];
            let _: () = msg_send![&proxy, setAlphaValue: 0.0f64];
        }
        NSAnimationContext::endGrouping();
    });
    if calm {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs_f64(FADE_SECONDS + 0.05));
        let _ = handle.run_on_main_thread(move || {
            if GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            TOAST.with(|cell| {
                if let Some(toast) = cell.borrow().as_ref() {
                    toast.panel.orderOut(None);
                }
            });
        });
    });
}

/// Shows a notice. The texts are cut to one line each, so a long text never grows the toast.
#[tauri::command]
pub async fn toast_show(
    app: AppHandle,
    state: State<'_, AppState>,
    title: String,
    detail: String,
) -> Result<(), ToastError> {
    let title = one_line(&title, TITLE_MAX);
    let detail = one_line(&detail, DETAIL_MAX);
    if title.is_empty() {
        return Ok(());
    }
    let theme = state.prefs().theme;
    let handle = app.clone();
    app.run_on_main_thread(move || show(&handle, &title, &detail, theme))
        .map_err(|_| ToastError::Unavailable)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_becomes_one_short_line() {
        assert_eq!(
            one_line("  hello\n\n  world \t again ", 40),
            "hello world again"
        );
        assert_eq!(one_line("", 10), "");
        let cut = one_line("abcdefghijklmnop", 8);
        assert_eq!(cut, "abcdefg…");
        assert_eq!(cut.chars().count(), 8);
    }

    #[test]
    fn it_counts_characters_not_bytes() {
        let text = "日本語のテキストです";
        let cut = one_line(text, 5);
        assert_eq!(cut.chars().count(), 5);
        assert!(cut.ends_with('…'));
        assert_eq!(one_line(text, 50), text);
    }

    #[test]
    fn it_goes_to_the_top_right_of_the_usable_area() {
        // A 1440 x 900 screen with a 25 pt menu bar: the usable area is 875 high from y = 0.
        let (x, y) = top_right((0.0, 0.0, 1440.0, 875.0), (320.0, 64.0));
        assert_eq!((x, y), (1440.0 - 320.0 - MARGIN, 875.0 - 64.0 - MARGIN));
        // A second screen to the right of the first keeps its own origin.
        let (x, _) = top_right((1440.0, 0.0, 1920.0, 1055.0), (320.0, 64.0));
        assert_eq!(x, 1440.0 + 1920.0 - 320.0 - MARGIN);
    }

    #[test]
    fn it_stays_on_a_tiny_screen() {
        let (x, y) = top_right((0.0, 0.0, 200.0, 40.0), (320.0, 64.0));
        assert_eq!((x, y), (0.0, 0.0));
    }
}
