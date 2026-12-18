//! Selection: a press, drag, double or triple click on the grid picks
//! text (through libghostty-vt's selection API), and copy formats it. A
//! plain click selects nothing: a drag that never leaves the cell it began
//! in is no selection.

use std::ffi::c_void;

use crate::ghostty::{self, ffi_generated as ffi};
use crate::protocol::Phase;
use crate::vt::{Vt, sized, sized_free};

/// Where a drag selection started: the grid's place, and the viewport cell
/// the press was on.
#[derive(Clone, Copy)]
pub(crate) struct Anchor {
    at: ffi::GhosttyGridRef,
    cell: (u16, u16),
}

/// Whether the pointer, pressed on cell `from`, is now on another cell, so
/// there is something to select.
fn drags(from: (u16, u16), to: (u16, u16)) -> bool {
    from != to
}

impl Vt {
    fn grid_ref(&self, x: u16, y: u16) -> Option<ffi::GhosttyGridRef> {
        let mut point: ffi::GhosttyPoint = sized_free();
        point.tag = ffi::GhosttyPointTag_GHOSTTY_POINT_TAG_VIEWPORT;
        point.value.coordinate = ffi::GhosttyPointCoordinate { x, y: y.into() };
        let mut out = sized_free::<ffi::GhosttyGridRef>();
        // SAFETY: a live terminal; `out` is one grid ref.
        let result = unsafe { ffi::ghostty_terminal_grid_ref(self.term, point, &mut out) };
        (result == ffi::GhosttyResult_GHOSTTY_SUCCESS).then_some(out)
    }

    pub(crate) fn set_selection(&mut self, selection: Option<&ffi::GhosttySelection>) {
        self.search_selected = false;
        let value = selection.map_or(std::ptr::null(), |s| {
            s as *const ffi::GhosttySelection as *const c_void
        });
        // SAFETY: a live terminal; null clears the selection.
        unsafe {
            ffi::ghostty_terminal_set(
                self.term,
                ffi::GhosttyTerminalOption_GHOSTTY_TERMINAL_OPT_SELECTION,
                value,
            )
        };
    }

    /// The pointer on the grid: a press starts a selection (two clicks pick a
    /// word, three a line), a drag to another cell extends it.
    pub(crate) fn select(&mut self, phase: Phase, x: u16, y: u16, clicks: u8) {
        let Some(at) = self.grid_ref(x, y) else {
            return;
        };
        let mut selection = sized_free::<ffi::GhosttySelection>();
        match (phase, clicks) {
            (Phase::Down, 2) => {
                let mut options = sized!(ffi::GhosttyTerminalSelectWordOptions);
                options.ref_ = at;
                // SAFETY: live terminal; options filled; out is one selection.
                if unsafe { ffi::ghostty_terminal_select_word(self.term, &options, &mut selection) }
                    == ffi::GhosttyResult_GHOSTTY_SUCCESS
                {
                    self.set_selection(Some(&selection));
                }
                self.anchor = None;
            }
            (Phase::Down, n) if n >= 3 => {
                let mut options = sized!(ffi::GhosttyTerminalSelectLineOptions);
                options.ref_ = at;
                // SAFETY: as above.
                if unsafe { ffi::ghostty_terminal_select_line(self.term, &options, &mut selection) }
                    == ffi::GhosttyResult_GHOSTTY_SUCCESS
                {
                    self.set_selection(Some(&selection));
                }
                self.anchor = None;
            }
            (Phase::Down, _) => {
                self.anchor = Some(Anchor { at, cell: (x, y) });
                self.set_selection(None);
            }
            (Phase::Move, _) | (Phase::Up, _) => {
                if let Some(anchor) = self.anchor {
                    if drags(anchor.cell, (x, y)) {
                        selection.start = anchor.at;
                        selection.end = at;
                        self.set_selection(Some(&selection));
                    } else {
                        self.set_selection(None);
                    }
                }
                if phase == Phase::Up {
                    self.anchor = None;
                }
            }
        }
    }

    pub(crate) fn select_all(&mut self) {
        let mut selection = sized_free::<ffi::GhosttySelection>();
        // SAFETY: live terminal; out is one selection.
        if unsafe { ffi::ghostty_terminal_select_all(self.term, &mut selection) }
            == ffi::GhosttyResult_GHOSTTY_SUCCESS
        {
            self.set_selection(Some(&selection));
        }
    }

    /// The selected text, plain, trailing spaces trimmed.
    pub(crate) fn copy(&self) -> String {
        let mut selection = sized_free::<ffi::GhosttySelection>();
        // SAFETY: this terminal is live, and the selection is read before any further write.
        if !unsafe { ghostty::terminal::selection(self.term, &mut selection) } {
            return String::new();
        }
        self.copy_range(&selection)
    }

    pub(crate) fn copy_range(&self, selection: &ffi::GhosttySelection) -> String {
        let mut formatter: ffi::GhosttyFormatter = std::ptr::null_mut();
        let unwrap = true;
        let mut ptr: *mut u8 = std::ptr::null_mut();
        let mut len = 0usize;
        // SAFETY: live terminal; the formatter and the buffer it allocates are freed below.
        unsafe {
            if ffi::ghostty_formatter_terminal_new(std::ptr::null(), &mut formatter, self.term)
                != ffi::GhosttyResult_GHOSTTY_SUCCESS
            {
                return String::new();
            }
            ffi::ghostty_formatter_set(
                formatter,
                ffi::GhosttyFormatterOption_GHOSTTY_FORMATTER_OPT_UNWRAP,
                (&unwrap as *const bool).cast(),
            );
            ffi::ghostty_formatter_set(
                formatter,
                ffi::GhosttyFormatterOption_GHOSTTY_FORMATTER_OPT_SELECTION,
                std::ptr::from_ref(selection).cast(),
            );
            let result = ffi::ghostty_formatter_format_alloc(
                formatter,
                std::ptr::null(),
                &mut ptr,
                &mut len,
            );
            ffi::ghostty_formatter_free(formatter);
            if result != ffi::GhosttyResult_GHOSTTY_SUCCESS || ptr.is_null() {
                return String::new();
            }
            let text = String::from_utf8_lossy(std::slice::from_raw_parts(ptr, len)).into_owned();
            ffi::ghostty_free(std::ptr::null(), ptr, len);
            text
        }
    }
}

#[cfg(test)]
mod tests {
    use super::drags;

    #[test]
    fn a_click_selects_nothing_and_a_drag_to_another_cell_does() {
        assert!(!drags((61, 19), (61, 19)));
        assert!(drags((61, 19), (62, 19)));
        assert!(drags((61, 19), (61, 18)));
    }
}
