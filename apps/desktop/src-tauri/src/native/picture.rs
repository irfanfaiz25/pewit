//! The pictures of findings (D-156): reading what was captured or given, and drawing the copy that may be shared.
//!
//! The copy is made from pixels only: marks and covers are drawn in, so nothing under a cover is left, and nothing the
//! original file says about itself (place, camera, time) goes along. CoreGraphics and ImageIO work on any thread; call
//! this off the main one, because a large picture takes a while.

#![allow(unsafe_code)] // CoreGraphics and ImageIO are C APIs.

use objc2_core_foundation::{
    CFBoolean, CFData, CFDictionary, CFMutableData, CFNumber, CFRetained, CFString, CFType,
    CGPoint, CGRect, CGSize,
};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGImage,
    CGImageAlphaInfo, CGInterpolationQuality, CGLineCap, CGLineJoin, CGPath, kCGColorSpaceSRGB,
};
use objc2_image_io::{
    CGImageDestination, CGImageSource, kCGImageDestinationLossyCompressionQuality,
    kCGImagePropertyPixelHeight, kCGImagePropertyPixelWidth,
    kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform,
    kCGImageSourceShouldCache, kCGImageSourceThumbnailMaxPixelSize,
};

use crate::domain::findings::marks::{Mark, MarkKind};

/// The largest file read.
pub const MAX_BYTES: usize = 60 * 1024 * 1024;
/// A larger picture is made smaller when it comes in.
const MAX_PIXELS: u64 = 50_000_000;
/// More than this on one side is not decoded at all.
const MAX_SIDE: u32 = 30_000;
/// The longest side of the copy that may be shared, and of the small one for the list.
const SHARED_SIDE: u32 = 1600;
const THUMB_SIDE: u32 = 400;
/// The copy must fit an encrypted file of the share service (1 MiB with room to spare, D-157).
const SHARED_BYTES: usize = 900 * 1024;
/// The marks' colour, the same as `--mark` in `tokens.css`, and the covers'.
const MARK_RGB: [f64; 3] = [0.878, 0.239, 0.141];
const COVER_RGB: [f64; 3] = [0.11, 0.106, 0.098];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PictureError {
    /// Not a PNG, JPEG or HEIC, or damaged.
    Unreadable,
    /// Over `MAX_BYTES` or `MAX_SIDE`.
    TooLarge,
    /// The system could not draw or write it.
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Png,
    Jpeg,
}

impl Format {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
        }
    }

    fn identifier(self) -> &'static str {
        match self {
            Self::Png => "public.png",
            Self::Jpeg => "public.jpeg",
        }
    }

    /// What the first bytes say; `None` for anything else.
    pub fn of(bytes: &[u8]) -> Option<Self> {
        if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
            Some(Self::Png)
        } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
            Some(Self::Jpeg)
        } else {
            None
        }
    }
}

/// An encoded picture.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    pub bytes: Vec<u8>,
    pub format: Format,
    pub width: u32,
    pub height: u32,
}

fn is_heic(bytes: &[u8]) -> bool {
    bytes.get(4..8) == Some(b"ftyp")
        && matches!(
            bytes.get(8..12),
            Some(b"heic" | b"heix" | b"mif1" | b"msf1" | b"hevc")
        )
}

fn source_of(bytes: &[u8]) -> Result<CFRetained<CGImageSource>, PictureError> {
    if bytes.len() > MAX_BYTES {
        return Err(PictureError::TooLarge);
    }
    // Only these three are handed to the system's decoders.
    if Format::of(bytes).is_none() && !is_heic(bytes) {
        return Err(PictureError::Unreadable);
    }
    let data = CFData::from_bytes(bytes);
    // SAFETY: the data is valid for the call and retained by the source; there are no options.
    unsafe { CGImageSource::with_data(&data, None) }.ok_or(PictureError::Unreadable)
}

