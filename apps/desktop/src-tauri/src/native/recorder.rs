//! Records a part of one display into a file with ScreenCaptureKit (D-204, D-214). No sound, and nothing else is asked for
//! than Screen Recording.
//!
//! macOS sends a frame only when something changed. The file starts with the first one, and `MovieWriter` lets the last one
//! stay until the end. Everything here blocks, so run it off the main thread.

#![allow(unsafe_code)] // ScreenCaptureKit is Objective-C.

use std::path::Path;
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use block2::RcBlock;
use dispatch2::{DispatchQueue, DispatchRetained};
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, DefinedClass, define_class, msg_send, sel};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_media::{CMSampleBuffer, CMTime};
use objc2_core_video::kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange;
use objc2_foundation::{NSArray, NSError, NSObject};
use objc2_screen_capture_kit::{
    SCContentFilter, SCRunningApplication, SCShareableContent, SCStream, SCStreamConfiguration,
    SCStreamDelegate, SCStreamOutput, SCStreamOutputType, SCWindow,
};

use super::capture::CaptureError;
use super::movie::MovieWriter;
use crate::domain::findings::recording::area::Area;
use crate::domain::findings::recording::{self, FRAMES_PER_SECOND, MAX_MS};

/// How long macOS may take to begin. It may ask the person something first.
const PATIENCE: Duration = Duration::from_secs(30);
/// How long it may take to end; what is there is kept in any case.
const STOP_PATIENCE: Duration = Duration::from_secs(3);
/// `SCStreamErrorUserDeclined`.
const DECLINED: isize = -3801;

/// Something of ScreenCaptureKit on its way to another thread.
struct Sent<T>(T);

// SAFETY: these objects are made by the framework on a thread of its own and handed over whole; one thread at a time uses them.
unsafe impl<T> Send for Sent<T> {}

/// What the frames go into.
struct Film {
    writer: Option<MovieWriter>,
    /// When the first frame came: with its time on the clock of the frames, and on ours.
    first: Option<(f64, Instant)>,
    /// How long it is once it was stopped: what comes later was not meant to be in it.
    until: u32,
    /// It could not be written; nothing more is tried.
    failed: bool,
}

struct Shared {
    film: Mutex<Film>,
    ended: Box<dyn Fn() + Send + Sync>,
}

