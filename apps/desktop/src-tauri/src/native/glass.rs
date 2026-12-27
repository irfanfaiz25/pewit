//! The dark glass behind the open notch panel (D-167).
//!
//! An `NSVisualEffectView` behind the page, inside a clipping view that has the panel's shape. The page draws the black
//! that fades into it and says which shape it has; the clip follows on the same curve as the page's `clip-path`.
//! Learned in 20A: the corners must be cut by the clipping view. A `maskImage` with caps loses the darkening along the
//! sides, and a `cornerRadius` on the effect itself cuts nothing. When the shape shrinks, this side has to start first.

#![allow(unsafe_code)] // Core Animation is reached with messages.

use std::cell::RefCell;
use std::sync::Mutex;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, MessageReceiver};
use objc2::{MainThreadMarker, MainThreadOnly, class, msg_send, sel};
use objc2_app_kit::{
    NSAnimationContext, NSAppearance, NSAppearanceCustomization, NSAppearanceNameVibrantDark,
    NSView, NSVisualEffectBlendingMode, NSVisualEffectMaterial, NSVisualEffectState,
    NSVisualEffectView, NSWindowOrderingMode,
};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use tauri::{AppHandle, Emitter, State};

use super::notch::{NotchError, NotchLayoutState, PANEL_LABEL};
use crate::commands::run;
use crate::domain::error::AppError;
use crate::domain::glass::{Conditions, GlassMotion, GlassShape, NotchBackground};

/// Event the notch page listens to; the payload is whether the glass shows.
const GLASS_EVENT: &str = "notch://glass";
/// `CACornerMask`: the corners at the bottom and at the top of a view whose origin is at the bottom left.
const BOTTOM_CORNERS: usize = 0b0011;
const ALL_CORNERS: usize = 0b1111;

struct Glass {
    clip: Retained<NSView>,
    /// Space between the top of the window and the shape (a floating pill hangs lower).
    gap: f64,
}

thread_local! {
    /// The views, which only the main thread may touch.
    static GLASS: RefCell<Option<Glass>> = const { RefCell::new(None) };
}

static CONDITIONS: Mutex<Conditions> = Mutex::new(Conditions {
    background: NotchBackground::Glass,
    ready: false,
    reduce_transparency: false,
    increase_contrast: false,
});

fn conditions() -> Conditions {
    CONDITIONS
        .lock()
        .map_or_else(|_| Conditions::default(), |now| *now)
}

/// Changes what decides about the glass; when that turns it on or off, the page is told and it hides.
fn update(app: &AppHandle, change: impl FnOnce(&mut Conditions)) {
    let (before, after) = {
        let Ok(mut now) = CONDITIONS.lock() else {
            return;
        };
        let before = now.glass();
        change(&mut now);
        (before, now.glass())
    };
    if before == after {
        return;
    }
    if !after {
        let _ = app.run_on_main_thread(hide);
    }
    let _ = app.emit_to(PANEL_LABEL, GLASS_EVENT, after);
}

/// Sets the stored choice; call before the panel is made.
pub fn set_background(background: NotchBackground) {
    if let Ok(mut now) = CONDITIONS.lock() {
        now.background = background;
    }
}

/// Looks at the accessibility settings of macOS again. A few reads, so it goes along with the look at the displays.
pub fn refresh(app: &AppHandle) {
    // SAFETY: plain BOOL getters of the shared workspace.
    let (reduce, contrast): (bool, bool) = unsafe {
        let workspace: Retained<AnyObject> = msg_send![class!(NSWorkspace), sharedWorkspace];
        (
            msg_send![&workspace, accessibilityDisplayShouldReduceTransparency],
            msg_send![&workspace, accessibilityDisplayShouldIncreaseContrast],
        )
    };
    update(app, |now| {
        now.reduce_transparency = reduce;
        now.increase_contrast = contrast;
    });
}

