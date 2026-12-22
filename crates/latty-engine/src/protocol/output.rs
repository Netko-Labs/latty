//! What latty-engine sends the app: frames and the shell integration's news.

use super::{Progress, Report};
use serde::{Serialize, Serializer};

/// Keep a span's colours inline. Even a short "#rrggbb" used to allocate
/// one String per colour, to be copied straight into the frame and freed.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Color {
    Ink,
    Ground,
    Rgb([u8; 3]),
}

impl Color {
    pub(super) fn text(self, buf: &mut [u8; 7]) -> &str {
        match self {
            Self::Ink => "fg",
            Self::Ground => "bg",
            Self::Rgb(channels) => {
                const HEX: &[u8; 16] = b"0123456789abcdef";
                buf[0] = b'#';
                for (i, byte) in channels.into_iter().enumerate() {
                    buf[1 + i * 2] = HEX[usize::from(byte >> 4)];
                    buf[2 + i * 2] = HEX[usize::from(byte & 15)];
                }
                std::str::from_utf8(buf).expect("only ASCII hex digits and #")
            }
        }
    }
}

impl Serialize for Color {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.text(&mut [0; 7]))
    }
}

/// To the app (stdout).
#[derive(Debug, Serialize)]
#[serde(tag = "t", rename_all = "kebab-case")]
pub(crate) enum Output {
    /// What changed on screen: the rows in `lines` (all of them when `full`).
    Frame(Frame),
    Title {
        title: String,
    },
    Bell,
    /// Program status (OSC 7501), progress (OSC 9;4), and in-app messages (OSC 9 and 777).
    Status(Report),
    Found {
        request: u32,
        selected: usize,
        total: usize,
    },
    Progress {
        state: Progress,
        percent: Option<u8>,
    },
    Notice {
        title: String,
        body: String,
    },
    /// The selected text, in reply to `copy` (empty when nothing is selected).
    Copied {
        text: String,
    },
    /// The shell exited.
    Exit {
        code: i32,
    },
    /// In reply to `running`: the foreground program's name when it isn't the
    /// shell (empty when it has none), else null.
    Running {
        program: Option<String>,
    },
    /// The shell's folder changed (OSC 7): the path, decoded, and the host
    /// the shell named (empty when it named none). The host may be another
    /// machine's (a shell over `ssh` with its own integration).
    Cwd {
        path: String,
        host: String,
    },
    /// The shell drew a new prompt (OSC 133 A): nothing runs in front of it.
    Prompt,
    /// A command started (OSC 133 C), with its command line when the shell sent it.
    Command {
        command: String,
    },
    /// The command ended (OSC 133 D), with its exit status when the shell sent it.
    Done {
        code: Option<i32>,
    },
}

#[derive(Debug, Serialize, Default)]
pub(crate) struct Frame {
    pub cols: u16,
    pub rows: u16,
    pub full: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mouse: Option<&'static str>,
    /// The terminal's ink and ground as they are now (a program may have set
    /// them); absent until the app or a program sets them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ink: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ground: Option<String>,
    pub cursor: Cursor,
    pub lines: Vec<Line>,
    /// Scrollback: total rows, the view's first row, and how many it shows.
    pub scroll: [u64; 3],
    /// Something is selected (in view or not): Copy has something to copy.
    #[serde(skip_serializing_if = "is_false")]
    pub selected: bool,
    /// The commands whose prompts are in view (the shell's OSC 133 marks),
    /// in every frame: the app draws them in the margin.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub marks: Vec<Mark>,
}

/// A command's prompt row in view, and whether the command failed.
#[derive(Debug, Serialize, Clone, PartialEq)]
pub(crate) struct Mark {
    pub y: u16,
    #[serde(skip_serializing_if = "is_false")]
    pub failed: bool,
}

#[derive(Debug, Serialize, Default, Clone, PartialEq)]
pub(crate) struct Cursor {
    pub x: u16,
    pub y: u16,
    pub visible: bool,
    /// "block", "bar", "underline", or "hollow".
    pub style: &'static str,
}

#[derive(Debug, Default)]
pub(crate) struct Line {
    pub y: u16,
    pub spans: Vec<Span>,
    /// Index of an earlier complete row in this frame, never another frame.
    pub(super) like: Option<usize>,
}

/// A run of cells drawn alike, from column `x`, `w` cells wide: the app puts
/// it on the grid there, whatever its glyphs' own widths. Colors are
/// `#rrggbb`; absent means the terminal's default.
#[derive(Debug, Serialize, Default, Clone, PartialEq)]
pub(crate) struct Span {
    pub s: smol_str::SmolStr,
    pub x: u16,
    pub w: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fg: Option<Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bg: Option<Color>,
    #[serde(skip_serializing_if = "is_false")]
    pub b: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub i: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub u: bool,
    /// When the underline is not the default single rule.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline: Option<&'static str>,
    #[serde(skip_serializing_if = "is_false")]
    pub st: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub dim: bool,
    /// Selected.
    #[serde(skip_serializing_if = "is_false")]
    pub sel: bool,
}

fn is_false(value: &bool) -> bool {
    !*value
}