/// Width and height as stored, before any rotation the file asks for.
fn size_of(source: &CGImageSource) -> Result<(u32, u32), PictureError> {
    // SAFETY: index 0 is allowed for any source; the answer is `None` when there is no picture.
    let properties =
        unsafe { source.properties_at_index(0, None) }.ok_or(PictureError::Unreadable)?;
    // SAFETY: ImageIO's properties are a dictionary with string keys and CF values.
    let properties = unsafe { properties.cast_unchecked::<CFString, CFType>() };
    // SAFETY: constants exported by ImageIO.
    let keys = unsafe { [kCGImagePropertyPixelWidth, kCGImagePropertyPixelHeight] };
    let [width, height] = keys.map(|key| {
        properties
            .get(key)
            .and_then(|value| value.downcast::<CFNumber>().ok())
            .and_then(|number| number.as_i64())
            .and_then(|number| u32::try_from(number).ok())
            .filter(|number| *number > 0)
    });
    let (width, height) = width.zip(height).ok_or(PictureError::Unreadable)?;
    if width > MAX_SIDE || height > MAX_SIDE {
        return Err(PictureError::TooLarge);
    }
    Ok((width, height))
}

/// Decodes the picture upright, with its longest side at most `side`. Never larger than it is.
fn decode(source: &CGImageSource, side: u32) -> Result<CFRetained<CGImage>, PictureError> {
    let side = CFNumber::new_i32(i32::try_from(side).unwrap_or(i32::MAX));
    let yes = CFBoolean::new(true);
    let no = CFBoolean::new(false);
    // SAFETY: constants exported by ImageIO.
    let keys: [&CFString; 4] = unsafe {
        [
            kCGImageSourceCreateThumbnailFromImageAlways,
            kCGImageSourceCreateThumbnailWithTransform,
            kCGImageSourceThumbnailMaxPixelSize,
            kCGImageSourceShouldCache,
        ]
    };
    let values: [&CFType; 4] = [yes, yes, &side, no];
    let options = CFDictionary::from_slices(&keys, &values);
    // SAFETY: the options have the types ImageIO documents for these keys.
    unsafe { source.thumbnail_at_index(0, Some(options.as_opaque())) }
        .ok_or(PictureError::Unreadable)
}

fn encode(image: &CGImage, format: Format, quality: f64) -> Result<Vec<u8>, PictureError> {
    let data = CFMutableData::new(None, 0).ok_or(PictureError::Failed)?;
    let kind = CFString::from_str(format.identifier());
    let quality = CFNumber::new_f64(quality);
    // SAFETY: a constant exported by ImageIO.
    let key: &CFString = unsafe { kCGImageDestinationLossyCompressionQuality };
    let value: &CFType = &quality;
    let options = CFDictionary::from_slices(&[key], &[value]);
    // SAFETY: one picture is announced and one is added; the options have the documented type.
    let written = unsafe {
        let target =
            CGImageDestination::with_data(&data, &kind, 1, None).ok_or(PictureError::Failed)?;
        target.add_image(image, Some(options.as_opaque()));
        target.finalize()
    };
    if written {
        Ok(data.to_vec())
    } else {
        Err(PictureError::Failed)
    }
}

fn dimension(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

fn size(image: &CGImage) -> (u32, u32) {
    (
        dimension(CGImage::width(Some(image))),
        dimension(CGImage::height(Some(image))),
    )
}

/// The largest file taken in.
pub const MAX_FILE_BYTES: usize = 100 * 1024 * 1024;
/// A picture this small shows nothing.
const TINY: u32 = 8;

/// Whether a picture is too small to be one that somebody meant to take. What cannot be read is not: that is said later.
pub fn is_tiny(bytes: &[u8]) -> bool {
    source_of(bytes)
        .and_then(|source| size_of(&source))
        .is_ok_and(|(width, height)| width < TINY || height < TINY)
}

/// The picture to keep: a PNG of a sensible size as it is; anything else decoded and written again, upright and without
/// what the file said about itself.
pub fn take_in(bytes: Vec<u8>) -> Result<Picture, PictureError> {
    let source = source_of(&bytes)?;
    let (width, height) = size_of(&source)?;
    let pixels = u64::from(width) * u64::from(height);
    if Format::of(&bytes) == Some(Format::Png) && pixels <= MAX_PIXELS {
        return Ok(Picture {
            bytes,
            format: Format::Png,
            width,
            height,
        });
    }
    let side = if pixels > MAX_PIXELS {
        #[allow(
            clippy::cast_precision_loss,
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss
        )]
        let side =
            (f64::from(width.max(height)) * (MAX_PIXELS as f64 / pixels as f64).sqrt()) as u32;
        side.max(1)
    } else {
        width.max(height)
    };
    let image = decode(&source, side)?;
    let (width, height) = size(&image);
    let format = Format::of(&bytes).unwrap_or(Format::Jpeg);
    Ok(Picture {
        bytes: encode(&image, format, 0.92)?,
        format,
        width,
        height,
    })
}

