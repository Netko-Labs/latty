//! A TUI often uses the same columns, colours and decorations on many
//! rows. Send just the strings where an earlier row supplies all of those.
//! All references end at the frame boundary. Partial updates need no history.

use super::{Frame, Line, Span};
use serde::{Serialize, Serializer, ser::SerializeStruct};

impl Line {
    pub(crate) fn new(y: u16, spans: Vec<Span>) -> Self {
        Self {
            y,
            spans,
            like: None,
        }
    }

    fn same_layout(&self, other: &Line) -> bool {
        self.spans.len() == other.spans.len()
            && self.spans.iter().zip(&other.spans).all(|(a, b)| {
                a.x == b.x
                    && a.w == b.w
                    && a.fg == b.fg
                    && a.bg == b.bg
                    && a.b == b.b
                    && a.i == b.i
                    && a.u == b.u
                    && a.underline == b.underline
                    && a.st == b.st
                    && a.dim == b.dim
                    && a.sel == b.sel
            })
    }
}

impl Frame {
    pub(crate) fn share_row_styles(&mut self) {
        // Bound comparisons even on a screen of unique styles. Only
        // complete rows enter the ring, so references never form chains.
        let mut templates = [0; 8];
        let mut count = 0;
        for i in 0..self.lines.len() {
            let row = &self.lines[i];
            if row.spans.len() < 2 {
                continue;
            }
            let same = templates[..count.min(templates.len())]
                .iter()
                .copied()
                .find(|&j| row.same_layout(&self.lines[j]));
            if same.is_none() {
                templates[count % templates.len()] = i;
                count += 1;
            }
            self.lines[i].like = same;
        }
    }
}

struct Texts<'a>(&'a [Span]);

impl Serialize for Texts<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.iter().map(|span| &span.s))
    }
}

impl Serialize for Line {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut row =
            serializer.serialize_struct("Line", if self.like.is_some() { 3 } else { 2 })?;
        row.serialize_field("y", &self.y)?;
        if let Some(index) = self.like {
            row.serialize_field("like", &index)?;
            row.serialize_field("texts", &Texts(&self.spans))?;
        } else {
            row.serialize_field("spans", &self.spans)?;
        }
        row.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::Color;
    use serde_json::json;

    fn row(y: u16, label: &str) -> Line {
        Line::new(
            y,
            vec![
                Span {
                    s: label.to_owned(),
                    w: 1,
                    b: true,
                    ..Span::default()
                },
                Span {
                    x: 1,
                    w: 2,
                    s: "界".into(),
                    fg: Some(Color::Ink),
                    ..Span::default()
                },
            ],
        )
    }

    #[test]
    fn only_an_earlier_full_line_of_this_update_supplies_its_style() {
        let mut frame = Frame {
            lines: vec![row(3, "A"), row(7, "B"), row(8, "C")],
            ..Frame::default()
        };
        assert_eq!(
            serde_json::to_value(&frame).unwrap()["lines"][1]["spans"][0]["s"],
            "B"
        );
        frame.share_row_styles();
        let lines = serde_json::to_value(&frame.lines).unwrap();
        assert_eq!(lines[0]["spans"][1]["fg"], "fg");
        assert_eq!(lines[1], json!({"y":7,"like":0,"texts":["B","界"]}));
        assert_eq!(lines[2], json!({"y":8,"like":0,"texts":["C","界"]}));
        let mut next = Frame {
            lines: vec![row(7, "D")],
            ..Frame::default()
        };
        next.share_row_styles();
        assert!(next.lines[0].like.is_none());
    }

    #[test]
    fn every_property_except_the_text_affects_sharing() {
        let changes: &[fn(&mut Span)] = &[
            |s| s.x += 1,
            |s| s.w += 1,
            |s| s.fg = None,
            |s| s.bg = Some(Color::Ground),
            |s| s.b = true,
            |s| s.i = true,
            |s| s.u = true,
            |s| s.underline = Some("double"),
            |s| s.st = true,
            |s| s.dim = true,
            |s| s.sel = true,
        ];
        for change in changes {
            let mut line = row(2, "B");
            change(&mut line.spans[1]);
            assert!(!row(1, "A").same_layout(&line));
        }
    }
}
