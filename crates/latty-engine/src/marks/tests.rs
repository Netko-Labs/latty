//! Marks, the shell's news and prompt jumps, against a real terminal.

use super::pieces;
use crate::protocol::Mark;
use crate::vt::Vt;

#[test]
fn output_is_cut_after_each_sequence_end() {
    let bytes = b"a\x1b]133;A\x07b\x1b]7;file:///\x1b\\c";
    assert_eq!(
        pieces(bytes, false).collect::<Vec<_>>(),
        vec![
            &b"a\x1b]133;A\x07"[..],
            &b"b\x1b]7;file:///\x1b\\"[..],
            &b"c"[..]
        ]
    );
    assert_eq!(
        pieces(b"\\rest", true).collect::<Vec<_>>(),
        vec![&b"\\"[..], &b"rest"[..]]
    );
    assert_eq!(
        pieces(b"\\rest", false).collect::<Vec<_>>(),
        vec![&b"\\rest"[..]]
    );
    assert!(pieces(b"", false).next().is_none());
}

/// What zsh with Latty's integration prints around one command.
fn command(line: &str, status: i32) -> Vec<u8> {
    format!(
        "\x1b]133;A\x07$ \x1b]133;B\x07{line}\r\n\x1b]133;C;cmdline_url={line}\x07out\r\n\x1b]133;D;{status}\x07"
    )
    .into_bytes()
}

fn said(vt: &mut Vt) -> Vec<String> {
    vt.take_outbox()
        .iter()
        .map(|message| serde_json::to_string(message).expect("json"))
        .collect()
}

#[test]
fn the_shell_says_its_folder_and_each_command() {
    let mut vt = Vt::new(20, 6, -1).expect("a terminal");
    vt.feed(b"\x1b]7;file://laptop/home/alexk/My%20Files\x07");
    vt.feed(&command("false", 1));
    assert_eq!(
        said(&mut vt),
        vec![
            r#"{"t":"cwd","path":"/home/alexk/My Files","host":"laptop"}"#,
            r#"{"t":"prompt"}"#,
            r#"{"t":"command","command":"false"}"#,
            r#"{"t":"done","code":1}"#,
        ]
    );
}

#[test]
fn a_failed_command_is_marked_on_its_row() {
    let mut vt = Vt::new(20, 8, -1).expect("a terminal");
    // An empty Enter first: a prompt with no command gets no mark.
    vt.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07\r\n");
    vt.feed(&command("true", 0));
    vt.feed(&command("false", 1));
    vt.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07");
    let frame = vt.frame(true).expect("a frame");
    assert_eq!(
        frame.marks,
        vec![
            Mark {
                y: 1,
                failed: false
            },
            Mark { y: 3, failed: true }
        ]
    );
}

#[test]
fn marks_follow_the_scrollback_and_prompts_can_be_jumped_to() {
    let mut vt = Vt::new(20, 4, -1).expect("a terminal");
    vt.feed(&command("false", 2));
    for _ in 0..10 {
        vt.feed(b"line\r\n");
    }
    vt.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07");
    // Ten lines later the failed command is in the scrollback, not in view.
    assert!(vt.frame(true).expect("a frame").marks.is_empty());
    vt.jump(-1);
    let frame = vt.frame(true).expect("a frame");
    assert_eq!(frame.marks, vec![Mark { y: 0, failed: true }]);
    vt.select_output(0);
    assert!(vt.has_selection());
    assert!(vt.copy().starts_with("out"), "{}", vt.copy());
}

#[test]
fn copy_last_output_survives_scrollback_without_replacing_a_selection() {
    let mut vt = Vt::new(40, 6, -1).unwrap();
    assert!(vt.copy_output().is_empty());
    vt.feed(&command("ls", 0));
    vt.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07");
    vt.select_all();
    let selection = vt.copy();
    assert!(selection.contains("ls"));
    assert_eq!(vt.copy_output().trim(), "out");
    assert_eq!(vt.copy(), selection);
    vt.feed(b"\x1b[?1049h");
    assert!(vt.copy_output().is_empty());
    vt.feed(b"\x1b[?1049l");
    vt.feed(&b"\r\n".repeat(10));
    assert_eq!(vt.copy_output().trim(), "out");
}

#[test]
fn split_program_status_reports_keep_correct_order_and_reject_bad_text() {
    let mut vt = Vt::new(40, 6, -1).unwrap();
    vt.feed(b"\x1b]7501;state=working:app=build:progress=4");
    assert!(said(&mut vt).is_empty());
    vt.feed(b"2\x1b\\\x1b]7501;id=ci/test:state=blocked:kind=permission:msg=QXBwbHk/\x07");
    vt.feed(b"\x1b]7501;state=done:msg=AA==\x07\x1b]7501;state=clear:id=ci\x07");
    let messages = vt
        .take_outbox()
        .iter()
        .map(|item| serde_json::to_value(item).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(messages.len(), 3, "{messages:?}");
    assert_eq!(messages[0]["t"], "status");
    assert_eq!(messages[0]["percent"], 42);
    assert_eq!(messages[1]["id"], "ci/test");
    assert_eq!(messages[1]["kind"], "permission");
    assert_eq!(messages[1]["message"], "Apply?");
    assert_eq!(messages[2]["state"], "clear");
    vt.feed(b"\x1bc");
    assert!(
        said(&mut vt)
            .iter()
            .any(|msg| msg.contains("\"state\":\"clear\""))
    );
}

#[test]
fn progress_and_notices_are_distinct_from_a_bell() {
    let mut vt = Vt::new(40, 6, -1).unwrap();
    vt.feed(b"\x1b]9;4;1;33\x07\x1b]9;Ready\x07\x1b]777;notify;Build;Complete\x07");
    let messages = said(&mut vt);
    assert_eq!(messages.len(), 3, "{messages:?}");
    assert!(messages[0].contains("\"percent\":33"));
    assert!(messages[1].contains("Ready"));
    assert!(messages[2].contains("Complete"));
    assert!(!vt.take_bell());
}

#[test]
fn wrapping_a_command_does_not_offset_its_output() {
    let mut vt = Vt::new(16, 10, -1).unwrap();
    vt.feed(&command("a_really_long_command_with_arguments", 0));
    vt.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07");
    assert_eq!(vt.copy_output().trim(), "out");
    vt.resize(24, 10, 8, 18);
    assert_eq!(vt.copy_output().trim(), "out");
    vt.select_output(0);
    assert_eq!(vt.copy().trim(), "out");
}