/// Puts the glass, hidden, behind the page of the notch window. Without it the panel stays solid. Main thread only.
pub fn create(app: &AppHandle, content: &NSView, gap: f64) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    // The effect can only be behind the page when the page is a view of its own in the window's content.
    // SAFETY: `isKindOfClass:` takes a class and answers a BOOL.
    let page_is_content: bool = unsafe { msg_send![content, isKindOfClass: class!(WKWebView)] };
    if page_is_content {
        return;
    }
    let bounds = content.bounds();
    let clip = NSView::initWithFrame(NSView::alloc(mtm), bounds);
    clip.setWantsLayer(true);
    clip.setHidden(true);
    let effect = NSVisualEffectView::initWithFrame(NSVisualEffectView::alloc(mtm), bounds);
    effect.setMaterial(NSVisualEffectMaterial::UnderWindowBackground);
    effect.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
    // The panel never makes Pewit the active app, and the glass must not turn flat for that.
    effect.setState(NSVisualEffectState::Active);
    // Always dark, whatever the theme of the Mac or of Pewit.
    // SAFETY: a constant of AppKit.
    let dark = NSAppearance::appearanceNamed(unsafe { NSAppearanceNameVibrantDark });
    effect.setAppearance(dark.as_deref());
    clip.addSubview(&effect);
    // SAFETY: `layer` is the backing layer `setWantsLayer` made (nil is a no-op).
    unsafe {
        let layer: Option<Retained<AnyObject>> = msg_send![&clip, layer];
        let Some(layer) = layer else { return };
        let _: () = msg_send![&layer, setMasksToBounds: true];
    }
    content.addSubview_positioned_relativeTo(&clip, NSWindowOrderingMode::Below, None);
    GLASS.with_borrow_mut(|glass| *glass = Some(Glass { clip, gap }));
    update(app, |now| now.ready = true);
}

/// The floating pill hangs `gap` lower than a notch; a changed display can change it.
pub fn set_gap(gap: f64) {
    GLASS.with_borrow_mut(|glass| {
        if let Some(glass) = glass {
            glass.gap = gap;
        }
    });
}

fn hide() {
    GLASS.with_borrow(|glass| {
        if let Some(glass) = glass {
            glass.clip.setHidden(true);
        }
    });
}

impl Glass {
    /// The frame of a shape in the window's content view.
    fn frame(&self, shape: GlassShape) -> Option<NSRect> {
        // SAFETY: a view's own superview, read on the main thread.
        let parent = unsafe { self.clip.superview() }?;
        let room = parent.bounds().size;
        let y = if parent.isFlipped() {
            self.gap
        } else {
            room.height - self.gap - shape.height
        };
        Some(NSRect::new(
            NSPoint::new((room.width - shape.width) / 2.0, y),
            NSSize::new(shape.width, shape.height),
        ))
    }

    fn room(&self) -> NSSize {
        // SAFETY: as above.
        unsafe { self.clip.superview() }.map_or(NSSize::ZERO, |parent| parent.bounds().size)
    }

    /// The shape on the screen right now, which is not the last one asked for while it still moves.
    fn shown(&self) -> Option<NSSize> {
        // SAFETY: `presentationLayer` is nil or a copy of the layer; `bounds` is a CGRect, the same as NSRect.
        unsafe {
            let layer: Option<Retained<AnyObject>> = msg_send![&self.clip, layer];
            let shown: Option<Retained<AnyObject>> = msg_send![&layer?, presentationLayer];
            let bounds: NSRect = msg_send![&shown?, bounds];
            Some(bounds.size)
        }
    }

    /// Puts the clip in a shape without a move.
    fn place(&self, shape: GlassShape) {
        let Some(frame) = self.frame(shape) else {
            return;
        };
        // SAFETY: class methods of CATransaction, paired; the layer setters take the types they document.
        unsafe {
            let transaction = class!(CATransaction);
            let _: () = msg_send![transaction, begin];
            let _: () = msg_send![transaction, setDisableActions: true];
            self.clip.setFrame(frame);
            self.set_corners(shape);
            let _: () = msg_send![transaction, commit];
        }
    }

