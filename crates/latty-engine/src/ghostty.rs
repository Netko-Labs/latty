//! libghostty-vt's C API, with a type on every read. Its `*_get` functions
//! take a kind and a `void*`, so a wrong type compiles and gives garbage;
//! here each kind is a function that only takes the type it writes. The
//! tests hold this table to the types the headers document.

#[allow(
    non_upper_case_globals,
    non_camel_case_types,
    non_snake_case,
    dead_code,
    unnecessary_transmutes,
    clippy::all,
    clippy::pedantic
)]
pub(crate) mod ffi_generated;
pub(crate) mod packed;
#[cfg(test)]
mod tests;

/// Each read answers whether libghostty-vt wrote `out`; when it didn't, `out` keeps what it held.
macro_rules! reads {
    ($($module:ident: $handle:ident, $get:ident {
        $($name:ident: $out:ty = $kind:ident;)*
    })*) => {
        $(pub(crate) mod $module {
            use super::ffi_generated::*;
            $(
                /// # Safety
                /// The handle is live and, for a row or a cell, on one of the current render state's.
                pub(crate) unsafe fn $name(handle: $handle, out: &mut $out) -> bool {
                    // SAFETY: per the caller; `out` is the type this kind writes.
                    let result = unsafe { $get(handle, $kind, (out as *mut $out).cast()) };
                    result == GhosttyResult_GHOSTTY_SUCCESS
                }
            )*
        })*
        #[cfg(test)]
        const READS: &[(&str, &str)] = &[$($((stringify!($kind), stringify!($out)),)*)*];
    };
}

reads! {
    search: GhosttySearch, ghostty_search_get {
        total: usize = GhosttySearchData_GHOSTTY_SEARCH_DATA_TOTAL_MATCHES;
        index: usize = GhosttySearchData_GHOSTTY_SEARCH_DATA_SELECTED_INDEX;
        selected: GhosttySelection = GhosttySearchData_GHOSTTY_SEARCH_DATA_SELECTED_MATCH;
    }
    terminal: GhosttyTerminal, ghostty_terminal_get {
        active_screen: GhosttyTerminalScreen = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_ACTIVE_SCREEN;
        background: GhosttyColorRgb = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_COLOR_BACKGROUND;
        cursor_at_prompt: bool = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_CURSOR_AT_PROMPT;
        cursor_x: u16 = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_CURSOR_X;
        cursor_y: u16 = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_CURSOR_Y;
        default_palette: [GhosttyColorRgb; 256] = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_COLOR_PALETTE_DEFAULT;
        foreground: GhosttyColorRgb = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_COLOR_FOREGROUND;
        mode: GhosttyTerminalModeConfig = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_MODE;
        mouse_tracking: bool = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_MOUSE_TRACKING;
        pwd: GhosttyString = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_PWD;
        scrollbar: GhosttyTerminalScrollbar = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_SCROLLBAR;
        selection: GhosttySelection = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_SELECTION;
        title: GhosttyString = GhosttyTerminalData_GHOSTTY_TERMINAL_DATA_TITLE;
    }
    render: GhosttyRenderState, ghostty_render_state_get {
        cols: u16 = GhosttyRenderStateData_GHOSTTY_RENDER_STATE_DATA_COLS;
        cursor: GhosttyRenderStateCursor = GhosttyRenderStateData_GHOSTTY_RENDER_STATE_DATA_CURSOR;
        dirty: GhosttyRenderStateDirty = GhosttyRenderStateData_GHOSTTY_RENDER_STATE_DATA_DIRTY;
        row_iterator: GhosttyRenderStateRowIterator = GhosttyRenderStateData_GHOSTTY_RENDER_STATE_DATA_ROW_ITERATOR;
        rows: u16 = GhosttyRenderStateData_GHOSTTY_RENDER_STATE_DATA_ROWS;
    }
    row: GhosttyRenderStateRowIterator, ghostty_render_state_row_get {
        raw_cells: GhosttyCellsView = GhosttyRenderStateRowData_GHOSTTY_RENDER_STATE_ROW_DATA_CELLS_RAW;
        selection: GhosttyRenderStateRowSelection = GhosttyRenderStateRowData_GHOSTTY_RENDER_STATE_ROW_DATA_SELECTION;
        cells: GhosttyRenderStateRowCells = GhosttyRenderStateRowData_GHOSTTY_RENDER_STATE_ROW_DATA_CELLS;
    }
    cells: GhosttyRenderStateRowCells, ghostty_render_state_row_cells_get {
        background: GhosttyColorRgb = GhosttyRenderStateRowCellsData_GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_BG_COLOR;
        foreground: GhosttyColorRgb = GhosttyRenderStateRowCellsData_GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_FG_COLOR;
        graphemes: GhosttyCodepointBuffer = GhosttyRenderStateRowCellsData_GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_GRAPHEMES_BUF;
        raw: GhosttyCell = GhosttyRenderStateRowCellsData_GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_RAW;
        style: GhosttyStyle = GhosttyRenderStateRowCellsData_GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_STYLE;
    }
    cell: GhosttyCell, ghostty_cell_get {
        style_id: GhosttyStyleId = GhosttyCellData_GHOSTTY_CELL_DATA_STYLE_ID;
        wide: GhosttyCellWide = GhosttyCellData_GHOSTTY_CELL_DATA_WIDE;
    }
}
