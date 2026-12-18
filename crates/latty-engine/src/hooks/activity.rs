//! Copy only during the synchronous callback. The app owns record lifetimes
//! and decides which session, if any, needs the user's attention.

use super::{Hooks, text_of};
use crate::ghostty::ffi_generated as ffi;
use crate::protocol::{Kind, Output, Progress, Report, Status};
use std::ffi::c_void;

fn percent(n: i8) -> Option<u8> {
    u8::try_from(n).ok().filter(|&n| n <= 100)
}

pub(super) unsafe extern "C" fn program(
    _term: ffi::GhosttyTerminal,
    user: *mut c_void,
    value: *const ffi::GhosttyTerminalProgramStatus,
) {
    // SAFETY: install's userdata outlives the terminal. The report and its
    // strings live for this callback. libghostty has validated the OSC.
    unsafe {
        let (Some(hooks), Some(v)) = (user.cast::<Hooks>().as_ref(), value.as_ref()) else {
            return;
        };
        let state = match v.state {
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_IDLE => Status::Idle,
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_WORKING => Status::Working,
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_BLOCKED => Status::Blocked,
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_DONE => Status::Done,
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_ERROR => Status::Error,
            ffi::GhosttyProgramStatusState_GHOSTTY_PROGRAM_STATUS_STATE_CLEAR => Status::Clear,
            _ => return,
        };
        let kind = match v.kind {
            ffi::GhosttyProgramStatusKind_GHOSTTY_PROGRAM_STATUS_KIND_PERMISSION => {
                Some(Kind::Permission)
            }
            ffi::GhosttyProgramStatusKind_GHOSTTY_PROGRAM_STATUS_KIND_AUTH => Some(Kind::Auth),
            ffi::GhosttyProgramStatusKind_GHOSTTY_PROGRAM_STATUS_KIND_QUESTION => {
                Some(Kind::Question)
            }
            _ => None,
        };
        hooks.note(Output::Status(Report {
            id: text_of(&v.id),
            state,
            kind,
            percent: percent(v.progress),
            app: text_of(&v.app),
            title: text_of(&v.title),
            message: text_of(&v.message),
        }));
    }
}

pub(super) unsafe extern "C" fn progress(
    _term: ffi::GhosttyTerminal,
    user: *mut c_void,
    value: *const ffi::GhosttyTerminalProgressReport,
) {
    // SAFETY: install's userdata and this report are valid throughout the call.
    let (Some(hooks), Some(v)) = (unsafe { user.cast::<Hooks>().as_ref() }, unsafe {
        value.as_ref()
    }) else {
        return;
    };
    let state = match v.state {
        ffi::GhosttyTerminalProgressState_GHOSTTY_TERMINAL_PROGRESS_STATE_REMOVE => Progress::Clear,
        ffi::GhosttyTerminalProgressState_GHOSTTY_TERMINAL_PROGRESS_STATE_SET
        | ffi::GhosttyTerminalProgressState_GHOSTTY_TERMINAL_PROGRESS_STATE_INDETERMINATE => {
            Progress::Working
        }
        ffi::GhosttyTerminalProgressState_GHOSTTY_TERMINAL_PROGRESS_STATE_PAUSE => Progress::Paused,
        ffi::GhosttyTerminalProgressState_GHOSTTY_TERMINAL_PROGRESS_STATE_ERROR => Progress::Error,
        _ => return,
    };
    hooks.note(Output::Progress {
        state,
        percent: percent(v.progress),
    });
}

pub(super) unsafe extern "C" fn notice(
    _term: ffi::GhosttyTerminal,
    user: *mut c_void,
    value: *const ffi::GhosttyTerminalDesktopNotification,
) {
    // SAFETY: userdata and both borrowed strings are live throughout the call.
    unsafe {
        let (Some(hooks), Some(v)) = (user.cast::<Hooks>().as_ref(), value.as_ref()) else {
            return;
        };
        // No system notification, escape processing, links or action buttons.
        hooks.note(Output::Notice {
            title: text_of(&v.title).chars().take(128).collect(),
            body: text_of(&v.body).chars().take(512).collect(),
        });
    }
}

impl Hooks {
    fn note(&self, message: Output) {
        if let Ok(mut activity) = self.activity.try_borrow_mut() {
            activity.push(message);
        }
    }
}