    /// # Safety
    /// Main thread only.
    unsafe fn set_corners(&self, shape: GlassShape) {
        let corners = if shape.top_radius > 0.0 {
            ALL_CORNERS
        } else {
            BOTTOM_CORNERS
        };
        // SAFETY: a CGFloat and a `CACornerMask` (an unsigned long).
        unsafe {
            let layer: Option<Retained<AnyObject>> = msg_send![&self.clip, layer];
            if let Some(layer) = layer {
                let _: () = msg_send![&layer, setMaskedCorners: corners];
                let _: () = msg_send![&layer, setCornerRadius: shape.radius];
            }
        }
    }

    /// Moves to `to` on the page's curve, from where the glass is now, or from `closed` when it was hidden.
    fn go(&self, to: GlassShape, closed: GlassShape, motion: GlassMotion) {
        let start = if self.clip.isHidden() {
            Some(closed)
        } else {
            self.shown().map(|size| GlassShape {
                width: size.width,
                height: size.height,
                ..to
            })
        };
        let (Some((seconds, points)), Some(start), Some(frame)) =
            (motion.curve(), start, self.frame(to))
        else {
            self.place(to);
            self.clip.setHidden(false);
            return;
        };
        self.place(start);
        self.clip.setHidden(false);
        // SAFETY: the start is committed before the move, or the first opening shows the whole glass for a moment.
        // `functionWithControlPoints::::` takes four floats; `animator` answers what the view answers.
        unsafe {
            let _: () = msg_send![class!(CATransaction), flush];
            let [a, b, c, d] = points;
            // `msg_send!` has no form for a selector whose parts have no name.
            let curve: *mut AnyObject = class!(CAMediaTimingFunction)
                .send_message(sel!(functionWithControlPoints::::), (a, b, c, d));
            NSAnimationContext::beginGrouping();
            let context = NSAnimationContext::currentContext();
            context.setDuration(seconds);
            context.setAllowsImplicitAnimation(true);
            let _: () = msg_send![&context, setTimingFunction: curve];
            let moving: Retained<AnyObject> = msg_send![&self.clip, animator];
            let _: () = msg_send![&moving, setFrame: frame];
            self.set_corners(to);
            NSAnimationContext::endGrouping();
        }
    }
}

/// Whether the glass shows (chosen, working, and not ruled out by an accessibility setting).
#[tauri::command]
pub fn notch_glass_get() -> bool {
    conditions().glass()
}

/// The page's shape now, or `None` once the panel has closed: the glass then costs nothing.
/// Answers after the main thread has started the move, so the page can wait for it when it shrinks.
#[tauri::command]
pub fn notch_glass_shape(
    layout: State<'_, NotchLayoutState>,
    shape: Option<GlassShape>,
    motion: GlassMotion,
) -> Result<(), NotchError> {
    let layout = layout.current().ok_or(NotchError::LayoutMissing)?;
    let shape = shape.filter(|_| conditions().glass());
    GLASS.with_borrow(|glass| {
        let Some(glass) = glass else { return };
        let room = glass.room();
        let Some(to) = shape.and_then(|shape| shape.fitted(room.width, room.height)) else {
            glass.clip.setHidden(true);
            return;
        };
        let closed = GlassShape {
            width: layout.collapsed.width,
            height: layout.collapsed.height,
            ..to
        };
        glass.go(to, closed, motion);
    });
    Ok(())
}

/// The choice in Settings: glass or solid black (D-167).
#[tauri::command]
pub async fn notch_background_get(app: AppHandle) -> Result<NotchBackground, AppError> {
    run(&app, |s| s.notch_background_get()).await
}

/// Saves it and applies it at once.
#[tauri::command]
pub async fn notch_background_set(
    app: AppHandle,
    background: NotchBackground,
) -> Result<(), AppError> {
    run(&app, move |s| s.notch_background_set(background)).await?;
    update(&app, |now| now.background = background);
    Ok(())
}
