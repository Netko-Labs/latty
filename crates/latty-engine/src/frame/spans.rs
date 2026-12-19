//! One row's cells, read from the render state and joined into runs of
//! like-styled text.

use crate::ghostty::{self, ffi_generated as ffi};
use crate::protocol::{Color, Span};
use crate::vt::{Vt, sized, sized_free};
use smol_str::{SmolStr, SmolStrBuilder};

// The header's GHOSTTY_STYLE_FLAG_* (style.h): cast macros, which bindgen leaves out.
const BOLD: ffi::GhosttyStyleFlags = 1 << 0;
const ITALIC: ffi::GhosttyStyleFlags = 1 << 1;
const FAINT: ffi::GhosttyStyleFlags = 1 << 2;
const INVERSE: ffi::GhosttyStyleFlags = 1 << 4;
const STRIKETHROUGH: ffi::GhosttyStyleFlags = 1 << 6;
const UNDERLINE: ffi::GhosttyStyleFlags = 0x7 << ffi::GHOSTTY_STYLE_UNDERLINE_SHIFT;

type Rgb = [u8; 3];

/// Compare the compact style while walking cells. Only a new span needs a string.
#[derive(Default, Clone, Copy, PartialEq)]
pub(super) struct Look {
    pub(super) flags: ffi::GhosttyStyleFlags,
    pub(super) fg: Option<Rgb>,
    pub(super) bg: Option<Rgb>,
    pub(super) selected: bool,
}

impl Look {
    fn span(self, x: u16, w: u16, text: SmolStr) -> Span {
        let has = |flag| self.flags & flag != 0;
        let (fg, bg) = (self.fg.map(Color::Rgb), self.bg.map(Color::Rgb));
        let (fg, bg) = if has(INVERSE) {
            (bg.or(Some(Color::Ground)), fg.or(Some(Color::Ink)))
        } else {
            (fg, bg)
        };
        let underline = match ((self.flags & UNDERLINE) >> ffi::GHOSTTY_STYLE_UNDERLINE_SHIFT)
            as ffi::GhosttySgrUnderline
        {
            ffi::GhosttySgrUnderline_GHOSTTY_SGR_UNDERLINE_DOUBLE => Some("double"),
            ffi::GhosttySgrUnderline_GHOSTTY_SGR_UNDERLINE_CURLY => Some("curly"),
            ffi::GhosttySgrUnderline_GHOSTTY_SGR_UNDERLINE_DOTTED => Some("dotted"),
            ffi::GhosttySgrUnderline_GHOSTTY_SGR_UNDERLINE_DASHED => Some("dashed"),
            _ => None,
        };
        Span {
            s: text,
            x,
            w,
            fg,
            bg,
            b: has(BOLD),
            i: has(ITALIC),
            u: has(UNDERLINE),
            underline,
            st: has(STRIKETHROUGH),
            dim: has(FAINT),
            sel: self.selected,
        }
    }
}

// Most styled spans are only a few bytes. Build them inline and move
// the finished run to the frame when the next style starts.
struct Run {
    x: u16,
    width: u16,
    look: Look,
    text: SmolStrBuilder,
}

#[derive(Default)]
pub(super) struct Row {
    spans: Vec<Span>,
    run: Option<Run>,
}

impl Row {
    fn flush(&mut self) {
        if let Some(run) = self.run.take() {
            self.spans
                .push(run.look.span(run.x, run.width, run.text.finish()));
        }
    }

    pub(super) fn finish(mut self) -> Vec<Span> {
        self.flush();
        self.spans
    }

    pub(super) fn push(&mut self, x: u16, w: u16, look: Look, codepoints: &[u32]) {
        let letter = match codepoints {
            [] => Some(' '),
            [c] => char::from_u32(*c),
            _ => None,
        };
        if let Some(c) = letter.filter(|&c| w == 1 && on_grid(c)) {
            if let Some(run) = &mut self.run
                && run.look == look
                && run.x.checked_add(run.width) == Some(x)
            {
                run.text.push(c);
                run.width += 1;
                return;
            }
            self.flush();
            let mut text = SmolStrBuilder::new();
            text.push(c);
            self.run = Some(Run {
                x,
                width: 1,
                look,
                text,
            });
        } else {
            self.flush();
            let text = match letter {
                Some(c) => SmolStr::new(c.encode_utf8(&mut [0; 4])),
                None => codepoints
                    .iter()
                    .filter_map(|&c| char::from_u32(c))
                    .collect(),
            };
            self.spans.push(look.span(x, w, text));
        }
    }
}

impl Vt {
    /// # Safety
    /// The row iterator must be on a row of the current render state.
    pub(super) unsafe fn row_spans(&mut self) -> Vec<Span> {
        // SAFETY: the render state stays fixed until both paths finish.
        unsafe { self.simple_row().unwrap_or_else(|| self.iterator_row()) }
    }

