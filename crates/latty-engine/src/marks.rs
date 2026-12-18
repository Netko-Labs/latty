//! What the shell integration says (integration/):
//! the folder (OSC 7) and each command's steps (OSC 133: the prompt, the
//! input, the output, the end and how it ended). libghostty-vt parses them
//! and calls back; this keeps a mark on each command's prompt row (tracked,
//! so it moves with the scrollback), tells the app what happened, and puts
//! the marks in view in each frame. The app jumps between prompts, and a
//! press on a mark selects that command's output.

mod pieces;
mod view;

use std::collections::VecDeque;

use crate::ghostty::{self, ffi_generated as ffi};
use crate::integration;
use crate::protocol::Output;
use crate::vt::{Vt, sized_free};

pub(crate) use pieces::pieces;

/// A step of a command, as libghostty-vt reported it (only valid between
/// the callback and the next `drain`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Step {
    /// A primary prompt started (continuation and right prompts are not commands).
    Prompt,
    Input,
    Output(String),
    End(Option<i32>),
}

/// How many commands keep their mark; older ones lose it.
const KEPT: usize = 2000;

/// A command's prompt row, tracked through the scrollback.
pub(crate) struct CommandMark {
    at: Tracked,
    /// OSC 133 C can be rows below a long command, and may move after reflow.
    output: Option<Tracked>,
    /// The command ran (an Enter on an empty prompt starts none).
    ran: bool,
    failed: bool,
    finished: bool,
}

#[derive(Default)]
pub(crate) struct Marks {
    list: VecDeque<CommandMark>,
}

struct Tracked(ffi::GhosttyTrackedGridRef);

impl Drop for Tracked {
    fn drop(&mut self) {
        // SAFETY: created by track(), owned by this value and freed once.
        unsafe { ffi::ghostty_tracked_grid_ref_free(self.0) };
    }
}

fn point(tag: ffi::GhosttyPointTag, x: u16, y: u32) -> ffi::GhosttyPoint {
    let mut point: ffi::GhosttyPoint = sized_free();
    point.tag = tag;
    point.value.coordinate = ffi::GhosttyPointCoordinate { x, y };
    point
}

impl Vt {
    /// What the shell said in the last piece of output, now that the
    /// terminal has drawn it: marks move to where the cursor is, and the app
    /// hears of the folder and the command's steps (`outbox`).
    pub(crate) fn after_piece(&mut self) {
        if self.hooks.pwd_changed.replace(false)
            && let Some(uri) = self.pwd()
        {
            // An empty OSC 7 clears it; there is nothing to say then.
            if let Some((path, host)) = integration::folder(&uri) {
                self.outbox.push(Output::Cwd { path, host });
            }
        }
        self.outbox.append(&mut self.hooks.activity.borrow_mut());
        let steps: Vec<Step> = self.hooks.steps.borrow_mut().drain(..).collect();
        for step in steps {
            self.take_step(step);
        }
    }

    fn take_step(&mut self, step: Step) {
        match step {
            Step::Prompt => {
                self.mark_cursor_row(true);
                self.outbox.push(Output::Prompt);
            }
            // The command is typed where the prompt ends (a prompt can take two rows).
            Step::Input => self.mark_cursor_row(false),
            Step::Output(command) => {
                let output = self.track(self.cursor_point());
                if let Some(mark) = self.marks.list.back_mut() {
                    mark.ran = true;
                    mark.finished = false;
                    mark.output = output;
                }
                self.outbox.push(Output::Command { command });
            }
            Step::End(code) => {
                if let Some(mark) = self.marks.list.back_mut().filter(|mark| mark.ran) {
                    mark.finished = true;
                    mark.failed = code.is_some_and(|code| code != 0);
                }
                self.outbox.push(Output::Done { code });
            }
        }
    }

    fn track(&self, at: ffi::GhosttyPoint) -> Option<Tracked> {
        let mut tracked = std::ptr::null_mut();
        // SAFETY: the terminal is live. A successful allocation is owned by Tracked.
        let made = unsafe { ffi::ghostty_terminal_grid_ref_track(self.term, at, &mut tracked) };
        if made == ffi::GhosttyResult_GHOSTTY_SUCCESS && !tracked.is_null() {
            Some(Tracked(tracked))
        } else {
            None
        }
    }

    fn cursor_point(&self) -> ffi::GhosttyPoint {
        let (mut x, mut y) = (0, 0);
        // SAFETY: both coordinates are read from the same live terminal.
        unsafe {
            ghostty::terminal::cursor_x(self.term, &mut x);
            ghostty::terminal::cursor_y(self.term, &mut y);
        }
        point(
            ffi::GhosttyPointTag_GHOSTTY_POINT_TAG_ACTIVE,
            x,
            u32::from(y),
        )
    }

    /// The last mark moves to the cursor's row while its command hasn't run;
    /// a new prompt after a command that ran gets a mark of its own.
    fn mark_cursor_row(&mut self, new_prompt: bool) {
        let mut y: u16 = 0;
        // SAFETY: a live terminal.
        unsafe { ghostty::terminal::cursor_y(self.term, &mut y) };
        let at = point(ffi::GhosttyPointTag_GHOSTTY_POINT_TAG_ACTIVE, 0, y.into());
        if let Some(last) = self.marks.list.back().filter(|mark| !mark.ran) {
            // SAFETY: the ref is ours and was made by this terminal.
            unsafe { ffi::ghostty_tracked_grid_ref_set(last.at.0, self.term, at) };
            return;
        }
        if !new_prompt {
            return;
        }
        let Some(tracked) = self.track(at) else {
            return;
        };
        self.marks.list.push_back(CommandMark {
            at: tracked,
            output: None,
            ran: false,
            failed: false,
            finished: false,
        });
        while self.marks.list.len() > KEPT {
            self.marks.list.pop_front();
        }
    }
}

#[cfg(test)]
mod tests;
