//! The wheel against a pipe standing in for the PTY.

use super::Vt;

/// What the terminal wrote to its PTY, through a pipe standing in for one.
fn written(feed: &[u8], scroll: f64) -> Vec<u8> {
    captured(|vt| {
        vt.feed(feed);
        vt.scroll(scroll);
    })
}

fn captured(send: impl FnOnce(&mut Vt)) -> Vec<u8> {
    let mut ends = [0; 2];
    // SAFETY: a fresh pipe; both ends are closed below.
    assert_eq!(unsafe { libc::pipe(ends.as_mut_ptr()) }, 0);
    let mut vt = Vt::new(20, 5, ends[1]).expect("a terminal");
    send(&mut vt);
    drop(vt);
    // SAFETY: our own pipe's ends.
    unsafe { libc::close(ends[1]) };
    let mut out = vec![0u8; 256];
    // SAFETY: reading into our own buffer from our own pipe.
    let n = unsafe { libc::read(ends[0], out.as_mut_ptr().cast(), out.len()) };
    // SAFETY: as above.
    unsafe { libc::close(ends[0]) };
    out.truncate(n.max(0) as usize);
    out
}

#[test]
fn the_wheel_is_arrows_for_a_full_screen_program_without_the_mouse() {
    assert_eq!(written(b"\x1b[?1049h", 2.0), b"\x1b[A\x1b[A");
    assert_eq!(written(b"\x1b[?1049h", -1.0), b"\x1b[B");
    // In the shell's own screen the wheel scrolls the view and writes nothing.
    assert!(written(b"", 2.0).is_empty());
    // A program that asked for the mouse gets no arrows.
    assert!(written(b"\x1b[?1049h\x1b[?1000h", 2.0).is_empty());
}

#[test]
fn a_frame_carries_the_text_and_looks_the_program_wrote() {
    let mut vt = Vt::new(20, 2, -1).unwrap();
    vt.feed("ab\x1b[1;31mred\x1b[0m 日👩‍💻\x1b[4mu".as_bytes());
    let frame = vt.frame(true).unwrap();
    let spans = &frame.lines[0].spans;
    let text: String = spans.iter().map(|span| span.s.as_str()).collect();
    assert!(text.starts_with("abred 日👩‍💻u"), "{text:?}");
    let red = spans.iter().find(|span| span.s == "red").unwrap();
    assert!(red.b && red.fg.is_some() && !red.u);
    assert!(spans.iter().any(|span| span.u && span.s == "u"));
}

#[test]
fn program_status_probes_receive_only_the_capabilities() {
    let reply = written(
        b"\x1b]7501;state=working:app=example\x1b\\\x1b]7501;?\x1b\\",
        0.,
    );
    assert_eq!(
        reply,
        b"\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\"
    );
}

#[test]
fn grid_clusters_are_whole_by_default_and_after_a_reset() {
    let mut vt = Vt::new(40, 3, -1).unwrap();
    for prefix in ["", "\x1b[?2027l\x1bc"] {
        vt.feed(format!("{prefix}👩‍💻🇨🇴👨‍👩‍👧‍👦x\x1b[4:3mu").as_bytes());
        let frame = vt.frame(true).unwrap();
        let spans = &frame.lines[0].spans;
        for (index, text) in ["👩‍💻", "🇨🇴", "👨‍👩‍👧‍👦"].iter().enumerate()
        {
            assert_eq!(spans[index].s, *text);
            assert_eq!(spans[index].w, 2);
        }
        assert_eq!(spans[3].x, 6);
        assert_eq!(spans[4].underline, Some("curly"));
    }
}

#[test]
fn a_selection_only_affects_its_own_columns_and_combining_marks_are_not_truncated() {
    use crate::protocol::Phase;
    let mut vt = Vt::new(40, 3, -1).unwrap();
    let cluster = format!("a{}", "\u{301}".repeat(40));
    vt.feed(format!("abcde {cluster}").as_bytes());
    vt.select(Phase::Down, 1, 0, 1);
    vt.select(Phase::Move, 3, 0, 1);
    let frame = vt.frame(true).unwrap();
    let spans = &frame.lines[0].spans;
    assert!(spans.iter().any(|s| s.s == "bcd" && s.sel));
    assert!(spans.iter().any(|s| s.s == cluster && !s.sel));
}

#[test]
fn focus_is_only_reported_while_requested() {
    assert_eq!(
        captured(|vt| {
            vt.focus(true);
            vt.feed(b"\x1b[?1004h");
            vt.focus(false);
            vt.focus(true);
            vt.feed(b"\x1b[?1004l");
            vt.focus(false);
        }),
        b"\x1b[O\x1b[I"
    );
}

#[test]
fn tracking_changes_and_sgr_mouse_events_do_not_leak_back_to_the_shell() {
    use crate::protocol::{MouseInput, MousePhase::*};
    let event = |phase, x, lines| MouseInput {
        phase,
        x,
        y: 25.,
        ctrl: false,
        alt: false,
        lines,
    };
    let bytes = captured(|vt| {
        vt.resize(20, 5, 8, 18);
        vt.frame(true);
        vt.feed(b"\x1b[?1002h\x1b[?1006h");
        assert_eq!(vt.frame(false).unwrap().mouse, Some("button"));
        vt.mouse(event(Down, 12., 0.));
        vt.mouse(event(Move, 24., 0.));
        vt.mouse(event(Move, 25., 0.));
        vt.mouse(event(Up, 24., 0.));
        vt.mouse(event(Wheel, 8., 0.6));
        vt.mouse(event(Wheel, 8., 0.5));
        vt.mouse(event(Wheel, 8., -1.2));
        vt.feed(b"\x1b[?1003h");
        assert_eq!(vt.frame(false).unwrap().mouse, Some("any"));
        vt.mouse(event(Hover, 36., 0.));
        vt.feed(b"\x1b[?1003l\x1b[?1002l");
        assert_eq!(vt.frame(false).unwrap().mouse, None);
        vt.mouse(event(Down, 0., 0.));
    });
    assert_eq!(
        String::from_utf8(bytes).unwrap(),
        "\x1b[<0;2;2M\x1b[<32;4;2M\x1b[<0;4;2m\x1b[<64;2;2M\x1b[<65;2;2M\x1b[<35;5;2M"
    );
}