    /// Bulk scalar cells. A grapheme or an erased cell with its own colour
    /// needs the library's extra data, so read that row with the iterator.
    ///
    /// # Safety
    /// The row iterator must be on a row of the current render state.
    unsafe fn simple_row(&mut self) -> Option<Vec<Span>> {
        let mut row = Row::default();
        let mut selection = sized!(ffi::GhosttyRenderStateRowSelection);
        // A style ID identifies one style only on the current page. Use
        // a few slots per row. A collision simply asks for the style again.
        let mut styles = [None; 16];
        // SAFETY: column selection only moves the cells cursor. It never
        // replaces the render state backing the borrowed row.
        unsafe {
            let cells = ghostty::packed::cells(&self.rows_iter)?;
            if !ghostty::row::cells(self.rows_iter, &mut self.cells) {
                return None;
            }
            let selected = ghostty::row::selection(self.rows_iter, &mut selection);
            for (x, cell) in cells {
                let point = cell.point?;
                let slot = &mut styles[usize::from(cell.style) % 16];
                let mut look = match *slot {
                    Some((key, look)) if key == cell.style => look,
                    _ => {
                        if ffi::ghostty_render_state_row_cells_select(self.cells, x)
                            != ffi::GhosttyResult_GHOSTTY_SUCCESS
                        {
                            return None;
                        }
                        let look = self.cell_look();
                        *slot = Some((cell.style, look));
                        look
                    }
                };
                look.selected = selected && x >= selection.start_x && x <= selection.end_x;
                row.push(
                    x,
                    cell.width,
                    look,
                    if point == 0 {
                        &[]
                    } else {
                        std::slice::from_ref(&point)
                    },
                );
            }
        }
        Some(row.finish())
    }

    /// # Safety
    /// The row iterator must be on a row of the current render state.
    unsafe fn iterator_row(&mut self) -> Vec<Span> {
        let mut row = Row::default();
        let mut selection = sized!(ffi::GhosttyRenderStateRowSelection);
        let mut column = 0u16;
        // Reuse storage for the common case. Longer clusters get a second read.
        let mut points = [0u32; 32];
        let mut extra = Vec::new();
        let mut previous = None;
        // SAFETY: the iterator and cells belong to this Vt. Selection, style
        // and grapheme reads finish before advancing the row or render state.
        unsafe {
            ghostty::row::cells(self.rows_iter, &mut self.cells);
            let selected = ghostty::row::selection(self.rows_iter, &mut selection);
            while ffi::ghostty_render_state_row_cells_next(self.cells) {
                let x = column;
                column = column.saturating_add(1);
                let mut raw = 0;
                let mut wide = 0;
                ghostty::cells::raw(self.cells, &mut raw);
                ghostty::cell::wide(raw, &mut wide);
                let w = match wide {
                    ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_TAIL
                    | ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_HEAD => continue,
                    ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_WIDE => 2,
                    _ => 1,
                };
                let mut buf = ffi::GhosttyCodepointBuffer {
                    ptr: points.as_mut_ptr(),
                    cap: points.len(),
                    len: 0,
                };
                ghostty::cells::graphemes(self.cells, &mut buf);
                // Only a cell with text gets its whole look from the style.
                // An empty cell can carry a background in its content instead.
                // Style IDs are local to a page. Never reuse one across rows.
                let mut id = 0;
                let mut look = if buf.len > 0 && ghostty::cell::style_id(raw, &mut id) {
                    match previous {
                        Some((key, look)) if key == id => look,
                        _ => {
                            let look = self.cell_look();
                            previous = Some((id, look));
                            look
                        }
                    }
                } else {
                    self.cell_look()
                };
                look.selected = selected && x >= selection.start_x && x <= selection.end_x;
                if buf.len > points.len() {
                    extra.resize(buf.len, 0);
                    buf.ptr = extra.as_mut_ptr();
                    buf.cap = extra.len();
                    ghostty::cells::graphemes(self.cells, &mut buf);
                    row.push(x, w, look, &extra[..buf.len.min(extra.len())]);
                } else {
                    row.push(x, w, look, &points[..buf.len]);
                }
            }
        }
        row.finish()
    }

    /// # Safety
    /// The cells iterator is on a cell of the current render state.
    unsafe fn cell_look(&self) -> Look {
        let mut style: ffi::GhosttyStyle = sized_free();
        let mut fg = ffi::GhosttyColorRgb { r: 0, g: 0, b: 0 };
        let mut bg = fg;
        // SAFETY: each getter reads from this cell into its typed output.
        unsafe {
            ghostty::cells::style(self.cells, &mut style);
            Look {
                flags: style.flags & (BOLD | ITALIC | FAINT | INVERSE | STRIKETHROUGH | UNDERLINE),
                fg: ghostty::cells::foreground(self.cells, &mut fg).then_some([fg.r, fg.g, fg.b]),
                bg: ghostty::cells::background(self.cells, &mut bg).then_some([bg.r, bg.g, bg.b]),
                selected: false,
            }
        }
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

#[cfg(test)]
mod comparison;
