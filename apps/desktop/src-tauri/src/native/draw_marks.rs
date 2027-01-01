//! Draws the marks of a finding into its picture (D-156, D-189).
//!
//! The shapes are CoreGraphics; the letters of a number and a text are AppKit's string drawing, which has the system font,
//! every accent and emoji. Both work off the main thread: the current graphics context belongs to the thread.

#![allow(unsafe_code)] // CoreGraphics is a C API, and the attributes of a string are untyped.

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2::{AnyThread, ClassType};
use objc2_app_kit::{
    NSAttributedStringNSExtendedStringDrawing, NSAttributedStringNSStringDrawing, NSColor, NSFont,
    NSFontAttributeName, NSFontWeightSemibold, NSForegroundColorAttributeName, NSGraphicsContext,
    NSStringDrawingOptions,
};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGContext, CGLineCap, CGLineJoin, CGPath};
use objc2_foundation::{NSAttributedString, NSDictionary, NSString};

use super::picture::PictureError;
use crate::domain::findings::marks::{Mark, MarkKind};
use crate::domain::findings::pins::{self, Pin};

/// The marks' colour, the same as `--mark` in `tokens.css`, and the covers'.
const MARK_RGB: [f64; 3] = [0.878, 0.239, 0.141];
const COVER_RGB: [f64; 3] = [0.11, 0.106, 0.098];
/// The ground of a number and a text (`--mark-fill`): a little darker, so white letters read on it at any size. Their white
/// edge (`--mark-ink`) sets them off from a dark or a red picture.
const FILL_RGB: [f64; 3] = [0.816, 0.212, 0.114];
const INK_RGB: [f64; 3] = [1.0, 1.0, 1.0];

/// Draws all marks on a picture of this size, in pixels. The covers go on first, so an arrow or a text over one is still
/// seen, and nothing under one is.
///
/// The rest is drawn in the points of [`pins`], so a mark is as large on a large copy as on a small one. Covers are not: they
/// have to end on whole pixels.
pub fn draw_marks(
    context: &CGContext,
    marks: &[Mark],
    width: f64,
    height: f64,
) -> Result<(), PictureError> {
    let (covers, rest): (Vec<&Mark>, Vec<&Mark>) =
        marks.iter().partition(|mark| mark.kind == MarkKind::Cover);
    for mark in covers {
        draw_shape(context, mark, width, height, 0.0);
    }
    let scale = (width.max(height) / pins::COPY_SIDE).max(1.0);
    let (width, height) = (width / scale, height / scale);
    let line = (width.max(height) * 0.004).clamp(2.0, 6.0);
    CGContext::save_g_state(Some(context));
    CGContext::scale_ctm(Some(context), scale, scale);
    let drawn = rest.into_iter().try_for_each(|mark| {
        if !mark.kind.is_pin() {
            draw_shape(context, mark, width, height, line);
            return Ok(());
        }
        // The thread is one of a pool and may not empty what AppKit leaves behind for a long time.
        autoreleasepool(|_| {
            let pin = pins::pin(mark, width, height, width_of).ok_or(PictureError::Failed)?;
            draw_pin(context, &pin, height)
        })
    });
    CGContext::restore_g_state(Some(context));
    drawn
}

