//! Cutting the shell's output where an OSC sequence ends.

/// Yield through each BEL or ST (ESC backslash). The common case is a single
/// borrowed slice. Quoting a backslash in normal text is not an OSC boundary.
pub(crate) fn pieces(bytes: &[u8], esc_before: bool) -> impl Iterator<Item = &[u8]> {
    let mut start = 0;
    memchr::memchr2_iter(0x07, b'\\', bytes)
        .filter(move |&at| {
            bytes[at] == 0x07
                || if at == 0 {
                    esc_before
                } else {
                    bytes[at - 1] == 0x1b
                }
        })
        .map(|at| at + 1)
        .chain(std::iter::once(bytes.len()))
        .filter_map(move |end| {
            let part = &bytes[start..end];
            start = end;
            (!part.is_empty()).then_some(part)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_split_preserves_the_stream_and_stops_only_at_terminators() {
        let stream = b"\x07\x07one\\two\x1b\\\x1b]\x1b\\tail\x07";
        for split in 0..=stream.len() {
            let (left, right) = stream.split_at(split);
            let mut seen = Vec::new();
            for chunk in pieces(left, false).chain(pieces(right, left.last() == Some(&0x1b))) {
                assert!(!chunk.is_empty());
                seen.extend_from_slice(chunk);
                assert!(
                    seen.len() == split || seen.ends_with(b"\x07") || seen.ends_with(b"\x1b\\")
                );
            }
            assert_eq!(seen, stream);
        }
    }
}