impl Shared {
    fn film(&self) -> MutexGuard<'_, Film> {
        self.film.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn take(&self, sample: &CMSampleBuffer) {
        // SAFETY: the buffer is valid for the call; one without a picture says that nothing changed.
        let (frame, at) = unsafe {
            let Some(frame) = sample.image_buffer() else {
                return;
            };
            (frame, sample.presentation_time_stamp().seconds())
        };
        let mut film = self.film();
        if film.failed || !at.is_finite() {
            return;
        }
        let (first, _) = *film.first.get_or_insert_with(|| (at, Instant::now()));
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let ms = ((at - first) * 1000.0).max(0.0) as u32;
        if ms > film.until {
            return;
        }
        let written = film.writer.as_mut().map(|writer| writer.push(frame, ms));
        if matches!(written, Some(Err(_))) {
            film.failed = true;
            drop(film);
            (self.ended)();
        }
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class has no Drop.
    #[unsafe(super(NSObject))]
    #[name = "PewitRecorderOutput"]
    #[ivars = Arc<Shared>]
    struct Output;

    unsafe impl NSObjectProtocol for Output {}

    unsafe impl SCStreamOutput for Output {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        fn frame(&self, _stream: &SCStream, sample: &CMSampleBuffer, kind: SCStreamOutputType) {
            if kind == SCStreamOutputType::Screen {
                self.ivars().take(sample);
            }
        }
    }

    unsafe impl SCStreamDelegate for Output {
        /// The display is gone, or the person stopped it in the menu bar of macOS: what is there is kept.
        #[unsafe(method(stream:didStopWithError:))]
        fn stopped(&self, _stream: &SCStream, _error: &NSError) {
            (self.ivars().ended)();
        }
    }
);

impl Output {
    fn new(shared: Arc<Shared>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(shared);
        // SAFETY: the superclass' `init` is NSObject's.
        unsafe { msg_send![super(this), init] }
    }
}

fn error_of(error: *mut NSError) -> Option<CaptureError> {
    // SAFETY: macOS passes a valid error or null.
    let error = unsafe { error.as_ref() }?;
    Some(if error.code() == DECLINED {
        CaptureError::PermissionDenied
    } else {
        eprintln!("the screen could not be recorded: {}", error.code());
        CaptureError::CaptureFailed
    })
}

/// What macOS says can be recorded.
fn content() -> Result<Retained<SCShareableContent>, CaptureError> {
    let (send, heard) = mpsc::channel();
    let answer = RcBlock::new(move |found: *mut SCShareableContent, error: *mut NSError| {
        // SAFETY: macOS passes a valid object or null.
        let found = unsafe { Retained::retain(found) };
        let _ = send.send(match found {
            Some(found) => Ok(Sent(found)),
            None => Err(error_of(error).unwrap_or(CaptureError::CaptureFailed)),
        });
    });
    // SAFETY: the block takes what the function hands it. Windows that are not on the screen are asked for too: the notch
    // may show itself while recording.
    unsafe {
        SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(
            false, false, &answer,
        );
    }
    heard
        .recv_timeout(PATIENCE)
        .map_err(|_| CaptureError::CaptureFailed)?
        .map(|Sent(found)| found)
}

type Done = (
    RcBlock<dyn Fn(*mut NSError)>,
    Receiver<Option<CaptureError>>,
);

fn done() -> Done {
    let (send, heard) = mpsc::channel();
    let block = RcBlock::new(move |error: *mut NSError| {
        let _ = send.send(error_of(error));
    });
    (block, heard)
}

/// A recording that is running.
pub struct Recorder {
    stream: Retained<SCStream>,
    /// The stream does not keep these.
    _output: Retained<Output>,
    _queue: DispatchRetained<DispatchQueue>,
    shared: Arc<Shared>,
}

// SAFETY: SCStream may be used from any thread; the output is only kept, and what it shares has a lock.
unsafe impl Send for Recorder {}

impl Recorder {
    /// Starts to record `area` of the display into a new file. Pewit is not in it, but for its windows `ours`. `ended` is called when it
    /// cannot go on; [`Self::stop`] still has to be called.
    pub fn start(
        display: u32,
        area: Area,
        ours: &[u32],
        path: &Path,
        ended: impl Fn() + Send + Sync + 'static,
    ) -> Result<Self, CaptureError> {
        autoreleasepool(|_| {
            let content = content()?;
            // SAFETY: only reads what macOS found, and sets up a stream as documented before it starts.
            unsafe {
                let screen = content
                    .displays()
                    .iter()
                    .find(|one| one.displayID() == display)
                    .ok_or(CaptureError::CaptureFailed)?;
                // The whole app, so that a window it opens later is not in it either.
                let me = i32::try_from(std::process::id()).unwrap_or_default();
                let pewit: Vec<Retained<SCRunningApplication>> = content
                    .applications()
                    .iter()
                    .filter(|app| app.processID() == me)
                    .collect();
                let ours: Vec<Retained<SCWindow>> = content
                    .windows()
                    .iter()
                    .filter(|window| ours.contains(&window.windowID()))
                    .collect();
                let filter =
                    SCContentFilter::initWithDisplay_excludingApplications_exceptingWindows(
                        SCContentFilter::alloc(),
                        &screen,
                        &NSArray::from_retained_slice(&pewit),
                        &NSArray::from_retained_slice(&ours),
                    );
                let scale = f64::from(filter.pointPixelScale()).max(1.0);
                let (width, height) = recording::size(area.width * scale, area.height * scale);

                let config = SCStreamConfiguration::new();
                config.setSourceRect(CGRect::new(
                    CGPoint::new(area.x, area.y),
                    CGSize::new(area.width, area.height),
                ));
                config.setWidth(width as usize);
                config.setHeight(height as usize);
                config.setMinimumFrameInterval(CMTime::new(1, FRAMES_PER_SECOND));
                config.setPixelFormat(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange);
                config.setQueueDepth(8);
                config.setShowsCursor(true);
                config.setCapturesAudio(false);
                // Since macOS 15.
                if config.respondsToSelector(sel!(setShowMouseClicks:)) {
                    config.setShowMouseClicks(true);
                }

                let writer = MovieWriter::new(
                    path,
                    (width, height),
                    recording::bit_rate(MAX_MS, false),
                    true,
                )
                .map_err(|_| CaptureError::CaptureFailed)?;
                let shared = Arc::new(Shared {
                    film: Mutex::new(Film {
                        writer: Some(writer),
                        first: None,
                        until: MAX_MS - 1,
                        failed: false,
                    }),
                    ended: Box::new(ended),
                });
                let output = Output::new(Arc::clone(&shared));
                let stream = SCStream::initWithFilter_configuration_delegate(
                    SCStream::alloc(),
                    &filter,
                    &config,
                    Some(ProtocolObject::from_ref(&*output)),
                );
                let queue = DispatchQueue::new("app.pewit.recorder", None);
                let recorder = Self {
                    stream,
                    _output: output,
                    _queue: queue,
                    shared,
                };
                recorder
                    .stream
                    .addStreamOutput_type_sampleHandlerQueue_error(
                        ProtocolObject::from_ref(&*recorder._output),
                        SCStreamOutputType::Screen,
                        Some(&recorder._queue),
                    )
                    .map_err(|_| CaptureError::CaptureFailed)?;
                let (block, heard) = done();
                recorder
                    .stream
                    .startCaptureWithCompletionHandler(Some(&block));
                match heard.recv_timeout(PATIENCE) {
                    Ok(None) => Ok(recorder),
                    Ok(Some(error)) => {
                        recorder.discard();
                        Err(error)
                    }
                    Err(_) => {
                        recorder.discard();
                        Err(CaptureError::CaptureFailed)
                    }
                }
            }
        })
    }