/// Draws a box, an arrow or a cover. `y` goes up in CoreGraphics and down in a mark.
fn draw_shape(context: &CGContext, mark: &Mark, width: f64, height: f64, line: f64) {
    let context = Some(context);
    let from = CGPoint::new(mark.x1 * width, (1.0 - mark.y1) * height);
    let to = CGPoint::new(mark.x2 * width, (1.0 - mark.y2) * height);
    let (left, right) = (from.x.min(to.x), from.x.max(to.x));
    let (bottom, top) = (from.y.min(to.y), from.y.max(to.y));
    let [red, green, blue] = MARK_RGB;
    CGContext::set_rgb_stroke_color(context, red, green, blue, 1.0);
    CGContext::set_line_width(context, line);
    CGContext::set_line_cap(context, CGLineCap::Round);
    CGContext::set_line_join(context, CGLineJoin::Round);
    match mark.kind {
        MarkKind::Cover => {
            // Out to whole pixels: a half covered pixel would keep some of what is under it.
            let rect = CGRect::new(
                CGPoint::new(left.floor(), bottom.floor()),
                CGSize::new(right.ceil() - left.floor(), top.ceil() - bottom.floor()),
            );
            let [red, green, blue] = COVER_RGB;
            CGContext::set_rgb_fill_color(context, red, green, blue, 1.0);
            CGContext::fill_rect(context, rect);
        }
        MarkKind::Box => {
            let rect = CGRect::new(
                CGPoint::new(left, bottom),
                CGSize::new(right - left, top - bottom),
            );
            // CoreGraphics refuses corners larger than half a side.
            let corner = (line * 2.0)
                .min(rect.size.width / 2.0)
                .min(rect.size.height / 2.0);
            // SAFETY: the corners fit the rectangle, and a null transform means none.
            let path = unsafe { CGPath::with_rounded_rect(rect, corner, corner, std::ptr::null()) };
            CGContext::add_path(context, Some(&path));
            CGContext::stroke_path(context);
        }
        MarkKind::Arrow => {
            let angle = (to.y - from.y).atan2(to.x - from.x);
            let head = line * 4.5;
            CGContext::move_to_point(context, from.x, from.y);
            CGContext::add_line_to_point(context, to.x, to.y);
            for turn in [0.5, -0.5] {
                let side = angle + std::f64::consts::PI + turn;
                CGContext::move_to_point(context, to.x, to.y);
                CGContext::add_line_to_point(
                    context,
                    to.x + head * side.cos(),
                    to.y + head * side.sin(),
                );
            }
            CGContext::stroke_path(context);
        }
        MarkKind::Number | MarkKind::Text => {}
    }
}

/// A line of white letters in the system font.
fn letters(text: &str, size: f64) -> Retained<NSAttributedString> {
    let [red, green, blue] = INK_RGB;
    let ink = NSColor::colorWithSRGBRed_green_blue_alpha(red, green, blue, 1.0);
    // SAFETY: constants exported by AppKit.
    let (font_key, ink_key, weight) = unsafe {
        (
            NSFontAttributeName,
            NSForegroundColorAttributeName,
            NSFontWeightSemibold,
        )
    };
    let font = NSFont::systemFontOfSize_weight(size, weight);
    let values: [&AnyObject; 2] = [font.as_super().as_super(), ink.as_super().as_super()];
    let attributes = NSDictionary::from_slices(&[font_key, ink_key], &values);
    // SAFETY: a font and a colour are what these two attributes hold.
    unsafe {
        NSAttributedString::initWithString_attributes(
            NSAttributedString::alloc(),
            &NSString::from_str(text),
            Some(&attributes),
        )
    }
}

fn width_of(text: &str, size: f64) -> f64 {
    letters(text, size).size().width
}

fn fill_round(context: &CGContext, rect: CGRect, corner: f64, [red, green, blue]: [f64; 3]) {
    let corner = corner
        .min(rect.size.width / 2.0)
        .min(rect.size.height / 2.0)
        .max(0.0);
    // SAFETY: the corners fit the rectangle, and a null transform means none.
    let path = unsafe { CGPath::with_rounded_rect(rect, corner, corner, std::ptr::null()) };
    CGContext::set_rgb_fill_color(Some(context), red, green, blue, 1.0);
    CGContext::add_path(Some(context), Some(&path));
    CGContext::fill_path(Some(context));
}

