use super::*;

#[test]
fn manifest_for_this_build_and_incompatible_descriptors() {
    assert!(Layout::linked().is_some());
    // SAFETY: the linked manifest is valid for the life of this process.
    let bytes = unsafe { CStr::from_ptr(ffi::ghostty_type_json()).to_bytes() };
    let manifest: Value = serde_json::from_slice(bytes).unwrap();
    for (path, invalid) in [
        ("/schema", Value::from(0)),
        ("/types/GhosttyCell/bits/content/lsb", Value::from(63)),
        ("/types/GhosttyCell/bits/style_id/width", Value::from(65)),
        ("/types/GhosttyCell/bits/wide/type", Value::from("bool")),
        (
            "/types/GhosttyCell/bits/content/arms/CODEPOINT/bits/codepoint/lsb",
            Value::from(44),
        ),
        ("/types/GhosttyCellWide/values/WIDE", Value::from(8)),
    ] {
        let mut changed = manifest.clone();
        *changed.pointer_mut(path).unwrap() = invalid;
        assert!(Layout::parse(&serde_json::to_vec(&changed).unwrap()).is_none());
    }
    let mut changed = manifest;
    changed["types"]["GhosttyCell"]["bits"]["wide"]["lsb"] =
        changed["types"]["GhosttyCell"]["bits"]["style_id"]["lsb"].clone();
    assert!(Layout::parse(&serde_json::to_vec(&changed).unwrap()).is_none());
}