/// A bitmap to draw on, with the picture already on it.
fn canvas(image: &CGImage, width: u32, height: u32) -> Result<CFRetained<CGContext>, PictureError> {
    // SAFETY: a constant exported by CoreGraphics.
    let space =
        CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB })).ok_or(PictureError::Failed)?;
    // SAFETY: a null pointer lets CoreGraphics own the memory; 8 bits, four channels, last one unused.
    let context = unsafe {
        CGBitmapContextCreate(
            std::ptr::null_mut(),
            width as usize,
            height as usize,
            8,
            0,
            Some(&space),
            CGImageAlphaInfo::NoneSkipLast.0,
        )
    }
    .ok_or(PictureError::Failed)?;
    let whole = CGRect::new(
        CGPoint::new(0.0, 0.0),
        CGSize::new(f64::from(width), f64::from(height)),
    );
    // A window's picture has clear corners; on white they do not turn black.
    CGContext::set_rgb_fill_color(Some(&context), 1.0, 1.0, 1.0, 1.0);
    CGContext::fill_rect(Some(&context), whole);
    CGContext::set_interpolation_quality(Some(&context), CGInterpolationQuality::High);
    CGContext::draw_image(Some(&context), whole, Some(image));
    Ok(context)
}

/// Draws one mark. `y` goes up in CoreGraphics and down in a mark.
fn draw_mark(context: &CGContext, mark: &Mark, width: f64, height: f64, line: f64) {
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
    }
}

/// What may leave the Mac, and the small picture for the list.
#[derive(Debug)]
pub struct Copies {
    pub shared: Picture,
    pub thumb: Picture,
}

/// Makes both copies of a kept picture with its marks drawn in. The covers go on first and at once, and both copies come
/// from that one drawing, so no copy can miss a cover. An arrow over a cover is still seen.
pub fn draw(bytes: &[u8], marks: &[Mark]) -> Result<Copies, PictureError> {
    let source = source_of(bytes)?;
    let image = decode(&source, SHARED_SIDE)?;
    let (width, height) = size(&image);
    let context = canvas(&image, width, height)?;
    let (w, h) = (f64::from(width), f64::from(height));
    let line = (w.max(h) * 0.004).clamp(2.0, 6.0);
    let (covers, rest): (Vec<&Mark>, Vec<&Mark>) =
        marks.iter().partition(|mark| mark.kind == MarkKind::Cover);
    for mark in covers.into_iter().chain(rest) {
        draw_mark(&context, mark, w, h, line);
    }
    let drawn = CGBitmapContextCreateImage(Some(&context)).ok_or(PictureError::Failed)?;

    // Text stays sharp as PNG; a photo would be too big, so it becomes a JPEG.
    let png = encode(&drawn, Format::Png, 1.0)?;
    let (bytes, format) = if png.len() <= SHARED_BYTES {
        (png, Format::Png)
    } else {
        let mut jpeg = Vec::new();
        for quality in [0.85, 0.7, 0.5, 0.3] {
            jpeg = encode(&drawn, Format::Jpeg, quality)?;
            if jpeg.len() <= SHARED_BYTES {
                break;
            }
        }
        if jpeg.len() > SHARED_BYTES {
            return Err(PictureError::TooLarge);
        }
        (jpeg, Format::Jpeg)
    };

    let scale = (f64::from(THUMB_SIDE) / w.max(h)).min(1.0);
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let small = [w, h].map(|side| ((side * scale).round() as u32).max(1));
    let small_context = canvas(&drawn, small[0], small[1])?;
    let small_image =
        CGBitmapContextCreateImage(Some(&small_context)).ok_or(PictureError::Failed)?;
    Ok(Copies {
        shared: Picture {
            bytes,
            format,
            width,
            height,
        },
        thumb: Picture {
            bytes: encode(&small_image, Format::Jpeg, 0.8)?,
            format: Format::Jpeg,
            width: small[0],
            height: small[1],
        },
    })
}

