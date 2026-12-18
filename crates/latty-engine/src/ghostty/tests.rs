//! The table of reads against the headers of the libghostty-vt being linked.

use super::READS;

const HEADERS: [&str; 4] = ["search.h", "render.h", "screen.h", "terminal.h"];

fn headers() -> String {
    HEADERS
        .iter()
        .map(|name| {
            let path = format!("{}/ghostty/vt/{name}", env!("LIBGHOSTTY_VT_INCLUDE"));
            std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{path}: {error}"))
        })
        .collect()
}

/// The comment right above `kind` in the headers, on one line.
fn comment<'a>(headers: &'a str, kind: &str) -> Option<&'a str> {
    let at = headers.find(&format!("\n  {kind} ="))?;
    let before = &headers[..at];
    Some(&before[before.rfind("/**")?..])
}

fn c_type(rust: &str) -> String {
    match rust {
        "usize" => "size_t".into(),
        "u16" => "uint16_t".into(),
        "[GhosttyColorRgb; 256]" => "GhosttyColorRgb[256]".into(),
        other => other.into(),
    }
}

#[test]
fn every_read_takes_the_type_its_header_documents() {
    let headers = headers();
    for (constant, rust) in READS {
        let kind = &constant[constant.find("_GHOSTTY_").unwrap() + 1..];
        let comment =
            comment(&headers, kind).unwrap_or_else(|| panic!("{kind} is not in a header"));
        let c = c_type(rust);
        assert!(
            comment.contains(&format!("type: {c} *"))
                || comment.contains(&format!("({c})"))
                || comment.contains(&format!(": {c}*")),
            "{kind} is read as {c}, but its header says: {comment}"
        );
    }
}
