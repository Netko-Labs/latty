//! Reading the terminal for marks and screens: the marks in view, jumping
//! between prompts, selecting a command's output, and the folder the shell
//! named.

use super::{Tracked, point};
use crate::ghostty::{self, ffi_generated as ffi};
use crate::protocol::Mark;
use crate::vt::{Vt, sized_free};

impl Vt {
    /// The commands' marks on rows `top..top + rows` of the screen (the view),
    /// as view rows; none while a program has the alternate screen.
    pub(crate) fn marks_in_view(&self, top: u64, rows: u64) -> Vec<Mark> {
        if self.alternate_screen() {
            return Vec::new();
        }
        let mut seen = Vec::new();
        for mark in self.marks.list.iter().rev().filter(|mark| mark.ran) {
            let Some(y) = screen_row(&mark.at) else {
                continue;
            };
            // Older marks are higher up: none of them is in view either.
            if y < top {
                break;
            }
            if y < top + rows {
                seen.push(Mark {
                    y: (y - top) as u16,
                    failed: mark.failed,
                });
            }
        }
        seen.reverse();
        seen
    }

    /// Scroll so the prompt `prompts` away from the view's top is at it (-1 is the one before).
    pub(crate) fn jump(&mut self, prompts: i32) {
        let mut how: ffi::GhosttyTerminalScrollViewport = sized_free();
        how.tag =
            ffi::GhosttyTerminalScrollViewportTag_GHOSTTY_TERMINAL_SCROLL_VIEWPORT_DELTA_PROMPT;
        how.value.delta_prompt = prompts as isize;
        // SAFETY: a live terminal and a filled tagged union.
        unsafe { ffi::ghostty_terminal_scroll_viewport(self.term, how) };
    }

    /// Select the output of the command marked on view row `y`.
    pub(crate) fn select_output(&mut self, y: u16) {
        let row = self.viewport_top() + u64::from(y);
        let output = self
            .marks
            .list
            .iter()
            .rev()
            .find(|mark| mark.ran && screen_row(&mark.at) == Some(row))
            .and_then(|mark| mark.output.as_ref())
            .and_then(|at| self.command_output(at));
        if let Some(selection) = output {
            self.set_selection(Some(&selection));
        }
    }

    /// A keyboard copy should neither scroll the view nor disturb a selection.
    pub(crate) fn copy_output(&self) -> String {
        if self.alternate_screen() {
            return String::new();
        }
        self.marks
            .list
            .iter()
            .rev()
            .find(|mark| mark.finished)
            .and_then(|mark| mark.output.as_ref())
            .and_then(|at| self.command_output(at))
            .map(|selection| self.copy_range(&selection))
            .unwrap_or_default()
    }

    fn command_output(&self, output: &Tracked) -> Option<ffi::GhosttySelection> {
        if self.alternate_screen() {
            return None;
        }
        let position = screen_position(output)?;
        let start = point(
            ffi::GhosttyPointTag_GHOSTTY_POINT_TAG_SCREEN,
            position.x,
            position.y,
        );
        let mut at = sized_free::<ffi::GhosttyGridRef>();
        let mut selection = sized_free::<ffi::GhosttySelection>();
        // SAFETY: a live terminal. Both references are consumed before the next terminal write.
        unsafe {
            if ffi::ghostty_terminal_grid_ref(self.term, start, &mut at)
                == ffi::GhosttyResult_GHOSTTY_SUCCESS
                && ffi::ghostty_terminal_select_output(self.term, &at, &mut selection)
                    == ffi::GhosttyResult_GHOSTTY_SUCCESS
            {
                return Some(selection);
            }
        }
        None
    }

    /// The view's first row, in screen coordinates.
    fn viewport_top(&self) -> u64 {
        let mut bar = ffi::GhosttyTerminalScrollbar {
            total: 0,
            offset: 0,
            len: 0,
        };
        // SAFETY: a live terminal.
        unsafe { ghostty::terminal::scrollbar(self.term, &mut bar) };
        bar.offset
    }

    pub(crate) fn alternate_screen(&self) -> bool {
        let mut screen: ffi::GhosttyTerminalScreen = 0;
        // SAFETY: a live terminal.
        unsafe { ghostty::terminal::active_screen(self.term, &mut screen) };
        screen == ffi::GhosttyTerminalScreen_GHOSTTY_TERMINAL_SCREEN_ALTERNATE
    }

    /// The folder the shell last named (OSC 7), as it sent it.
    pub(super) fn pwd(&self) -> Option<String> {
        let mut pwd = ffi::GhosttyString {
            ptr: std::ptr::null(),
            len: 0,
        };
        // SAFETY: a live terminal; the borrowed string is copied before the next terminal call.
        unsafe {
            ghostty::terminal::pwd(self.term, &mut pwd);
            if pwd.ptr.is_null() || pwd.len == 0 {
                return None;
            }
            Some(String::from_utf8_lossy(std::slice::from_raw_parts(pwd.ptr, pwd.len)).into_owned())
        }
    }
}

/// A tracked mark's row in screen coordinates (the scrollback's top is 0),
/// or None once its row has left the scrollback.
fn screen_row(at: &Tracked) -> Option<u64> {
    screen_position(at).map(|position| u64::from(position.y))
}

fn screen_position(at: &Tracked) -> Option<ffi::GhosttyPointCoordinate> {
    let mut out = ffi::GhosttyPointCoordinate { x: 0, y: 0 };
    // SAFETY: the ref is live (owned by Marks); `out` is one coordinate.
    let result = unsafe {
        ffi::ghostty_tracked_grid_ref_point(
            at.0,
            ffi::GhosttyPointTag_GHOSTTY_POINT_TAG_SCREEN,
            &mut out,
        )
    };
    (result == ffi::GhosttyResult_GHOSTTY_SUCCESS).then_some(out)
}
