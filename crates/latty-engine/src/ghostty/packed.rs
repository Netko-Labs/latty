//! Decode the linked library's own description of a cell (screen.h).
//! Offsets are build-specific. Unsupported layouts use the typed getters.

use super::{ffi_generated as ffi, row};
use serde::Deserialize;
use serde_json::Value;
use std::{ffi::CStr, sync::OnceLock};

#[derive(Deserialize)]
struct Manifest {
    schema: u32,
    types: Types,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Types {
    ghostty_cell: Value,
    ghostty_cell_content_tag: Value,
    ghostty_cell_wide: Value,
    ghostty_style_id: Value,
}

#[derive(Clone, Copy)]
struct Field {
    lsb: u32,
    mask: u64,
}

impl Field {
    fn read(field: &Value, kind: &str, width: u32, limit: u32) -> Option<Self> {
        let lsb = u32::try_from(field["lsb"].as_u64()?).ok()?;
        (field["type"] == kind && field["width"] == width && lsb.checked_add(width)? <= limit)
            .then_some(Self {
                lsb,
                mask: (1_u64 << width) - 1,
            })
    }

    fn get(self, cell: u64) -> u32 {
        ((cell >> self.lsb) & self.mask) as u32
    }
}

struct Layout {
    content: Field,
    point: Field,
    wide: Field,
    style: Field,
}

impl Layout {
    fn parse(bytes: &[u8]) -> Option<Self> {
        let Manifest { schema, types } = serde_json::from_slice(bytes).ok()?;
        let cell = &types.ghostty_cell;
        let bits = &cell["bits"];
        let payload = &bits["content"];
        let point = &payload["arms"]["CODEPOINT"];
        let wide = &types.ghostty_cell_wide["values"];
        if schema != 1
            || cell["kind"] != "packed"
            || cell["underlying"] != "u64"
            || cell["size"] != size_of::<ffi::GhosttyCell>()
            || types.ghostty_style_id["type"] != "u16"
            || payload["kind"] != "union"
            || payload["tag"] != "content_tag"
            || point["kind"] != "packed"
            || point["width"] != payload["width"]
            || types.ghostty_cell_content_tag["values"]["CODEPOINT"]
                != ffi::GhosttyCellContentTag_GHOSTTY_CELL_CONTENT_CODEPOINT
            || wide["NARROW"] != ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_NARROW
            || wide["WIDE"] != ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_WIDE
            || wide["SPACER_HEAD"] != ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_HEAD
            || wide["SPACER_TAIL"] != ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_SPACER_TAIL
        {
            return None;
        }
        let content = Field::read(&bits["content_tag"], "GhosttyCellContentTag", 2, 64)?;
        let wide = Field::read(&bits["wide"], "GhosttyCellWide", 2, 64)?;
        let style = Field::read(&bits["style_id"], "GhosttyStyleId", 16, 64)?;
        // A union arm counts from the payload's low bit, not the cell's.
        let width = u32::try_from(payload["width"].as_u64()?).ok()?;
        let base = u32::try_from(payload["lsb"].as_u64()?).ok()?;
        if base.checked_add(width)? > 64 || width >= 64 {
            return None;
        }
        let mut point = Field::read(&point["bits"]["codepoint"], "u21", 21, width)?;
        point.lsb += base;
        let mut occupied = ((1u64 << width) - 1) << base;
        for field in [content, wide, style] {
            let mask = field.mask << field.lsb;
            if mask & occupied != 0 {
                return None;
            }
            occupied |= mask;
        }
        Some(Self {
            content,
            point,
            wide,
            style,
        })
    }

    fn linked() -> Option<Self> {
        // SAFETY: types.h guarantees a process-lifetime, NUL-terminated manifest.
        let bytes = unsafe {
            let ptr = ffi::ghostty_type_json();
            if ptr.is_null() {
                return None;
            }
            CStr::from_ptr(ptr).to_bytes()
        };
        Self::parse(bytes)
    }
}

pub(crate) struct Cell {
    pub width: u16,
    pub style: ffi::GhosttyStyleId,
    /// Zero is an empty codepoint cell. Other arms need the library's
    /// grapheme or background lookup at this column.
    pub point: Option<u32>,
}

/// # Safety
/// The iterator must have a current row. Keep its render state alive and
/// unchanged throughout iteration. Selecting a column for a style is fine.
pub(crate) unsafe fn cells(
    iter: &ffi::GhosttyRenderStateRowIterator,
) -> Option<impl Iterator<Item = (u16, Cell)> + '_> {
    static LAYOUT: OnceLock<Option<Layout>> = OnceLock::new();
    let layout = LAYOUT.get_or_init(Layout::linked).as_ref()?;
    let mut view = ffi::GhosttyCellsView {
        ptr: std::ptr::null(),
        len: 0,
    };
    // SAFETY: the caller holds the render state until iteration finishes.
    // render.h supplies len consecutive cells, one per column. Bound the
    // byte length before making the slice, even on a 32-bit target.
    let values = unsafe {
        if !row::raw_cells(*iter, &mut view)
            || view.ptr.is_null()
            || !view.ptr.is_aligned()
            || view.len == 0
            || view.len > u16::MAX as usize
        {
            return None;
        }
        std::slice::from_raw_parts(view.ptr, view.len)
    };
    Some(values.iter().enumerate().filter_map(move |(x, &raw)| {
        let width = match layout.wide.get(raw) {
            ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_NARROW => 1,
            ffi::GhosttyCellWide_GHOSTTY_CELL_WIDE_WIDE => 2,
            _ => return None, // leading or trailing spacer
        };
        let point = (layout.content.get(raw)
            == ffi::GhosttyCellContentTag_GHOSTTY_CELL_CONTENT_CODEPOINT)
            .then(|| layout.point.get(raw));
        Some((
            x as u16,
            Cell {
                width,
                style: layout.style.get(raw) as u16,
                point,
            },
        ))
    }))
}

#[cfg(test)]
mod tests;
