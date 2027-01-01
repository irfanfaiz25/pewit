//! The island drawn natively, for when there is no notch panel to draw it (the sticky panel alone,
//! D-073). It replaces the top-right notice of D-054.
//!
//! A borderless panel with no web view (a web view costs 40 to 50 MB): a black shape that grows out
//! of the notch (or the 200 × 32 pt pill at the top center on a Mac without one) into a wider pill
//! with an icon, a title and a line of detail, and shrinks back into it. It never takes the focus;
//! a click opens what the message is about, and the pointer on it keeps it. With Reduce Motion it
//! only fades. The queue and the timing are in `island.rs`; this file only draws.

#![allow(unsafe_code)] // AppKit drawing, a view subclass and a few untyped Objective-C messages.

use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAccessibilityAnnouncementKey, NSAccessibilityAnnouncementRequestedNotification,
    NSAccessibilityPostNotificationWithUserInfo, NSAnimationContext, NSApplication,
    NSBackingStoreType, NSBezierPath, NSColor, NSEvent, NSFont, NSImage, NSImageView, NSPanel,
    NSResponder, NSScreen, NSTextField, NSTrackingArea, NSTrackingAreaOptions, NSView,
    NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::{NSDictionary, NSObject, NSPoint, NSRect, NSSize, NSString};
use tauri::AppHandle;

use crate::domain::island::{IslandKind, IslandMessage};

use super::notch::Rect;

/// Height of the row under the notch that holds the words.
pub const ROW: f64 = 52.0;
/// Bottom corner radius of the grown island.
const RADIUS: f64 = 18.0;
const GROW_SECONDS: f64 = 0.42;
const SHRINK_SECONDS: f64 = 0.26;
const FADE_SECONDS: f64 = 0.18;
/// Above the menu bar, like the notch panel, so it can grow out of the notch.
const LEVEL: isize = 26;

/// The frame on screen, in AppKit points (origin at the bottom left of the primary display).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Turns a rect with its origin at the top left of the primary display (Tauri's, the notch
/// layout's) into AppKit's, whose origin is at the bottom left.
pub fn to_appkit(rect: Rect, primary_height: f64) -> Frame {
    Frame {
        x: rect.x,
        y: primary_height - (rect.y + rect.height),
        width: rect.width,
        height: rect.height,
    }
}

/// The two shapes: the notch outline it grows from, and the island. `island` is the layout's
/// island frame, whose sides include room for the ears of the web view version; the native shape
/// has no ears, so they are taken off.
pub fn shapes(notch: Rect, island: Rect, ear: f64, primary_height: f64) -> (Frame, Frame) {
    let body = Rect {
        x: island.x + ear,
        width: island.width - 2.0 * ear,
        ..island
    };
    (
        to_appkit(notch, primary_height),
        to_appkit(body, primary_height),
    )
}

fn frame_rect(frame: Frame) -> NSRect {
    NSRect::new(
        NSPoint::new(frame.x, frame.y),
        NSSize::new(frame.width, frame.height),
    )
}

define_class!(
    // SAFETY: NSView may be subclassed; the class has no ivars and no Drop.
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "PewitIslandView"]
    struct IslandView;

    impl IslandView {
        /// A black shape with a flat top (it hangs from the screen's edge) and round bottom corners.
        #[unsafe(method(drawRect:))]
        fn draw_rect(&self, _dirty: NSRect) {
            let bounds = self.bounds();
            let radius = RADIUS.min(bounds.size.height / 2.0).min(bounds.size.width / 2.0);
            // The rect reaches above the view, so its top corners are cut off: a flat top.
            let shape = NSRect::new(
                NSPoint::new(0.0, 0.0),
                NSSize::new(bounds.size.width, bounds.size.height + radius),
            );
            NSColor::blackColor().setFill();
            NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(shape, radius, radius).fill();
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, _event: &NSEvent) {
            super::island::native_clicked();
        }

        #[unsafe(method(mouseEntered:))]
        fn mouse_entered(&self, _event: &NSEvent) {
            super::island::native_hover(true);
        }

        #[unsafe(method(mouseExited:))]
        fn mouse_exited(&self, _event: &NSEvent) {
            super::island::native_hover(false);
        }
    }
);

impl IslandView {
    fn new(mtm: MainThreadMarker, rect: NSRect) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(());
        // SAFETY: `initWithFrame:` is NSView's designated initializer.
        unsafe { msg_send![super(this), initWithFrame: rect] }
    }
}

struct Island {
    panel: Retained<NSPanel>,
    view: Retained<IslandView>,
    content: Retained<NSView>,
    icon: Retained<NSImageView>,
    title: Retained<NSTextField>,
    detail: Retained<NSTextField>,
}

thread_local! {
    /// Made on first use, on the main thread, and kept (hidden) for the next time.
    static ISLAND: RefCell<Option<Island>> = const { RefCell::new(None) };
}

