//! Writing, cutting and reading the file of a recording (D-204, D-214): H.264 in an MP4, without sound.
//!
//! A cut writes the whole file anew. Leaving the frames in and only telling the player to skip them would be faster, but what
//! was cut away would still be in the file that is shared. Everything here blocks, so run it off the main thread.

#![allow(unsafe_code)] // AVFoundation is Objective-C, CoreMedia and CoreVideo are C APIs.

use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAsset, AVAssetImageGenerator, AVAssetReader, AVAssetReaderStatus, AVAssetReaderTrackOutput,
    AVAssetWriter, AVAssetWriterInput, AVAssetWriterInputPixelBufferAdaptor, AVAssetWriterStatus,
    AVFileTypeMPEG4, AVMediaTypeVideo, AVURLAsset, AVVideoAllowFrameReorderingKey,
    AVVideoAverageBitRateKey, AVVideoCodecKey, AVVideoCodecTypeH264,
    AVVideoCompressionPropertiesKey, AVVideoHeightKey, AVVideoMaxKeyFrameIntervalDurationKey,
    AVVideoWidthKey,
};
use objc2_core_foundation::CFRetained;
use objc2_core_media::{CMTime, kCMTimeZero};
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferGetHeight, CVPixelBufferGetWidth, kCVPixelBufferPixelFormatTypeKey,
    kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};

use super::picture;
use crate::domain::findings::recording::{self, Cut, FRAMES_PER_SECOND, MAX_BYTES, mp4};

/// The clock of a file: a unit in which both milliseconds and frames are whole.
const TIMESCALE: i32 = 600;
/// The system has never needed a tenth of this; without an end a damaged file could hold a thread for good.
const PATIENCE: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MovieError {
    /// Not a recording Pewit made, or damaged.
    Unreadable,
    /// It does not fit, even with less detail.
    TooLarge,
    /// The system could not write it, for example because the disk is full.
    Failed,
}

/// A finished recording.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Movie {
    pub bytes: Vec<u8>,
    pub ms: u32,
    /// Its first frame, a PNG: the picture it belongs to.
    pub first: Vec<u8>,
}

pub fn at_ms(ms: u32) -> CMTime {
    // SAFETY: only makes a value.
    unsafe { CMTime::with_seconds(f64::from(ms) / 1000.0, TIMESCALE) }
}

fn ms_of(time: CMTime) -> Option<u32> {
    // SAFETY: only reads a value; one that means nothing gives NaN.
    let ms = unsafe { time.seconds() } * 1000.0;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    (ms.is_finite() && ms > -1.0).then_some(ms.round().max(0.0) as u32)
}

fn number(value: impl Into<i64>) -> Retained<AnyObject> {
    NSNumber::new_i64(value.into()).into()
}

