//! Exercise both readers on the same render snapshot.
use super::*;
use crate::protocol::Phase;

fn compare(vt: &mut Vt, expected: bool) -> Vec<Span> {
    // SAFETY: this test holds the VT exclusively and calls each reader
    // before advancing the row or updating the render state again.
    unsafe {
        ffi::ghostty_render_state_update(vt.render, vt.term);
        assert!(ghostty::render::row_iterator(vt.render, &mut vt.rows_iter));
        assert!(ffi::ghostty_render_state_row_iterator_next(vt.rows_iter));
        let fast = vt.simple_row();
        let classic = vt.iterator_row();
        assert_eq!(fast.is_some(), expected);
        if let Some(fast) = fast {
            assert_eq!(fast, classic);
        }
        assert_eq!(vt.row_spans(), classic);
        classic
    }
}

#[test]
fn scalar_rows_match_including_colour_collisions_selection_and_resize() {
    let mut vt = Vt::new(200, 3, -1).unwrap();
    // Revisit colours after enough intervening styles to evict old entries.
    for i in (0..27).chain(0..27) {
        vt.feed(format!("\x1b[38;5;{i}mx界").as_bytes());
    }
    let spans = compare(&mut vt, true);
    assert_eq!(spans.iter().filter(|s| s.s == "界" && s.w == 2).count(), 54);
    assert_eq!(spans[0].fg, spans[54].fg);
    assert_ne!(spans[0].fg, spans[2].fg);
    assert!(
        spans
            .iter()
            .filter(|s| s.fg.is_some())
            .all(|s| !s.s.is_heap_allocated())
    );
    vt.select(Phase::Down, 1, 0, 1);
    vt.select(Phase::Move, 26, 0, 1);
    assert!(compare(&mut vt, true).iter().any(|s| s.sel));
    vt.resize(47, 3, 8, 18);
    compare(&mut vt, true);
}

#[test]
fn colour_only_cells_and_graphemes_read_the_extra_data() {
    let mut vt = Vt::new(50, 2, -1).unwrap();
    vt.feed(b"hello\x1b[48;2;3;4;5m\x1b[3X");
    compare(&mut vt, false);
    let cluster = format!("a{}", "\u{301}".repeat(40));
    vt.feed(format!("\x1b[H\x1b[0m\x1b[2K{cluster}").as_bytes());
    assert_eq!(compare(&mut vt, false)[0].s, cluster);
}

#[test]
fn long_rows_and_inline_text_have_the_same_json() {
    let mut vt = Vt::new(140, 2, -1).unwrap();
    let text = "x".repeat(140);
    vt.feed(text.as_bytes());
    let spans = compare(&mut vt, true);
    assert_eq!(spans.len(), 1);
    assert_eq!(serde_json::to_value(&spans[0]).unwrap()["s"], text);
}