/// Counts shows, so the end of an older hide does not take a newer island off the screen.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn build(mtm: MainThreadMarker) -> Island {
    let rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(200.0, 32.0));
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
    panel.setHasShadow(false);
    panel.setHidesOnDeactivate(false);
    panel.setFloatingPanel(true);
    panel.setLevel(LEVEL);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    // SAFETY: `setReleasedWhenClosed:` takes a BOOL and is valid on any NSWindow.
    unsafe { panel.setReleasedWhenClosed(false) };

    let view = IslandView::new(mtm, rect);
    let options = NSTrackingAreaOptions::MouseEnteredAndExited
        | NSTrackingAreaOptions::ActiveAlways
        | NSTrackingAreaOptions::InVisibleRect;
    let owner: &AnyObject = &view;
    // SAFETY: the owner is the view itself, which outlives its tracking area; no user info.
    let area = unsafe {
        NSTrackingArea::initWithRect_options_owner_userInfo(
            mtm.alloc(),
            NSRect::ZERO,
            options,
            Some(owner),
            None,
        )
    };
    view.addTrackingArea(&area);

    // The words sit in the row under the notch, at the bottom of the island.
    let content = NSView::initWithFrame(
        mtm.alloc(),
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(360.0, ROW)),
    );
    let icon = NSImageView::new(mtm);
    icon.setFrame(NSRect::new(
        NSPoint::new(18.0, 14.0),
        NSSize::new(22.0, 22.0),
    ));
    let title = label(mtm, 13.0, true);
    title.setTextColor(Some(&NSColor::whiteColor()));
    let detail = label(mtm, 12.0, false);
    detail.setTextColor(Some(&NSColor::whiteColor().colorWithAlphaComponent(0.6)));
    content.addSubview(&icon);
    content.addSubview(&title);
    content.addSubview(&detail);
    view.addSubview(&content);
    panel.setContentView(Some(&view));
    Island {
        panel,
        view,
        content,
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

/// The SF Symbol and its tint for a kind of message.
fn symbol(kind: IslandKind) -> (&'static str, Retained<NSColor>) {
    match kind {
        IslandKind::Timer => ("timer", NSColor::systemOrangeColor()),
        IslandKind::Prayer
        | IslandKind::PrayerAsk
        | IslandKind::PrayerMeeting
        | IslandKind::Ramadan => ("moon.stars.fill", NSColor::systemOrangeColor()),
        IslandKind::Stopped => ("info.circle", NSColor::controlAccentColor()),
        IslandKind::Track => ("music.note", NSColor::controlAccentColor()),
        IslandKind::Finding => ("camera.viewfinder", NSColor::systemOrangeColor()),
        IslandKind::FindingsReady => ("checklist", NSColor::systemOrangeColor()),
        IslandKind::FindingsAnswered => (
            "bubble.left.and.bubble.right.fill",
            NSColor::systemOrangeColor(),
        ),
        IslandKind::Copied => ("checkmark.circle.fill", NSColor::systemGreenColor()),
        IslandKind::Reminder => ("bell.fill", NSColor::systemOrangeColor()),
        IslandKind::Checkin => ("text.bubble.fill", NSColor::systemOrangeColor()),
        IslandKind::Update | IslandKind::UpdateAsk => {
            ("arrow.down.circle.fill", NSColor::controlAccentColor())
        }
        IslandKind::Agent => ("sparkles", NSColor::controlAccentColor()),
        IslandKind::AgentStarted => ("bird.fill", NSColor::controlAccentColor()),
        IslandKind::AgentFinished => ("checkmark.circle.fill", NSColor::systemGreenColor()),
    }
}

pub fn reduce_motion() -> bool {
    // SAFETY: a plain BOOL getter of the shared workspace.
    unsafe {
        let workspace: Retained<AnyObject> = msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
        msg_send![&workspace, accessibilityDisplayShouldReduceMotion]
    }
}

/// Says the message aloud with VoiceOver (it never takes the focus, so it is announced).
pub fn announce(text: &str) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    // SAFETY: a constant of AppKit.
    let key = unsafe { NSAccessibilityAnnouncementKey };
    let value: Retained<AnyObject> =
        Retained::into_super(Retained::into_super(NSString::from_str(text)));
    let info = NSDictionary::<NSString, AnyObject>::from_retained_objects(&[key], &[value]);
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

fn animate(seconds: f64, change: impl FnOnce()) {
    NSAnimationContext::beginGrouping();
    NSAnimationContext::currentContext().setDuration(seconds);
    change();
    NSAnimationContext::endGrouping();
}

/// Sends a setter to the animator proxy of `target`, so the change is animated.
fn animate_frame(panel: &NSPanel, frame: Frame) {
    // SAFETY: `animator` returns a proxy of the panel that takes the same messages, and
    // `setFrame:display:` takes an NSRect and a BOOL.
    unsafe {
        let proxy: Retained<AnyObject> = msg_send![panel, animator];
        let _: () = msg_send![&proxy, setFrame: frame_rect(frame), display: true];
    }
}

fn animate_alpha(target: &AnyObject, alpha: f64) {
    // SAFETY: as above; `setAlphaValue:` takes a CGFloat on windows and views.
    unsafe {
        let proxy: Retained<AnyObject> = msg_send![target, animator];
        let _: () = msg_send![&proxy, setAlphaValue: alpha];
    }
}

/// The primary display's height, for turning top-left rects into AppKit's.
pub fn primary_height(mtm: MainThreadMarker) -> Option<f64> {
    let screens = NSScreen::screens(mtm);
    (screens.count() > 0).then(|| screens.objectAtIndex(0).frame().size.height)
}

/// Shows a message, growing from `from` to `to` (main thread only).
pub fn show(message: &IslandMessage, from: Frame, to: Frame) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    GENERATION.fetch_add(1, Ordering::SeqCst);
    let calm = reduce_motion();
    ISLAND.with(|cell| {
        let mut slot = cell.borrow_mut();
        let island = slot.get_or_insert_with(|| build(mtm));
        island
            .title
            .setStringValue(&NSString::from_str(&message.title));
        island
            .detail
            .setStringValue(&NSString::from_str(&message.detail));
        island.detail.setHidden(message.detail.is_empty());
        let text_width = to.width - 66.0;
        let (title_y, title_height) = if message.detail.is_empty() {
            (16.0, 18.0)
        } else {
            (27.0, 18.0)
        };
        island.title.setFrame(NSRect::new(
            NSPoint::new(50.0, title_y),
            NSSize::new(text_width, title_height),
        ));
        island.detail.setFrame(NSRect::new(
            NSPoint::new(50.0, 9.0),
            NSSize::new(text_width, 16.0),
        ));
        island.content.setFrame(NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(to.width, ROW),
        ));
        let (name, tint) = symbol(message.kind);
        island.icon.setImage(
            NSImage::imageWithSystemSymbolName_accessibilityDescription(
                &NSString::from_str(name),
                None,
            )
            .as_deref(),
        );
        island.icon.setContentTintColor(Some(&tint));

        let already_out = island.panel.isVisible();
        if calm {
            island.panel.setFrame_display(frame_rect(to), true);
            island.content.setAlphaValue(1.0);
            if !already_out {
                island.panel.setAlphaValue(0.0);
                island.panel.orderFrontRegardless();
            }
            animate(FADE_SECONDS, || animate_alpha(&island.panel, 1.0));
        } else {
            island.panel.setAlphaValue(1.0);
            if !already_out {
                island.panel.setFrame_display(frame_rect(from), true);
                island.content.setAlphaValue(0.0);
                island.panel.orderFrontRegardless();
            }
            animate(GROW_SECONDS, || {
                animate_frame(&island.panel, to);
                animate_alpha(&island.content, 1.0);
            });
        }
        island.view.setNeedsDisplay(true);
    });
    announce(&if message.detail.is_empty() {
        message.title.clone()
    } else {
        format!("{}. {}", message.title, message.detail)
    });
}

