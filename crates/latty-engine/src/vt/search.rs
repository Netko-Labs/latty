//! Search lives with the terminal, so the app never needs a scrollback copy.
//! libghostty tracks the results across PTY writes and scrolls to a selection.

use super::Vt;
use crate::ghostty::{self, ffi_generated as ffi};
use std::ptr;

const OK: ffi::GhosttyResult = ffi::GhosttyResult_GHOSTTY_SUCCESS;

pub(super) struct Search(ffi::GhosttySearch);

impl Drop for Search {
    fn drop(&mut self) {
        // SAFETY: this handle was created once, and is dropped before the terminal.
        unsafe { ffi::ghostty_search_free(self.0) };
    }
}

impl Vt {
    /// Return a one-based match number, newest first. Empty submits release
    /// the tracked search but leave any subsequent manual selection in place.
    pub(crate) fn find(&mut self, needle: &str, previous: bool) -> (usize, usize) {
        if self.search_selected {
            self.set_selection(None);
        }
        if needle.is_empty() || needle.len() > 1024 {
            self.search = None;
            return (0, 0);
        }

        if self.search.is_none() {
            let mut handle = ptr::null_mut();
            // SAFETY: a live terminal and room for one search handle, owned on success.
            if unsafe { ffi::ghostty_search_new(ptr::null(), &mut handle, self.term) } != OK {
                return (0, 0);
            }
            self.search = Some(Search(handle));
        }
        let Some(Search(handle)) = self.search.as_ref() else {
            return (0, 0);
        };
        let handle = *handle;
        let text = ffi::GhosttyString {
            ptr: needle.as_ptr(),
            len: needle.len(),
        };
        let mut count = 0;
        let mut index = 0;
        // SAFETY: all-zero is valid for an empty, untracked grid selection.
        let mut selected = unsafe { std::mem::zeroed::<ffi::GhosttySelection>() };
        // SAFETY: Vt has exclusive terminal access. set copies the string.
        // The untracked range is installed before any further terminal writes.
        unsafe {
            if ffi::ghostty_search_set(
                handle,
                ffi::GhosttySearchOption_GHOSTTY_SEARCH_OPT_NEEDLE,
                ptr::from_ref(&text).cast(),
            ) != OK
                || ffi::ghostty_search_run(handle) != OK
            {
                return (0, 0);
            }
            let result = if previous {
                ffi::ghostty_search_select_prev(handle)
            } else {
                ffi::ghostty_search_select_next(handle)
            };
            if result != OK
                || !ghostty::search::total(handle, &mut count)
                || !ghostty::search::index(handle, &mut index)
                || !ghostty::search::selected(handle, &mut selected)
            {
                return (0, 0);
            }
        }
        self.set_selection(Some(&selected));
        self.search_selected = true;
        (index + 1, count)
    }
}

#[cfg(test)]
mod tests {
    use super::Vt;

    #[test]
    fn history_wraps_in_both_directions_and_preserves_original_case() {
        let mut vt = Vt::new(30, 3, -1).unwrap();
        vt.feed("old ANSWER\r\n\r\n\r\n\r\n\r\nnew Answer".as_bytes());
        assert_eq!(vt.find("answer", false), (1, 2));
        assert_eq!(vt.copy(), "Answer");
        assert_eq!(vt.find("answer", false), (2, 2));
        assert_eq!(vt.copy(), "ANSWER");
        assert_eq!(vt.find("answer", false), (1, 2));
        assert_eq!(vt.find("answer", true), (2, 2));
        assert_eq!(vt.find("nothing here", false), (0, 0));
        assert!(vt.copy().is_empty());
    }

    #[test]
    fn a_new_search_sees_new_output_and_close_respects_manual_selection() {
        let mut vt = Vt::new(30, 6, -1).unwrap();
        vt.feed("東京".as_bytes());
        assert_eq!(vt.find("東京", false), (1, 1));
        vt.feed("\r\n東京".as_bytes());
        assert_eq!(vt.find("東京", false).1, 2);
        assert_eq!(vt.find("", false), (0, 0));
        assert!(!vt.has_selection());
        assert_eq!(vt.find("東京", false).1, 2);
        vt.select_all();
        let before = vt.copy();
        vt.find("", false);
        assert_eq!(vt.copy(), before);
        assert_eq!(vt.find(&"a".repeat(1025), false), (0, 0));
    }
}
