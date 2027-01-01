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
    CGImageAlphaInfo, CGInterpolationQuality, kCGColorSpaceSRGB,
};
use objc2_image_io::{
    CGImageDestination, CGImageSource, kCGImageDestinationLossyCompressionQuality,
    kCGImagePropertyPixelHeight, kCGImagePropertyPixelWidth,
    kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform,
    kCGImageSourceShouldCache, kCGImageSourceThumbnailMaxPixelSize,
};

use super::draw_marks::draw_marks;
use crate::domain::findings::marks::Mark;

/// The largest file read.
pub const MAX_BYTES: usize = 60 * 1024 * 1024;
/// A larger picture is made smaller when it comes in.
const MAX_PIXELS: u64 = 50_000_000;
/// More than this on one side is not decoded at all.
const MAX_SIDE: u32 = 30_000;
/// The longest side of the copy that may be shared: the large one when that fits, so there is something to zoom into
/// (D-203), and the one it always had otherwise. The card's own picture and the small one for the list stay as they were.
const LARGE_SIDE: u32 = 2560;
const SHARED_SIDE: u32 = 1600;
const THUMB_SIDE: u32 = 400;
/// The copy must fit an encrypted file of the share service (1 MiB with room to spare, D-157).
const SHARED_BYTES: usize = 900 * 1024;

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

    pub fn mime_type(self) -> &'static str {
        match self {
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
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

/// An image of the system as a PNG.
pub fn png_of(image: &CGImage) -> Result<Vec<u8>, PictureError> {
    encode(image, Format::Png, 1.0)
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

/// What may leave the Mac, and the small picture for the list.
#[derive(Debug)]
pub struct Copies {
    pub shared: Picture,
    pub thumb: Picture,
}

/// What of `ways` fits a file of the share service first.
fn fitting(image: &CGImage, ways: &[(Format, f64)]) -> Result<Option<Picture>, PictureError> {
    let (width, height) = size(image);
    for (format, quality) in ways {
        let bytes = encode(image, *format, *quality)?;
        if bytes.len() <= SHARED_BYTES {
            return Ok(Some(Picture {
                bytes,
                format: *format,
                width,
                height,
            }));
        }
    }
    Ok(None)
}

/// A drawing made smaller, with its longest side at most `side`.
fn smaller(drawn: &CGImage, side: u32) -> Result<CFRetained<CGImage>, PictureError> {
    let (width, height) = size(drawn);
    let scale = (f64::from(side) / f64::from(width.max(height))).min(1.0);
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let [width, height] =
        [width, height].map(|side| ((f64::from(side) * scale).round() as u32).max(1));
    let context = canvas(drawn, width, height)?;
    CGBitmapContextCreateImage(Some(&context)).ok_or(PictureError::Failed)
}

/// Whether a drawing has no chance to fit as a PNG, told by a few strips of it: to write all of it only to throw it away is
/// what takes the longest. When in doubt it is tried.
fn too_big_as_png(drawn: &CGImage) -> Result<bool, PictureError> {
    const STRIPS: u32 = 8;
    /// One line of so many is looked at.
    const SHARE: u32 = 10;
    let (width, height) = size(drawn);
    let lines = height / STRIPS / SHARE;
    if lines == 0 {
        return Ok(false);
    }
    let mut bytes = 0;
    for strip in 0..STRIPS {
        let top = height * strip / STRIPS + height / STRIPS / 2;
        let part = CGRect::new(
            CGPoint::new(0.0, f64::from(top)),
            CGSize::new(f64::from(width), f64::from(lines)),
        );
        let part = CGImage::with_image_in_rect(Some(drawn), part).ok_or(PictureError::Failed)?;
        bytes += encode(&part, Format::Png, 1.0)?.len();
    }
    // A quarter more than would fit: strips say a little too much.
    Ok(bytes * SHARE as usize > SHARED_BYTES / 4 * 5)
}

/// The copy of a drawing that may be shared. Text stays sharp as PNG when that fits; otherwise it becomes a JPEG. A large one
/// is not made worse than 0.6, where text of 12 px still reads well; below that fewer pixels say more than blurred ones.
fn shared_of(drawn: &CGImage) -> Result<Picture, PictureError> {
    const PNG: [(Format, f64); 1] = [(Format::Png, 1.0)];
    const LARGE: [(Format, f64); 3] = [
        (Format::Jpeg, 0.85),
        (Format::Jpeg, 0.7),
        (Format::Jpeg, 0.6),
    ];
    const SMALL: [(Format, f64); 5] = [
        (Format::Png, 1.0),
        (Format::Jpeg, 0.85),
        (Format::Jpeg, 0.7),
        (Format::Jpeg, 0.5),
        (Format::Jpeg, 0.3),
    ];
    let (width, height) = size(drawn);
    if width.max(height) <= SHARED_SIDE {
        return fitting(drawn, &SMALL)?.ok_or(PictureError::TooLarge);
    }
    if !too_big_as_png(drawn)?
        && let Some(sharp) = fitting(drawn, &PNG)?
    {
        return Ok(sharp);
    }
    if let Some(large) = fitting(drawn, &LARGE)? {
        return Ok(large);
    }
    fitting(&*smaller(drawn, SHARED_SIDE)?, &SMALL)?.ok_or(PictureError::TooLarge)
}

/// Makes both copies of a kept picture with its marks drawn in. Both come from that one drawing, so no copy can miss a cover.
pub fn draw(bytes: &[u8], marks: &[Mark]) -> Result<Copies, PictureError> {
    let source = source_of(bytes)?;
    let image = decode(&source, LARGE_SIDE)?;
    let (width, height) = size(&image);
    let context = canvas(&image, width, height)?;
    draw_marks(&context, marks, f64::from(width), f64::from(height))?;
    let drawn = CGBitmapContextCreateImage(Some(&context)).ok_or(PictureError::Failed)?;
    let thumb = smaller(&drawn, THUMB_SIDE)?;
    let (width, height) = size(&thumb);
    Ok(Copies {
        shared: shared_of(&drawn)?,
        thumb: Picture {
            bytes: encode(&thumb, Format::Jpeg, 0.8)?,
            format: Format::Jpeg,
            width,
            height,
        },
    })
}

/// A copy as it is when it has at most `most` bytes, and otherwise a smaller one: first with less detail, then with fewer
/// pixels. Give it the copy that may be shared; it knows nothing of marks.
pub fn no_larger_than(bytes: Vec<u8>, most: usize) -> Result<Picture, PictureError> {
    const WAYS: [(u32, f64); 7] = [
        (SHARED_SIDE, 0.8),
        (SHARED_SIDE, 0.6),
        (1200, 0.7),
        (1200, 0.5),
        (800, 0.6),
        (800, 0.4),
        (THUMB_SIDE, 0.5),
    ];
    let source = source_of(&bytes)?;
    if bytes.len() <= most {
        let (width, height) = size_of(&source)?;
        let format = Format::of(&bytes).ok_or(PictureError::Unreadable)?;
        return Ok(Picture {
            bytes,
            format,
            width,
            height,
        });
    }
    let mut decoded: Option<(u32, CFRetained<CGImage>)> = None;
    for (side, quality) in WAYS {
        let image = match decoded.take() {
            Some((at, image)) if at == side => image,
            _ => decode(&source, side)?,
        };
        let made = encode(&image, Format::Jpeg, quality)?;
        if made.len() <= most {
            let (width, height) = size(&image);
            return Ok(Picture {
                bytes: made,
                format: Format::Jpeg,
                width,
                height,
            });
        }
        decoded = Some((side, image));
    }
    Err(PictureError::TooLarge)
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

    /// The same block in grey noise as strong as it gets: no large copy of it fits a file of a link.
    pub fn noise(width: u32, height: u32) -> Vec<u8> {
        let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
        let mut seed = 7_u32;
        for y in 0..height {
            for x in 0..width {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let inside = (x * 5 / width) == 2 && (y * 5 / height) == 2;
                let grey = (seed >> 24) as u8;
                pixels.extend_from_slice(&if inside {
                    [0, 255, 0, 255]
                } else {
                    [grey, grey, grey, 255]
                });
            }
        }
        encode(&image_of(&mut pixels, width, height), Format::Png, 1.0).unwrap()
    }

    /// A picture of one colour.
    pub fn plain(width: u32, height: u32, [red, green, blue]: [u8; 3]) -> Vec<u8> {
        let mut pixels = [red, green, blue, 255].repeat(width as usize * height as usize);
        encode(&image_of(&mut pixels, width, height), Format::Png, 1.0).unwrap()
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
    use super::testing::{green, noise, pixels, plain, sample};
    use super::*;
    use crate::domain::findings::marks::MarkKind;

    fn mark(kind: MarkKind, points: [f64; 4]) -> Mark {
        Mark::shape(kind, points)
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
        assert_eq!((copies.shared.width, copies.shared.height), (2560, 1440));
        assert_eq!(copies.shared.format, Format::Jpeg);
        assert!(copies.shared.bytes.len() <= SHARED_BYTES);
        assert_eq!((copies.thumb.width, copies.thumb.height), (400, 225));
    }

    #[test]
    fn a_copy_is_large_only_when_that_fits() {
        let side = |bytes: &[u8]| {
            let shared = draw(bytes, &[]).unwrap().shared;
            assert!(shared.bytes.len() <= SHARED_BYTES);
            (shared.width, shared.height, shared.format)
        };
        // Little on it: large and sharp. Never larger than it is.
        let flat = |width, height| plain(width, height, [240, 240, 240]);
        assert_eq!(side(&flat(5120, 2880)), (2560, 1440, Format::Png));
        assert_eq!(side(&flat(1000, 2000)), (1000, 2000, Format::Png));
        // So much on it that even 0.6 is too big: as before.
        let (width, height, _) = side(&noise(2560, 1440));
        assert_eq!((width, height), (1600, 900));
    }

    #[test]
    fn nothing_under_a_cover_is_left_when_the_copy_is_made_smaller() {
        let bytes = noise(2560, 1440);
        let open = draw(&bytes, &[]).unwrap().shared;
        assert_eq!(open.width, 1600);
        assert!(green(&open.bytes) > 1000);
        let cover = mark(MarkKind::Cover, [0.4, 0.4, 0.6, 0.6]);
        let hidden = draw(&bytes, &[cover]).unwrap().shared;
        assert_eq!(hidden.width, 1600);
        // Grey noise is a little green here and there, so only the place of the block counts.
        let (pixels, width, height) = pixels(&hidden.bytes);
        let left = pixels
            .chunks(4)
            .zip(0_u32..)
            .filter(|(p, at)| {
                let (x, y) = (at % width, at / width);
                let inside = (x * 5 / width) == 2 && (y * 5 / height) == 2;
                inside && p[1] > 90
            })
            .count();
        assert_eq!(left, 0);
    }

    #[test]
    fn the_card_gets_no_larger_picture_than_before() {
        let shown = preview(&plain(5120, 2880, [240, 240, 240])).unwrap();
        assert_eq!((shown.width, shown.height), (1600, 900));
    }

    #[test]
    fn a_picture_for_an_answer_gets_smaller_until_it_fits_and_a_small_one_stays() {
        const MOST: usize = 250 * 1024;
        let small = sample(100, 60, Format::Png);
        let kept = no_larger_than(small.clone(), MOST).unwrap();
        assert_eq!((kept.bytes, kept.format), (small, Format::Png));
        assert_eq!((kept.width, kept.height), (100, 60));
        // The worst there is: noise. It still says something.
        let large = draw(&noise(2560, 1440), &[]).unwrap().shared.bytes;
        assert!(large.len() > MOST);
        let made = no_larger_than(large, MOST).unwrap();
        assert!(made.bytes.len() <= MOST && made.width >= 800);
        assert_eq!(pixels(&made.bytes).1, made.width);
        assert_eq!(
            no_larger_than(b"no picture".to_vec(), MOST).unwrap_err(),
            PictureError::Unreadable
        );
        assert_eq!(
            no_larger_than(noise(900, 600), 10).unwrap_err(),
            PictureError::TooLarge
        );
    }

    /// `cargo test --release picture_cost -- --ignored --nocapture`: how long copies take (19A, 22C). Noise is the worst case;
    /// screenshots are given with `PEWIT_PICTURES`, their paths with colons between them.
    #[test]
    #[ignore = "a measurement, not a check"]
    fn picture_cost() {
        let mut all = vec![
            ("noise 1200x800".to_owned(), sample(1200, 800, Format::Png)),
            (
                "noise 5120x2880".to_owned(),
                sample(5120, 2880, Format::Png),
            ),
        ];
        let given = std::env::var("PEWIT_PICTURES").unwrap_or_default();
        for path in given.split(':').filter(|path| !path.is_empty()) {
            all.push((path.to_owned(), std::fs::read(path).unwrap()));
        }
        for (name, bytes) in all {
            let kept = take_in(bytes).unwrap();
            let cover = [mark(MarkKind::Cover, [0.1, 0.1, 0.2, 0.2])];
            let mut times: Vec<_> = (0..5)
                .map(|_| {
                    let started = std::time::Instant::now();
                    draw(&kept.bytes, &cover).unwrap();
                    started.elapsed()
                })
                .collect();
            times.sort();
            let copies = draw(&kept.bytes, &cover).unwrap();
            println!(
                "{name}: copies {:?}, shared {}x{} {:?} {} KB, thumb {} KB",
                times[2],
                copies.shared.width,
                copies.shared.height,
                copies.shared.format,
                copies.shared.bytes.len() / 1024,
                copies.thumb.bytes.len() / 1024
            );
        }
    }
}
