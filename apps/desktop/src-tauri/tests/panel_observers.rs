//! A panel closes without a crash while AppKit still observes it, as the Touch Bar does with the key window (KI-062).
//! A real window needs the main thread, so this test is its own program (`harness = false`). `PEWIT_OLD_CLOSE=1` closes the way that
//! crashed, to see that the test would notice.

#![allow(unsafe_code)]
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::unused_unit)]

#[path = "../src/native/panel_observers.rs"]
mod panel_observers;

use std::ffi::c_void;
use std::ptr;
use std::time::Duration;

use objc2::rc::Weak;
use objc2_app_kit::{NSBackingStoreType, NSWindowStyleMask};
use objc2_foundation::NSString;
use tauri::{Manager, WebviewUrl};
use tauri_nspanel::{ManagerExt, PanelBuilder, tauri_panel};

tauri_panel! {
    panel!(TestPanel {
        config: {
            can_become_key_window: true
        }
    })
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements.
    #[unsafe(super(NSObject))]
    #[name = "PewitTestObserver"]
    struct Observer;
);

const ROUNDS: usize = 3;
const PATH: &str = "firstResponder";

/// Starts or ends observing the window as the Touch Bar does.
fn observe(native: &NSWindow, observer: &Observer, on: bool) {
    let path = NSString::from_str(PATH);
    // SAFETY: the observer outlives its registration in every use below.
    unsafe {
        if on {
            let _: () = msg_send![native, addObserver: observer, forKeyPath: &*path, options: 0usize, context: ptr::null_mut::<c_void>()];
        } else {
            let _: () = msg_send![native, removeObserver: observer, forKeyPath: &*path];
        }
    }
}

fn observer() -> Retained<Observer> {
    // SAFETY: a plain object.
    unsafe { msg_send![Observer::class(), new] }
}

/// Opens a panel with a page, closes it as the card of a finding is closed, and stops observing after that.
fn card(app: &tauri::AppHandle, index: usize) {
    let label = format!("card-{index}");
    let panel = PanelBuilder::<_, TestPanel>::new(app, label.as_str())
        .url(WebviewUrl::External("about:blank".parse().unwrap()))
        .with_window(|window| window.visible(false))
        .build()
        .unwrap();
    panel_observers::was(
        panel
            .as_any()
            .downcast_ref::<TestPanel<tauri::Wry>>()
            .unwrap()
            .original_class,
    );
    let native: Retained<NSWindow> = panel.as_panel().retain().into_super();
    let observer = observer();
    observe(&native, &observer, true);
    panel.hide();
    if std::env::var_os("PEWIT_OLD_CLOSE").is_some() {
        panel.to_window().unwrap().destroy().unwrap();
    } else {
        app.remove_webview_panel(&label);
        panel.set_released_when_closed(false);
        app.get_webview_window(&label).unwrap().destroy().unwrap();
    }
    observe(&native, &observer, false);
}

/// A window that is really freed while it is a panel: AppKit then removes an observer of its own, from before it was one.
fn freed() {
    let mtm = MainThreadMarker::new().unwrap();
    let before = NSWindow::class();
    panel_observers::was(before);
    let gone = objc2::rc::autoreleasepool(|_| {
        // SAFETY: an ordinary borderless window, never shown; the panel class adds no storage.
        let window = unsafe {
            let window = NSWindow::initWithContentRect_styleMask_backing_defer(
                NSWindow::alloc(mtm),
                NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(80.0, 80.0)),
                NSWindowStyleMask::Borderless,
                NSBackingStoreType::Buffered,
                false,
            );
            window.setReleasedWhenClosed(false);
            objc2::ffi::object_setClass(
                Retained::as_ptr(&window).cast_mut().cast(),
                RawTestPanel::class(),
            );
            window
        };
        let observer = observer();
        observe(&window, &observer, true);
        window.close();
        observe(&window, &observer, false);
        Weak::from_retained(&window)
    });
    assert!(gone.load().is_none(), "the window is freed");
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_nspanel::init())
        .setup(|app| {
            // SAFETY: `TestPanel` is made from `NSPanel`, without storage.
            unsafe { panel_observers::teach(RawTestPanel::class()) };
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                for index in 0..ROUNDS {
                    let app = handle.clone();
                    handle
                        .run_on_main_thread(move || card(&app, index))
                        .unwrap();
                    // What AppKit and WebKit do a moment later belongs to the test.
                    std::thread::sleep(Duration::from_millis(400));
                }
                let app = handle.clone();
                handle
                    .run_on_main_thread(move || {
                        freed();
                        println!("{ROUNDS} panels closed and one freed while observed");
                        app.exit(0);
                    })
                    .unwrap();
            });
            Ok(())
        })
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    // The windows come and go; the program ends when the last round is done.
    app.run(|_, event| {
        if let tauri::RunEvent::ExitRequested {
            code: None, api, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}