/// Shrinks the island back into the notch and takes it off the screen (main thread only).
pub fn hide(app: &AppHandle, into: Frame) {
    let generation = GENERATION.load(Ordering::SeqCst);
    let calm = reduce_motion();
    ISLAND.with(|cell| {
        let slot = cell.borrow();
        let Some(island) = slot.as_ref() else { return };
        if calm {
            animate(FADE_SECONDS, || animate_alpha(&island.panel, 0.0));
        } else {
            animate(SHRINK_SECONDS, || {
                animate_frame(&island.panel, into);
                animate_alpha(&island.content, 0.0);
            });
        }
    });
    let seconds = if calm { FADE_SECONDS } else { SHRINK_SECONDS };
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs_f64(seconds + 0.05));
        let _ = handle.run_on_main_thread(move || {
            if GENERATION.load(Ordering::SeqCst) != generation {
                return; // a newer message took the island meanwhile
            }
            ISLAND.with(|cell| {
                if let Some(island) = cell.borrow().as_ref() {
                    island.panel.orderOut(None);
                }
            });
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::ClassType;

    #[test]
    fn the_view_class_registers_with_valid_method_signatures() {
        // Registering checks each method's types against AppKit's, which would otherwise only
        // fail the first time the native island is drawn.
        assert_eq!(IslandView::class().name().to_str(), Ok("PewitIslandView"));
    }

    #[test]
    fn a_top_left_rect_becomes_a_bottom_left_frame() {
        let notch = Rect {
            x: 791.0,
            y: 0.0,
            width: 221.0,
            height: 38.0,
        };
        let frame = to_appkit(notch, 982.0);
        assert_eq!(
            frame,
            Frame {
                x: 791.0,
                y: 944.0,
                width: 221.0,
                height: 38.0
            }
        );
    }

    #[test]
    fn the_island_hangs_from_the_top_without_ears_and_is_centered_on_the_notch() {
        let notch = Rect {
            x: 791.0,
            y: 0.0,
            width: 221.0,
            height: 38.0,
        };
        let island = Rect {
            x: 721.5,
            y: 0.0,
            width: 360.0,
            height: 90.0,
        };
        let (from, to) = shapes(notch, island, 14.0, 982.0);
        assert_eq!(from.y + from.height, 982.0);
        assert_eq!(to.y + to.height, 982.0);
        assert_eq!(to.width, 332.0);
        let center = |f: Frame| f.x + f.width / 2.0;
        assert!((center(from) - center(to)).abs() < f64::EPSILON);
    }
}
