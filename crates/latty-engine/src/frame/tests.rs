//! Cells joining into spans.

use super::spans::{Look, Row};
use crate::protocol::Span;

fn cell(s: &str, x: u16, w: u16) -> Span {
    Span {
        s: s.into(),
        x,
        w,
        ..Span::default()
    }
}

fn row(cells: Vec<Span>) -> Vec<Span> {
    let mut row = Row::default();
    for each in cells {
        let look = Look {
            flags: u16::from(each.b),
            ..Look::default()
        };
        let letters = each.s.chars().map(u32::from).collect::<Vec<_>>();
        row.push(each.x, each.w, look, &letters);
    }
    row.finish()
}

#[test]
fn plain_cells_run_together_and_wide_ones_stand_alone() {
    let spans = row(vec![
        cell("l", 0, 1),
        cell("s", 1, 1),
        cell("界", 2, 2),
        cell("─", 4, 1),
        cell("─", 5, 1),
        cell("🙂", 6, 2),
        cell("a", 8, 1),
    ]);
    let shape: Vec<(&str, u16, u16)> = spans.iter().map(|s| (s.s.as_str(), s.x, s.w)).collect();
    assert_eq!(
        shape,
        vec![
            ("ls", 0, 2),
            ("界", 2, 2),
            ("──", 4, 2),
            ("🙂", 6, 2),
            ("a", 8, 1)
        ]
    );
}

#[test]
fn icons_and_gaps_break_runs() {
    let spans = row(vec![
        cell("a", 0, 1),
        cell("\u{e0b0}", 1, 1),
        cell("b", 2, 1),
        // Column 3 was a spacer, skipped.
        cell("c", 4, 1),
    ]);
    let shape: Vec<(&str, u16)> = spans.iter().map(|s| (s.s.as_str(), s.x)).collect();
    assert_eq!(shape, vec![("a", 0), ("\u{e0b0}", 1), ("b", 2), ("c", 4)]);
}

#[test]
fn a_new_look_starts_a_span() {
    let mut bold = cell("b", 1, 1);
    bold.b = true;
    let spans = row(vec![cell("a", 0, 1), bold]);
    assert_eq!(spans.len(), 2);
}

#[test]
fn key_at_bottom_has_no_frame_until_the_program_echoes() {
    let mut vt = crate::vt::Vt::new(93, 23, -1).unwrap();
    for mode in [b"".as_slice(), b"\x1b[?1049h"] {
        vt.feed(mode);
        vt.frame(true);
        vt.key("a", Some("a"), false, false, false, false, false);
        assert!(vt.frame(false).is_none());
        vt.feed(b"a");
        assert!(vt.frame(false).is_some());
    }
}

#[test]
fn tty_colours_keep_exact_rgb_and_inverse_defaults() {
    let mut vt = crate::vt::Vt::new(45, 2, -1).unwrap();
    vt.feed(b"\x1b[38;2;1;171;255;48;2;255;0;9mred\x1b[7mrev\x1b[0;7minverse\x1b[0mplain");
    let frame = vt.frame(true).unwrap();
    let row = serde_json::to_value(&frame.lines[0].spans).unwrap();
    assert_eq!(row[0]["fg"], "#01abff");
    assert_eq!(row[0]["bg"], "#ff0009");
    assert_eq!(row[1]["s"], "rev");
    assert_eq!(row[1]["fg"], "#ff0009");
    assert_eq!(row[1]["bg"], "#01abff");
    assert_eq!(row[2]["fg"], "bg");
    assert_eq!(row[2]["bg"], "fg");
    assert!(row[3].get("fg").is_none());
    assert!(row[3].get("bg").is_none());
}

#[test]
fn erased_cells_can_have_their_own_background_between_default_letters() {
    let mut vt = crate::vt::Vt::new(15, 2, -1).unwrap();
    vt.feed(b"abc\x1b[48;2;23;34;56m\x1b[3X\x1b[3C\x1b[0mxyz");
    let frame = vt.frame(true).unwrap();
    let row = serde_json::to_value(&frame.lines[0].spans).unwrap();
    assert_eq!(row[0]["s"], "abc");
    assert_eq!(row[1]["s"], "   ");
    assert_eq!(row[1]["bg"], "#172238");
    assert_eq!(row[2]["x"], 6);
    assert!(row[2].get("bg").is_none());
}

#[test]
fn a_palette_change_refreshes_the_same_style_id() {
    let mut vt = crate::vt::Vt::new(15, 2, -1).unwrap();
    vt.feed(b"\x1b[31mfirst");
    let before = vt.frame(true).unwrap().lines[0].spans[0].fg;
    vt.feed(b"\x1b]4;1;rgb:ff/ee/ab\x07");
    let after = vt.frame(true).unwrap().lines[0].spans[0].fg;
    assert_ne!(before, after);
    assert_eq!(after, Some(crate::protocol::Color::Rgb([255, 238, 171])));
}
