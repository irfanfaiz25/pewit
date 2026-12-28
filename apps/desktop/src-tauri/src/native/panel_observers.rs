//! Closing a panel without the crash of KI-062.
//!
//! `tauri-nspanel` turns a window of Tauri into a panel by changing the class of the object. An observer (KVO) belongs to the
//! class the object had when it was added, and Foundation throws when it is removed while the class is another. A card of a
//! finding has both kinds: WebKit and AppKit observe the window before it is a panel, and the Touch Bar observes the
//! panel while it is the key window, and stops a moment after it closed. So neither class is right for closing: a Mac
//! with a Touch Bar crashed with the class changed back (`to_window`), and every Mac would with it left alone.
//!
//! Here the panel stays a panel until it is freed, and remembers which observers were added to it as one. Any other is removed
//! with the class of before, for just that call.

#![allow(unsafe_code)] // The Objective-C runtime.

use std::ffi::{c_char, c_void};
use std::ptr;
use std::sync::atomic::{AtomicPtr, Ordering};

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{ffi, msg_send, sel};
use objc2_app_kit::NSPanel;
use objc2_foundation::{NSMutableArray, NSString};

/// The class the windows had before they became panels: the same for all, since Tauri makes them all.
static ORIGINAL: AtomicPtr<AnyClass> = AtomicPtr::new(ptr::null_mut());

/// Its address is the key of the list a panel carries. The list goes away with the panel.
static LIST: u8 = 0;

type Remembered = NSMutableArray<NSString>;

/// The observers that were added to this panel as a panel.
///
/// # Safety
/// `this` is a live object, on the main thread, where windows are used.
unsafe fn remembered(this: *mut AnyObject) -> Option<Retained<Remembered>> {
    let key = (&raw const LIST).cast::<c_void>();
    // SAFETY: only this module uses the key, always with a list of this type.
    unsafe {
        let found = ffi::objc_getAssociatedObject(this, key)
            .cast_mut()
            .cast::<Remembered>();
        if let Some(list) = Retained::retain(found) {
            return Some(list);
        }
        let list = Remembered::new();
        ffi::objc_setAssociatedObject(
            this,
            key,
            Retained::as_ptr(&list).cast_mut().cast(),
            ffi::OBJC_ASSOCIATION_RETAIN_NONATOMIC,
        );
        Some(list)
    }
}

/// One registration. The observer is only named by its address and never used.
fn entry(observer: *mut AnyObject, path: *mut NSString) -> Retained<NSString> {
    // SAFETY: a key path is a string or nil.
    let path = unsafe { path.as_ref() }.map(ToString::to_string);
    NSString::from_str(&format!("{observer:p} {}", path.unwrap_or_default()))
}

unsafe extern "C-unwind" fn add_observer(
    this: *mut AnyObject,
    _: Sel,
    observer: *mut AnyObject,
    path: *mut NSString,
    options: usize,
    context: *mut c_void,
) {
    // SAFETY: the arguments go on as they came, to the class above.
    unsafe {
        if let Some(list) = remembered(this) {
            list.addObject(&entry(observer, path));
        }
        let _: () = msg_send![
            super(this, <NSPanel as objc2::ClassType>::class()),
            addObserver: observer,
            forKeyPath: path,
            options: options,
            context: context
        ];
    }
}

/// The form with a context ends here too.
unsafe extern "C-unwind" fn remove_observer(
    this: *mut AnyObject,
    _: Sel,
    observer: *mut AnyObject,
    path: *mut NSString,
) {
    let original = ORIGINAL.load(Ordering::Acquire);
    // SAFETY: the arguments go on as they came. The object was made as an instance of `original`, and the panel class adds no
    // storage, so it may be one for the length of a call.
    unsafe {
        let own = remembered(this).and_then(|list| {
            let entry = entry(observer, path);
            let at = (0..list.count()).find(|index| list.objectAtIndex(*index) == entry)?;
            list.removeObjectAtIndex(at);
            Some(())
        });
        if own.is_some() || original.is_null() {
            let _: () = msg_send![
                super(this, <NSPanel as objc2::ClassType>::class()),
                removeObserver: observer,
                forKeyPath: path
            ];
            return;
        }
        let panel = ffi::object_setClass(this, original);
        let _: () = msg_send![this, removeObserver: observer, forKeyPath: path];
        ffi::object_setClass(this, panel);
    }
}

/// Teaches a class of panels to remember. Call it before the first panel of the class is made; again does nothing new.
///
/// # Safety
/// `class` is a direct subclass of `NSPanel` without storage of its own, and does not observe by itself.
pub unsafe fn teach(class: &AnyClass) {
    let class = ptr::from_ref(class).cast_mut();
    let add = add_observer as *const c_void;
    let remove = remove_observer as *const c_void;
    let add_types: *const c_char = c"v@:@@Q^v".as_ptr();
    let remove_types: *const c_char = c"v@:@@".as_ptr();
    // SAFETY: the functions have the signatures the types say, and an `Imp` is a pointer to any such function. A method that is
    // there already is left alone.
    unsafe {
        let add: Imp = std::mem::transmute::<*const c_void, Imp>(add);
        let remove: Imp = std::mem::transmute::<*const c_void, Imp>(remove);
        ffi::class_addMethod(
            class,
            sel!(addObserver:forKeyPath:options:context:),
            add,
            add_types,
        );
        ffi::class_addMethod(
            class,
            sel!(removeObserver:forKeyPath:),
            remove,
            remove_types,
        );
    }
}

/// Says which class the windows had before; known once a panel was made.
pub fn was(original: *const AnyClass) {
    if !original.is_null() {
        ORIGINAL.store(original.cast_mut(), Ordering::Release);
    }
}