/// Draws a number or a text on its own ground.
fn draw_pin(context: &CGContext, pin: &Pin, height: f64) -> Result<(), PictureError> {
    let around = |inset: f64| {
        CGRect::new(
            CGPoint::new(pin.x + inset, height - pin.y - pin.height + inset),
            CGSize::new(
                (pin.width - 2.0 * inset).max(0.0),
                (pin.height - 2.0 * inset).max(0.0),
            ),
        )
    };
    fill_round(context, around(0.0), pin.corner, INK_RGB);
    fill_round(context, around(pin.edge), pin.corner - pin.edge, FILL_RGB);

    let drawing = NSGraphicsContext::graphicsContextWithCGContext_flipped(context, false);
    let before = NSGraphicsContext::currentContext();
    NSGraphicsContext::setCurrentContext(Some(&drawing));
    for line in &pin.lines {
        let letters = letters(&line.text, pin.size);
        let from = CGPoint::new(line.x, height - line.baseline);
        // Without options the rectangle's origin is where the line stands, whatever font an emoji brings.
        letters.drawWithRect_options_context(
            CGRect::new(from, CGSize::new(0.0, 0.0)),
            NSStringDrawingOptions::empty(),
            None,
        );
    }
    NSGraphicsContext::setCurrentContext(before.as_deref());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::picture::testing::{pixels, plain};
    use super::super::picture::{Copies, draw};
    use super::*;
    use crate::domain::findings::pins::cases;

    const WHITE: [u8; 3] = [255; 3];
    const BLACK: [u8; 3] = [0; 3];

    fn close(pixel: &[u8], [red, green, blue]: [u8; 3]) -> bool {
        pixel
            .iter()
            .zip([red, green, blue])
            .all(|(got, wanted)| got.abs_diff(wanted) <= 12)
    }

    /// How many pixels inside a pin have this colour.
    fn count(copies: &Copies, pin: &Pin, colour: [u8; 3]) -> usize {
        let (pixels, width, _) = pixels(&copies.shared.bytes);
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let [left, top, right, bottom] =
            [pin.x, pin.y, pin.x + pin.width, pin.y + pin.height].map(|at| at.round() as usize);
        (top..bottom)
            .flat_map(|y| (left..right).map(move |x| (y * width as usize + x) * 4))
            .filter(|start| close(&pixels[*start..start + 3], colour))
            .count()
    }

    fn fill() -> [u8; 3] {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        FILL_RGB.map(|part| (part * 255.0).round() as u8)
    }

    #[test]
    fn a_number_and_a_text_are_drawn_on_their_own_ground() {
        for ground in [WHITE, BLACK, [224, 61, 36]] {
            let bytes = plain(1600, 900, ground);
            for mark in [
                Mark::number(12, 0.5, 0.5),
                Mark::text("Harusnya é ñ ż", 0.2, 0.2),
            ] {
                let pin = pins::pin(&mark, 1600.0, 900.0, width_of).unwrap();
                let drawn = draw(&bytes, &[mark]).unwrap();
                assert!(count(&drawn, &pin, fill()) > 800, "the ground");
                assert!(count(&drawn, &pin, WHITE) > 200, "the letters and the edge");
                // Nothing outside its box: the first row above it is as it was.
                let above = Pin {
                    y: pin.y - 3.0,
                    height: 2.0,
                    ..pin.clone()
                };
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                let whole = 2 * pin.width.floor() as usize;
                assert!(count(&drawn, &above, ground) >= whole);
            }
        }
    }

    #[test]
    fn marks_are_as_large_on_a_large_copy_as_on_a_small_one() {
        let marks = [
            Mark::shape(MarkKind::Box, [0.1, 0.1, 0.4, 0.4]),
            Mark::number(3, 0.7, 0.3),
            Mark::text("Sama besar", 0.5, 0.7),
        ];
        // What part of the picture is in the marks' colours.
        let part = |width: u32, height: u32| {
            let shared = draw(&plain(width, height, BLACK), &marks).unwrap().shared;
            assert_eq!(shared.width, width);
            let (pixels, ..) = pixels(&shared.bytes);
            let red = pixels.chunks(4).filter(|p| p[0] > 150 && p[2] < 90).count();
            #[allow(clippy::cast_precision_loss)]
            let part = red as f64 / f64::from(width * height);
            part
        };
        let (small, large) = (part(1600, 900), part(2560, 1440));
        assert!((small - large).abs() / small < 0.03, "{small} and {large}");
    }

    #[test]
    fn an_emoji_has_its_colours() {
        let mark = Mark::text("👍👍👍", 0.1, 0.1);
        let pin = pins::pin(&mark, 1600.0, 900.0, width_of).unwrap();
        let drawn = draw(&plain(1600, 900, WHITE), &[mark]).unwrap();
        let (pixels, ..) = pixels(&drawn.shared.bytes);
        let yellow = pixels
            .chunks(4)
            .filter(|p| p[0] > 220 && p[1] > 150 && p[2] < 120)
            .count();
        assert!(yellow > 500, "{yellow} in {pin:?}");
    }

    #[test]
    fn a_text_over_a_cover_is_seen_and_the_cover_still_hides() {
        let bytes =
            super::super::picture::testing::sample(1000, 500, super::super::picture::Format::Png);
        let cover = Mark::shape(MarkKind::Cover, [0.4, 0.4, 0.6, 0.6]);
        // Put on before the cover: the cover still goes under it.
        let mark = Mark::text("Ditutup", 0.42, 0.45);
        let pin = pins::pin(&mark, 1000.0, 500.0, width_of).unwrap();
        let drawn = draw(&bytes, &[mark, cover]).unwrap();
        assert_eq!(
            super::super::picture::testing::green(&drawn.shared.bytes),
            0
        );
        assert!(count(&drawn, &pin, fill()) > 300);
    }

    #[test]
    fn a_text_on_a_narrow_picture_is_made_smaller_until_it_fits() {
        let mark = Mark::text("Harusnya diskon 10% di sini", 0.5, 0.5);
        let pin = pins::pin(&mark, 120.0, 900.0, width_of).unwrap();
        let room = pin.width - 2.0 * (pin.lines[0].x - pin.x);
        let widest = width_of(&pin.lines[0].text, pin.size);
        assert!((widest - room).abs() < 0.5, "{widest} in {room}");
    }

    #[test]
    fn many_threads_draw_at_once() {
        let bytes = plain(600, 400, WHITE);
        let marks = [Mark::number(7, 0.5, 0.5), Mark::text("Sama 👍", 0.1, 0.1)];
        let wanted = draw(&bytes, &marks).unwrap().shared.bytes;
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    for _ in 0..5 {
                        assert_eq!(draw(&bytes, &marks).unwrap().shared.bytes, wanted);
                    }
                });
            }
        });
    }

    /// The widths both sides are tested with are those of the system font. `PEWIT_WRITE_PINS=1` writes the file again.
    #[test]
    fn the_shared_cases_have_the_widths_of_the_system_font() {
        let answers: Vec<_> = cases::all()
            .into_iter()
            .map(|case| {
                let answer = cases::answer(&case.mark, case.picture, width_of);
                (case, answer)
            })
            .collect();
        if std::env::var_os("PEWIT_WRITE_PINS").is_some() {
            let new: Vec<_> = answers.iter().map(|(_, answer)| answer).collect();
            std::fs::write(
                "../src/features/findings/card/pins.cases.json",
                serde_json::to_string_pretty(&new).unwrap(),
            )
            .unwrap();
            return;
        }
        for (case, answer) in answers {
            assert_eq!(case.widths.len(), answer.widths.len());
            for (file, font) in case.widths.iter().zip(&answer.widths) {
                // Another macOS may space the letters a little differently.
                assert!((file - font).abs() / font < 0.03, "{:?}: {font}", case.mark);
            }
        }
    }

    /// `PEWIT_LOOK=<folder> cargo test look_at_marks -- --ignored`: pictures to look at.
    #[test]
    #[ignore = "for the eye"]
    fn look_at_marks() {
        let folder = std::path::PathBuf::from(std::env::var_os("PEWIT_LOOK").unwrap());
        let marks = [
            Mark::shape(MarkKind::Box, [0.05, 0.1, 0.4, 0.4]),
            Mark::shape(MarkKind::Cover, [0.5, 0.6, 0.95, 0.9]),
            Mark::number(1, 0.05, 0.1),
            Mark::number(2, 0.3, 0.5),
            Mark::number(99, 1.0, 1.0),
            Mark::text("Harusnya diskon 10% di sini gjpq", 0.1, 0.15),
            Mark::text("Ditutup 👍🏽 ÉÅ ñ ż", 0.55, 0.7),
        ];
        for (name, width, height, ground) in [
            ("white", 1600, 900, WHITE),
            ("black", 5120, 2880, BLACK),
            ("small", 320, 200, [224, 61, 36]),
            ("narrow", 120, 900, [120, 140, 160]),
        ] {
            let started = std::time::Instant::now();
            let copies = draw(&plain(width, height, ground), &marks).unwrap();
            println!("{name}: {:?}", started.elapsed());
            std::fs::write(folder.join(format!("{name}.png")), copies.shared.bytes).unwrap();
            std::fs::write(folder.join(format!("{name}-thumb.jpg")), copies.thumb.bytes).unwrap();
        }
    }
}
