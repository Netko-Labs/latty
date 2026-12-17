//! One row's cells, read from the render state and joined into runs of
//! like-styled text.

use super::rgb;
use crate::ghostty::{self, ffi_generated as ffi};
use crate::protocol::Span;
use crate::vt::{Vt, sized_free};

// The header's GHOSTTY_STYLE_FLAG_* (style.h): cast macros, which bindgen leaves out.
const BOLD: ffi::GhosttyStyleFlags = 1 << 0;
const ITALIC: ffi::GhosttyStyleFlags = 1 << 1;
const FAINT: ffi::GhosttyStyleFlags = 1 << 2;
const INVERSE: ffi::GhosttyStyleFlags = 1 << 4;
const STRIKETHROUGH: ffi::GhosttyStyleFlags = 1 << 6;
const UNDERLINE: ffi::GhosttyStyleFlags = 0x7 << ffi::GHOSTTY_STYLE_UNDERLINE_SHIFT;

impl Vt {
    /// The current row's cells as runs of like-styled text.
    ///
    /// # Safety
    /// The row iterator must be positioned on a row of the current render state.
    pub(super) unsafe fn row_spans(&mut self) -> Vec<Span> {
        let mut spans: Vec<Span> = Vec::new();
        // SAFETY: per the caller.
        unsafe {
            ghostty::row::cells(self.rows_iter, &mut self.cells);
            // The column of the cell `next` moved to, and whether the last span is a run on the grid.
            let mut column: u16 = 0;
            let mut run = false;
            while ffi::ghostty_render_state_row_cells_next(self.cells) {
                let x = column;
                column = column.saturating_add(1);
                if let Some(span) = self.cell_span(x) {
                    push_cell(&mut spans, &mut run, span);
                }
            }
        }
        spans
    }

    /// The cell the row's cells iterator is on, as a one-cell span at column
    /// `x`; None for the spacer a wide character leaves behind.
    ///
    /// # Safety
    /// The cells iterator must be positioned on a cell of the current row.
    unsafe fn cell_span(&self, x: u16) -> Option<Span> {
        let mut raw: ffi::GhosttyCell = 0;
        let mut wide: ffi::GhosttyCellWide = 0;
        let mut style: ffi::GhosttyStyle = sized_free();
        let mut ink = ffi::GhosttyColorRgb { r: 0, g: 0, b: 0 };
        let mut ground = ink;
        let mut sel = false;
        // SAFETY: per the caller.
        let (fg, bg) = unsafe {
            ghostty::cells::raw(self.cells, &mut raw);
            ghostty::cell::wide(raw, &mut wide);
            ghostty::cells::style(self.cells, &mut style);
            ghostty::cells::selected(self.cells, &mut sel);
            (
                ghostty::cells::foreground(self.cells, &mut ink).then(|| rgb(ink)),
                ghostty::cells::background(self.cells, &mut ground).then(|| rgb(ground)),
            )
        };
        if wide == ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_TAIL
            || wide == ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_HEAD
        {
            // The wide character before it covers this column.
            return None;
        }
        let has = |bits: ffi::GhosttyStyleFlags| style.flags & bits != 0;
        let (fg, bg) = if has(INVERSE) {
            (
                bg.or_else(|| Some(String::from("bg"))),
                fg.or_else(|| Some(String::from("fg"))),
            )
        } else {
            (fg, bg)
        };
        Some(Span {
            // SAFETY: per the caller.
            s: unsafe { self.cell_text() },
            x,
            w: if wide == ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_WIDE {
                2
            } else {
                1
            },
            fg,
            bg,
            b: has(BOLD),
            i: has(ITALIC),
            u: has(UNDERLINE),
            st: has(STRIKETHROUGH),
            dim: has(FAINT),
            sel,
        })
    }

    /// The character the cells iterator is on, with everything that combines
    /// with it; a space for an empty cell.
    ///
    /// # Safety
    /// As for `cell_span`.
    unsafe fn cell_text(&self) -> String {
        let mut codepoints = [0u32; 32];
        let mut buffer = ffi::GhosttyCodepointBuffer {
            ptr: codepoints.as_mut_ptr(),
            cap: codepoints.len(),
            len: 0,
        };
        // SAFETY: per the caller; the buffer is `codepoints`, alive here. One
        // that overflows still holds the first `cap` (a pile of marks nobody reads).
        unsafe { ghostty::cells::graphemes(self.cells, &mut buffer) };
        if buffer.len == 0 {
            return " ".into();
        }
        codepoints
            .iter()
            .take(buffer.len)
            .filter_map(|c| char::from_u32(*c))
            .collect()
    }
}

/// A character the monospace face draws one cell wide for sure: Latin,
/// Greek, Cyrillic, punctuation, box drawing and blocks. Anything else (CJK,
/// emoji, icon fonts, symbols from a fallback face) may be drawn wider or
/// narrower, so it gets a span of its own, pinned to its cells.
fn on_grid(c: char) -> bool {
    !c.is_control()
        && (c < '\u{0530}'
            || ('\u{2000}'..='\u{206f}').contains(&c)
            || ('\u{2500}'..='\u{259f}').contains(&c))
}

fn same_look(a: &Span, b: &Span) -> bool {
    (&a.fg, &a.bg, a.b, a.i, a.u, a.st, a.dim, a.sel)
        == (&b.fg, &b.bg, b.b, b.i, b.u, b.st, b.dim, b.sel)
}

/// Add one cell to its row's spans: it joins the last span when both are
/// runs of one-cell characters on the grid, side by side, drawn alike;
/// otherwise it starts a span. `run` says whether the last span is such a run.
pub(super) fn push_cell(spans: &mut Vec<Span>, run: &mut bool, cell: Span) {
    let mut chars = cell.s.chars();
    let plain = cell.w == 1 && chars.next().is_some_and(on_grid) && chars.next().is_none();
    match spans.last_mut() {
        Some(last) if *run && plain && last.x + last.w == cell.x && same_look(last, &cell) => {
            last.s.push_str(&cell.s);
            last.w += 1;
        }
        _ => {
            spans.push(cell);
            *run = plain;
        }
    }
}