    /// Ends the stream and gives back what was written, and how long that is at `at`. A stream that ended by itself says so
    /// with an error; no matter.
    fn end(&self, at: Instant) -> (Option<MovieWriter>, u32, bool) {
        let ms = {
            let mut film = self.shared.film();
            // Without a frame yet, the first one that comes is all there is.
            let since = film.first.map_or(at, |(_, started)| started);
            let ms = u32::try_from(at.saturating_duration_since(since).as_millis())
                .unwrap_or(MAX_MS)
                .min(MAX_MS);
            film.until = film.until.min(ms);
            ms
        };
        let (block, heard) = done();
        // SAFETY: allowed at any time after the start was asked for.
        unsafe { self.stream.stopCaptureWithCompletionHandler(Some(&block)) };
        let _ = heard.recv_timeout(STOP_PATIENCE);
        let mut film = self.shared.film();
        (film.writer.take(), ms, film.failed)
    }

    /// Stops, with a whole file at the path it was started with. `at` is when the person wanted that.
    pub fn stop(self, at: Instant) -> Result<(), CaptureError> {
        let (writer, ms, failed) = self.end(at);
        let Some(writer) = writer else {
            return Err(CaptureError::CaptureFailed);
        };
        if failed {
            writer.cancel();
            return Err(CaptureError::CaptureFailed);
        }
        writer.finish(ms).map_err(|_| CaptureError::CaptureFailed)
    }

    /// Stops, and nothing stays.
    pub fn discard(self) {
        if let (Some(writer), ..) = self.end(Instant::now()) {
            writer.cancel();
        }
    }
}

#[cfg(test)]
mod tests {
    use objc2::ClassType;

    use super::*;

    #[test]
    fn the_class_registers_with_valid_method_signatures() {
        let _ = Output::class();
    }

    /// `cargo test --lib records_the_screen -- --ignored --nocapture`: needs Screen Recording for the terminal.
    #[test]
    #[ignore = "records the screen for two seconds"]
    fn records_the_screen() {
        use objc2_core_graphics::CGMainDisplayID;

        let dir = crate::native::movie::testing::TempDir::new();
        let path = dir.0.join("a.mp4");
        let area = Area {
            x: 0.0,
            y: 40.0,
            width: 800.0,
            height: 500.0,
        };
        let recorder = Recorder::start(CGMainDisplayID(), area, &[], &path, || {}).unwrap();
        std::thread::sleep(Duration::from_secs(2));
        let asked = Instant::now();
        recorder.stop(asked).unwrap();
        println!("stop took {:?}", asked.elapsed());
        let movie = crate::native::movie::take_in(&path, &dir.0.join("b.mp4")).unwrap();
        println!("{} ms, {} KB", movie.ms, movie.bytes.len() / 1024);
        assert!(movie.ms.abs_diff(2_000) < 500);
    }
}