/// The kept picture without marks, small enough for the card, where the page draws the marks itself.
pub fn preview(bytes: &[u8]) -> Result<Picture, PictureError> {
    let source = source_of(bytes)?;
    let image = decode(&source, SHARED_SIDE)?;
    let (width, height) = size(&image);
    let png = encode(&image, Format::Png, 1.0)?;
    let (bytes, format) = if png.len() <= 2 * SHARED_BYTES {
        (png, Format::Png)
    } else {
        (encode(&image, Format::Jpeg, 0.85)?, Format::Jpeg)
    };
    Ok(Picture {
        bytes,
        format,
        width,
        height,
    })
}

#[cfg(test)]
pub mod testing {
    use super::*;

    /// A picture of coloured noise with a pure green block in the middle fifth: what a cover has to hide.
    pub fn sample(width: u32, height: u32, format: Format) -> Vec<u8> {
        let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
        let mut seed = 7_u32;
        for y in 0..height {
            for x in 0..width {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let inside = (x * 5 / width) == 2 && (y * 5 / height) == 2;
                let noise = (seed >> 24) as u8 / 8;
                pixels.extend_from_slice(&if inside {
                    [0, 255, 0, 255]
                } else {
                    [200 + noise, 180 + noise, 200, 255]
                });
            }
        }
        encode(&image_of(&mut pixels, width, height), format, 0.95).unwrap()
    }

    fn context_over(pixels: &mut [u8], width: u32, height: u32) -> CFRetained<CGContext> {
        assert_eq!(pixels.len(), width as usize * height as usize * 4);
        let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB })).unwrap();
        // SAFETY: the buffer has exactly the size described and outlives the context in both callers.
        unsafe {
            CGBitmapContextCreate(
                pixels.as_mut_ptr().cast(),
                width as usize,
                height as usize,
                8,
                width as usize * 4,
                Some(&space),
                CGImageAlphaInfo::NoneSkipLast.0,
            )
        }
        .unwrap()
    }

    fn image_of(pixels: &mut [u8], width: u32, height: u32) -> CFRetained<CGImage> {
        let context = context_over(pixels, width, height);
        CGBitmapContextCreateImage(Some(&context)).unwrap()
    }

    /// The pixels of an encoded picture, four bytes each, from the top left.
    pub fn pixels(picture: &[u8]) -> (Vec<u8>, u32, u32) {
        let source = source_of(picture).unwrap();
        let image = decode(&source, MAX_SIDE).unwrap();
        let (width, height) = size(&image);
        let mut pixels = vec![0; width as usize * height as usize * 4];
        let context = context_over(&mut pixels, width, height);
        let whole = CGRect::new(
            CGPoint::new(0.0, 0.0),
            CGSize::new(f64::from(width), f64::from(height)),
        );
        CGContext::draw_image(Some(&context), whole, Some(&image));
        drop(context);
        (pixels, width, height)
    }

    /// How many pixels are more green than anything else: what is left of the block of `sample`.
    pub fn green(picture: &[u8]) -> usize {
        pixels(picture)
            .0
            .chunks(4)
            .filter(|p| p[1] > 120 && p[0] < 110 && p[2] < 110)
            .count()
    }
}

#[cfg(test)]
mod tests {
    use super::testing::{green, pixels, sample};
    use super::*;

    fn mark(kind: MarkKind, points: [f64; 4]) -> Mark {
        let [x1, y1, x2, y2] = points;
        Mark {
            kind,
            x1,
            y1,
            x2,
            y2,
        }
    }

    #[test]
    fn a_png_is_kept_as_it_is() {
        let bytes = sample(300, 200, Format::Png);
        let kept = take_in(bytes.clone()).unwrap();
        assert_eq!((kept.width, kept.height), (300, 200));
        assert_eq!(kept.bytes, bytes);
    }