fn key(name: Option<&'static NSString>) -> Result<&'static NSString, MovieError> {
    name.ok_or(MovieError::Failed)
}

fn settings(
    width: u32,
    height: u32,
    bits: u32,
) -> Result<Retained<NSDictionary<NSString, AnyObject>>, MovieError> {
    // SAFETY: constants exported by AVFoundation.
    let (codec, h264, wide, high, more, rate, order, whole) = unsafe {
        (
            key(AVVideoCodecKey)?,
            key(AVVideoCodecTypeH264)?,
            key(AVVideoWidthKey)?,
            key(AVVideoHeightKey)?,
            key(AVVideoCompressionPropertiesKey)?,
            key(AVVideoAverageBitRateKey)?,
            key(AVVideoAllowFrameReorderingKey)?,
            key(AVVideoMaxKeyFrameIntervalDurationKey)?,
        )
    };
    // Frames in the order they are shown, and a whole one every two seconds: the review jumps to any place quickly.
    let compression = NSDictionary::<NSString, AnyObject>::from_retained_objects(
        &[rate, order, whole],
        &[number(bits), NSNumber::new_bool(false).into(), number(2)],
    );
    let h264: Retained<NSString> = h264.into();
    Ok(NSDictionary::from_retained_objects(
        &[codec, wide, high, more],
        &[
            h264.into(),
            number(width),
            number(height),
            compression.into(),
        ],
    ))
}

fn url_of(path: &Path) -> Result<Retained<NSURL>, MovieError> {
    let path = path.to_str().ok_or(MovieError::Failed)?;
    Ok(NSURL::fileURLWithPath(&NSString::from_str(path)))
}

/// Writes frames into a file. The first frame is at 0, and the last one stays until the end.
pub struct MovieWriter {
    writer: Retained<AVAssetWriter>,
    input: Retained<AVAssetWriterInput>,
    adaptor: Retained<AVAssetWriterInputPixelBufferAdaptor>,
    live: bool,
    /// The frame shown last, and when it was written (or not, when the encoder was behind).
    last: Option<(CFRetained<CVPixelBuffer>, u32, bool)>,
}

// SAFETY: AVAssetWriter and its input may be used from any thread, one at a time, which `&mut self` sees to; frames are
// only kept and handed on.
unsafe impl Send for MovieWriter {}

impl MovieWriter {
    /// `live` for frames that do not wait: one that comes too fast is left out.
    pub fn new(
        path: &Path,
        (width, height): (u32, u32),
        bits: u32,
        live: bool,
    ) -> Result<Self, MovieError> {
        let settings = settings(width, height, bits)?;
        // SAFETY: the settings are complete and of the documented types; the input is added before writing starts.
        unsafe {
            let kind = AVFileTypeMPEG4.ok_or(MovieError::Failed)?;
            let video = AVMediaTypeVideo.ok_or(MovieError::Failed)?;
            let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&*url_of(path)?, kind)
                .map_err(|_| MovieError::Failed)?;
            if !writer.canApplyOutputSettings_forMediaType(Some(&settings), video) {
                return Err(MovieError::Failed);
            }
            let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(
                video,
                Some(&settings),
            );
            input.setExpectsMediaDataInRealTime(live);
            let adaptor =
                AVAssetWriterInputPixelBufferAdaptor::assetWriterInputPixelBufferAdaptorWithAssetWriterInput_sourcePixelBufferAttributes(&input, None);
            if !writer.canAddInput(&input) {
                return Err(MovieError::Failed);
            }
            writer.addInput(&input);
            if !writer.startWriting() {
                return Err(MovieError::Failed);
            }
            writer.startSessionAtSourceTime(kCMTimeZero);
            Ok(Self {
                writer,
                input,
                adaptor,
                live,
                last: None,
            })
        }
    }

    fn append(&self, frame: &CVPixelBuffer, ms: u32, wait: bool) -> Result<bool, MovieError> {
        let started = Instant::now();
        // SAFETY: writing has started and the input is not finished.
        unsafe {
            while !self.input.isReadyForMoreMediaData() {
                if self.writer.status() != AVAssetWriterStatus::Writing
                    || started.elapsed() > PATIENCE
                {
                    return Err(MovieError::Failed);
                }
                if !wait {
                    return Ok(false);
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            if self
                .adaptor
                .appendPixelBuffer_withPresentationTime(frame, at_ms(ms))
            {
                Ok(true)
            } else {
                Err(MovieError::Failed)
            }
        }
    }

    /// A frame that is shown from `ms` on. One that does not come after the last is left out.
    pub fn push(&mut self, frame: CFRetained<CVPixelBuffer>, ms: u32) -> Result<(), MovieError> {
        let ms = match &self.last {
            None => 0,
            Some((_, last, _)) if ms <= *last => return Ok(()),
            Some(_) => ms,
        };
        let written = self.append(&frame, ms, !self.live)?;
        self.last = Some((frame, ms, written));
        Ok(())
    }

    /// Ends the file at `ms`. The screen often stands still, and then no frame comes: the last one is written once more, so
    /// it is as long as it was looked at.
    pub fn finish(self, ms: u32) -> Result<(), MovieError> {
        let Some((frame, last, written)) = &self.last else {
            self.cancel();
            return Err(MovieError::Failed);
        };
        let a_frame = 1000 / FRAMES_PER_SECOND.unsigned_abs();
        let end = ms.max(last + a_frame);
        let closing = (end - a_frame).max(last + 1);
        if closing > last + a_frame || !written {
            self.append(frame, closing, true)?;
        }
        let (done, wait) = mpsc::channel();
        let handler = RcBlock::new(move || {
            let _ = done.send(());
        });
        // SAFETY: every frame is before the end, and nothing is written after this.
        unsafe {
            self.writer.endSessionAtSourceTime(at_ms(end));
            self.input.markAsFinished();
            self.writer.finishWritingWithCompletionHandler(&handler);
        }
        let ended = wait.recv_timeout(PATIENCE).is_ok();
        // SAFETY: only reads the state.
        if ended && unsafe { self.writer.status() } == AVAssetWriterStatus::Completed {
            Ok(())
        } else {
            Err(MovieError::Failed)
        }
    }

    /// Stops, and removes what was written.
    pub fn cancel(&self) {
        // SAFETY: allowed at any time after writing has started.
        unsafe { self.writer.cancelWriting() };
    }
}

/// The first frame of a file, as a PNG.
fn first_frame(asset: &AVAsset) -> Result<Vec<u8>, MovieError> {
    // SAFETY: the asset is a readable file; no actual time is asked for.
    let image = unsafe {
        let generator = AVAssetImageGenerator::assetImageGeneratorWithAsset(asset);
        generator.setRequestedTimeToleranceBefore(kCMTimeZero);
        generator.setRequestedTimeToleranceAfter(kCMTimeZero);
        #[allow(deprecated)] // The new one only calls back.
        generator.copyCGImageAtTime_actualTime_error(kCMTimeZero, std::ptr::null_mut())
    }
    .map_err(|_| MovieError::Unreadable)?;
    picture::png_of(&image).map_err(|_| MovieError::Failed)
}

fn open(path: &Path) -> Result<Retained<AVURLAsset>, MovieError> {
    // SAFETY: a file URL and no options.
    Ok(unsafe { AVURLAsset::URLAssetWithURL_options(&*url_of(path)?, None) })
}

/// Reads a finished file, freed of when and with what it was made.
fn read(path: &Path) -> Result<Movie, MovieError> {
    let size = std::fs::metadata(path)
        .map_err(|_| MovieError::Failed)?
        .len();
    if size > MAX_BYTES as u64 {
        return Err(MovieError::TooLarge);
    }
    let mut bytes = std::fs::read(path).map_err(|_| MovieError::Failed)?;
    let known = mp4::read(&bytes).ok_or(MovieError::Unreadable)?;
    if !mp4::forget_origin(&mut bytes) {
        return Err(MovieError::Unreadable);
    }
    Ok(Movie {
        ms: known.ms,
        first: autoreleasepool(|_| first_frame(&*open(path)?))?,
        bytes,
    })
}

/// Writes the part `cut` of a file into another one.
fn write_part(source: &Path, target: &Path, cut: Cut, bits: u32) -> Result<(), MovieError> {
    let asset = open(source)?;
    // SAFETY: only reads a value; the file is on disk, so nothing is waited for.
    let length = ms_of(unsafe { asset.duration() }).ok_or(MovieError::Unreadable)?;
    let cut = cut.within(length).unwrap_or(cut);
    // SAFETY: constants, and a reader used as documented: outputs are added before reading, and buffers are only read.
    unsafe {
        let video = AVMediaTypeVideo.ok_or(MovieError::Failed)?;
        #[allow(deprecated)] // The new one only calls back; for a file on disk this is as good.
        let track = asset
            .tracksWithMediaType(video)
            .firstObject()
            .ok_or(MovieError::Unreadable)?;
        let format: &NSString = kCVPixelBufferPixelFormatTypeKey.as_ref();
        let wanted = NSDictionary::<NSString, AnyObject>::from_retained_objects(
            &[format],
            &[number(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)],
        );
        let reader = AVAssetReader::assetReaderWithAsset_error(&asset)
            .map_err(|_| MovieError::Unreadable)?;
        let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(
            &track,
            Some(&wanted),
        );
        output.setAlwaysCopiesSampleData(false);
        if !reader.canAddOutput(&output) {
            return Err(MovieError::Unreadable);
        }
        reader.addOutput(&output);
        if !reader.startReading() {
            return Err(MovieError::Unreadable);
        }
        let mut writer: Option<MovieWriter> = None;
        // What is on the screen where the cut starts may have been drawn long before.
        let mut before: Option<CFRetained<CVPixelBuffer>> = None;
        let begin = |frame: &CVPixelBuffer| {
            let side = |side: usize| u32::try_from(side).map_err(|_| MovieError::Unreadable);
            let size = (
                side(CVPixelBufferGetWidth(frame))?,
                side(CVPixelBufferGetHeight(frame))?,
            );
            MovieWriter::new(target, size, bits, false)
        };
        loop {
            let more = autoreleasepool(|_| -> Result<bool, MovieError> {
                let Some(sample) = output.copyNextSampleBuffer() else {
                    return Ok(false);
                };
                let (Some(frame), Some(ms)) = (
                    sample.image_buffer(),
                    ms_of(sample.presentation_time_stamp()),
                ) else {
                    return Ok(true);
                };
                if ms <= cut.from_ms {
                    before = Some(frame);
                    return Ok(true);
                }
                if ms >= cut.to_ms {
                    return Ok(false);
                }
                if writer.is_none() {
                    let first = before.take().unwrap_or_else(|| frame.clone());
                    writer.insert(begin(&first)?).push(first, 0)?;
                }
                if let Some(writer) = &mut writer {
                    writer.push(frame, ms - cut.from_ms)?;
                }
                Ok(true)
            })?;
            if !more {
                break;
            }
        }
        let broken = reader.status() == AVAssetReaderStatus::Failed;
        reader.cancelReading();
        let writer = match (writer, before) {
            (Some(writer), _) if broken => {
                writer.cancel();
                return Err(MovieError::Unreadable);
            }
            (Some(writer), _) => writer,
            // Nothing moved in this part.
            (None, Some(frame)) if !broken => {
                let mut writer = begin(&frame)?;
                writer.push(frame, 0)?;
                writer
            }
            _ => return Err(MovieError::Unreadable),
        };
        writer.finish(cut.ms())
    }
}

/// Writes the part `cut` of a file into `target`, and reads that. One that does not fit is tried once more with less detail.
pub fn cut(source: &Path, target: &Path, cut: Cut) -> Result<Movie, MovieError> {
    let try_with = |did_not_fit| {
        // The system does not write over a file.
        let _ = std::fs::remove_file(target);
        write_part(
            source,
            target,
            cut,
            recording::bit_rate(cut.ms(), did_not_fit),
        )?;
        read(target)
    };
    match try_with(false) {
        Err(MovieError::TooLarge) => try_with(true),
        other => other,
    }
}

/// Reads what the recorder wrote. `spare` is a path for the smaller file when it does not fit.
pub fn take_in(path: &Path, spare: &Path) -> Result<Movie, MovieError> {
    match read(path) {
        Err(MovieError::TooLarge) => cut(
            path,
            spare,
            Cut {
                from_ms: 0,
                to_ms: recording::MAX_MS,
            },
        ),
        other => other,
    }
}

#[cfg(test)]
pub mod testing {
    use objc2_core_video::{
        CVPixelBufferCreate, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow,
        CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress,
        kCVPixelFormatType_32BGRA,
    };

    use super::*;

    /// A frame of one shade of grey, or of noise that is hard to make small.
    pub fn frame(width: usize, height: usize, shade: u8, noise: bool) -> CFRetained<CVPixelBuffer> {
        let mut made = std::ptr::null_mut();
        let mut seed = u32::from(shade) + 1;
        // SAFETY: the buffer is created here, locked while it is written, and written only within its rows.
        unsafe {
            let ok = CVPixelBufferCreate(
                None,
                width,
                height,
                kCVPixelFormatType_32BGRA,
                None,
                std::ptr::NonNull::from(&mut made),
            );
            assert_eq!(ok, 0);
            let made = CFRetained::from_raw(std::ptr::NonNull::new(made).unwrap());
            CVPixelBufferLockBaseAddress(&made, CVPixelBufferLockFlags(0));
            let row = CVPixelBufferGetBytesPerRow(&made);
            let all = std::slice::from_raw_parts_mut(
                CVPixelBufferGetBaseAddress(&made).cast::<u8>(),
                row * height,
            );
            for byte in all.iter_mut() {
                *byte = shade;
                if noise {
                    seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    *byte = (seed >> 24) as u8;
                }
            }
            CVPixelBufferUnlockBaseAddress(&made, CVPixelBufferLockFlags(0));
            made
        }
    }

    pub struct TempDir(pub std::path::PathBuf);

    impl TempDir {
        pub fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("pewit-movie-{}", uuid::Uuid::now_v7()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// A recording of `ms`: grey 40 until `turns`, and grey 200 after it. No frame comes in between, as on a real screen.
    pub fn sample(turns: u32, ms: u32) -> Movie {
        let dir = TempDir::new();
        let path = dir.0.join("a.mp4");
        let mut writer = MovieWriter::new(&path, (320, 200), 500_000, false).unwrap();
        writer.push(frame(320, 200, 40, false), 0).unwrap();
        writer.push(frame(320, 200, 200, false), turns).unwrap();
        writer.finish(ms).unwrap();
        take_in(&path, &dir.0.join("b.mp4")).unwrap()
    }

    /// How light a picture is in the middle.
    pub fn shade(picture: &[u8]) -> u8 {
        let (pixels, width, height) = picture::testing::pixels(picture);
        pixels[((height / 2 * width + width / 2) * 4) as usize]
    }
}

#[cfg(test)]
mod tests {
    use super::testing::{TempDir, frame, sample, shade};
    use super::*;

    fn near(value: u32, wanted: u32) -> bool {
        value.abs_diff(wanted) <= 40
    }

    fn cut_of(movie: &Movie, from_ms: u32, to_ms: u32) -> Movie {
        let dir = TempDir::new();
        let path = dir.0.join("a.mp4");
        std::fs::write(&path, &movie.bytes).unwrap();
        cut(&path, &dir.0.join("b.mp4"), Cut { from_ms, to_ms }).unwrap()
    }

    #[test]
    fn a_still_screen_is_as_long_as_it_was_looked_at() {
        let movie = sample(2_000, 6_000);
        assert!(near(movie.ms, 6_000), "{}", movie.ms);
        assert!(shade(&movie.first) < 80);
        assert!(movie.bytes.len() < 100_000, "{}", movie.bytes.len());
    }

    #[test]
    fn nothing_says_when_or_where_it_was_made() {
        let movie = sample(1_000, 2_000);
        assert_eq!(mp4::read(&movie.bytes).map(|one| one.ms), Some(movie.ms));
        let mut again = movie.bytes.clone();
        assert!(mp4::forget_origin(&mut again));
        assert_eq!(again, movie.bytes, "nothing was left to forget");
        for word in [&b"Mac"[..], b"Apple Inc", b"com.apple.quicktime"] {
            assert!(
                !movie.bytes.windows(word.len()).any(|one| one == word),
                "{word:?}"
            );
        }
    }

    #[test]
    fn a_cut_starts_with_what_was_on_the_screen_then() {
        let movie = sample(2_000, 6_000);
        // Before the change, though no frame was written there.
        let early = cut_of(&movie, 1_000, 5_000);
        assert!(
            near(early.ms, 4_000) && shade(&early.first) < 80,
            "{}",
            early.ms
        );
        // After it, and nothing moves any more.
        let late = cut_of(&movie, 3_000, 5_500);
        assert!(
            near(late.ms, 2_500) && shade(&late.first) > 160,
            "{}",
            late.ms
        );
        // The end goes too: the later frame is not in the file.
        let start = cut_of(&movie, 0, 1_500);
        assert!(
            near(start.ms, 1_500) && shade(&start.first) < 80,
            "{}",
            start.ms
        );
        let whole = cut_of(&start, 0, start.ms);
        assert!(near(whole.ms, 1_500));
    }

    #[test]
    fn a_recording_that_does_not_fit_is_made_smaller() {
        let dir = TempDir::new();
        let path = dir.0.join("a.mp4");
        let mut writer = MovieWriter::new(&path, (1280, 800), 60_000_000, false).unwrap();
        for index in 0..90_u32 {
            let one = frame(1280, 800, index as u8, true);
            writer.push(one, index * 33).unwrap();
        }
        writer.finish(3_000).unwrap();
        assert!(std::fs::metadata(&path).unwrap().len() > MAX_BYTES as u64);
        assert_eq!(read(&path), Err(MovieError::TooLarge));
        let movie = take_in(&path, &dir.0.join("b.mp4")).unwrap();
        assert!(movie.bytes.len() <= MAX_BYTES && near(movie.ms, 3_000));
    }

    #[test]
    fn a_damaged_file_or_a_place_that_cannot_be_written_is_an_error() {
        let dir = TempDir::new();
        let (path, target) = (dir.0.join("a.mp4"), dir.0.join("b.mp4"));
        let all = Cut {
            from_ms: 0,
            to_ms: 2_000,
        };
        assert!(cut(&path, &target, all).is_err());
        let movie = sample(1_000, 2_000);
        std::fs::write(&path, &movie.bytes[..movie.bytes.len() / 2]).unwrap();
        assert!(cut(&path, &target, all).is_err());
        assert!(MovieWriter::new(&dir.0.join("none/a.mp4"), (320, 200), 500_000, false).is_err());
        // Nothing was recorded.
        let writer = MovieWriter::new(&dir.0.join("c.mp4"), (320, 200), 500_000, true).unwrap();
        assert!(writer.finish(1_000).is_err());
        assert!(!dir.0.join("c.mp4").exists());
    }
}