    #[test]
    fn a_photo_is_written_again() {
        let bytes = sample(300, 200, Format::Jpeg);
        let kept = take_in(bytes.clone()).unwrap();
        assert_eq!(kept.format, Format::Jpeg);
        assert_eq!((kept.width, kept.height), (300, 200));
        assert_ne!(kept.bytes, bytes);
    }

    #[test]
    fn anything_else_is_refused() {
        assert_eq!(take_in(vec![]).unwrap_err(), PictureError::Unreadable);
        assert_eq!(
            take_in(b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec()).unwrap_err(),
            PictureError::Unreadable
        );
        let mut damaged = sample(50, 50, Format::Png);
        damaged.truncate(20);
        assert_eq!(take_in(damaged).unwrap_err(), PictureError::Unreadable);
        assert_eq!(
            take_in(vec![0; MAX_BYTES + 1]).unwrap_err(),
            PictureError::TooLarge
        );
    }

    #[test]
    fn nothing_under_a_cover_is_left_in_any_copy() {
        let bytes = sample(2000, 1000, Format::Png);
        let open = draw(&bytes, &[]).unwrap();
        assert!(green(&open.shared.bytes) > 1000);
        assert!(green(&open.thumb.bytes) > 100);
        // Exactly the block: its edges are where a careless cover would leave a rim.
        let cover = mark(MarkKind::Cover, [0.4, 0.4, 0.6, 0.6]);
        let hidden = draw(&bytes, &[cover]).unwrap();
        assert_eq!(green(&hidden.shared.bytes), 0);
        assert_eq!(green(&hidden.thumb.bytes), 0);
    }

    #[test]
    fn marks_are_drawn_where_they_say() {
        let bytes = sample(1000, 500, Format::Png);
        let drawn = draw(&bytes, &[mark(MarkKind::Box, [0.1, 0.1, 0.3, 0.3])]).unwrap();
        let (pixels, width, _) = pixels(&drawn.shared.bytes);
        let at = |x: u32, y: u32| {
            let start = ((y * width + x) * 4) as usize;
            [pixels[start], pixels[start + 1], pixels[start + 2]]
        };
        let is_mark = |p: [u8; 3]| p[0] > 190 && p[1] < 110;
        assert!(is_mark(at(200, 50)), "top edge {:?}", at(200, 50));
        assert!(is_mark(at(100, 100)), "left edge {:?}", at(100, 100));
        assert!(!is_mark(at(200, 100)), "the middle stays open");
        assert!(!is_mark(at(200, 450)), "not mirrored to the bottom");
    }

    #[test]
    fn a_mark_without_size_does_not_break_anything() {
        let bytes = sample(100, 100, Format::Png);
        for kind in [MarkKind::Box, MarkKind::Arrow, MarkKind::Cover] {
            assert!(draw(&bytes, &[mark(kind, [0.5, 0.5, 0.5, 0.5])]).is_ok());
        }
    }

    #[test]
    fn copies_stay_small_enough_to_share() {
        // Noise is the worst case for a PNG, so this one has to become a JPEG.
        let copies = draw(&sample(5120, 2880, Format::Png), &[]).unwrap();
        assert_eq!((copies.shared.width, copies.shared.height), (1600, 900));
        assert!(copies.shared.bytes.len() <= SHARED_BYTES);
        assert_eq!((copies.thumb.width, copies.thumb.height), (400, 225));
    }

    /// `cargo test --release picture_cost -- --ignored --nocapture`: the numbers of the spike (19A).
    #[test]
    #[ignore = "a measurement, not a check"]
    fn picture_cost() {
        for (width, height) in [(1200, 800), (5120, 2880)] {
            let bytes = sample(width, height, Format::Png);
            let started = std::time::Instant::now();
            let kept = take_in(bytes).unwrap();
            let taken = started.elapsed();
            let started = std::time::Instant::now();
            let copies = draw(&kept.bytes, &[mark(MarkKind::Cover, [0.1, 0.1, 0.2, 0.2])]).unwrap();
            println!(
                "{width}x{height}: in {taken:?}, copies {:?}, shared {} KB, thumb {} KB",
                started.elapsed(),
                copies.shared.bytes.len() / 1024,
                copies.thumb.bytes.len() / 1024
            );
        }
    }
}
