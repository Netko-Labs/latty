//! PTY reads and app commands arrive in one FIFO. A write to the slave can
//! reach the master in several small reads. Draw after the available pieces,
//! without sleeping for more or skipping across a command.
use crate::{Message, vt::Vt};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::time::Duration;

const CAPACITY: usize = 64;
const BATCH: usize = 64 * 1024;

pub(crate) struct Inbox {
    rx: Receiver<Message>,
    held: Option<Message>,
    scratch: Vec<u8>,
}

impl Inbox {
    pub(crate) fn open() -> (SyncSender<Message>, Self) {
        // A reader sends at most 16 KiB at a time. A slow parser can have
        // at most 1 MiB of PTY output queued, independent of producer speed.
        let (tx, rx) = mpsc::sync_channel(CAPACITY);
        (
            tx,
            Self {
                rx,
                held: None,
                scratch: Vec::new(),
            },
        )
    }

    pub(crate) fn next(&mut self, wait: Duration) -> Result<Message, RecvTimeoutError> {
        self.held
            .take()
            .map_or_else(|| self.rx.recv_timeout(wait), Ok)
    }

    pub(crate) fn feed(&mut self, vt: &mut Vt, first: &[u8]) {
        // The first read goes straight to the VT. The reader can run in
        // parallel while we parse, especially for a screen-sized rewrite.
        vt.feed(first);
        let mut used = first.len();
        while used < BATCH {
            self.scratch.clear();
            while used < BATCH {
                match self.rx.try_recv() {
                    Ok(Message::Output(bytes)) => {
                        used += bytes.len();
                        self.scratch.extend_from_slice(&bytes);
                    }
                    Ok(control) => {
                        self.held = Some(control);
                        break;
                    }
                    Err(_) => break,
                }
            }
            if self.scratch.is_empty() {
                break;
            }
            vt.feed(&self.scratch);
            if self.held.is_some() {
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{Input, Output};

    #[test]
    fn burst_preserves_split_marks_utf8_and_order_around_commands() {
        let (tx, mut inbox) = Inbox::open();
        let mut vt = Vt::new(40, 5, -1).unwrap();
        vt.frame(true);
        for data in [b"\x1b]133;A\x1b".as_slice(), b"\\\xe7", b"\x95\x8c"] {
            tx.send(Message::Output(data.to_vec())).unwrap();
        }
        tx.send(Message::Input(Input::Running)).unwrap();
        tx.send(Message::Output(b"after".to_vec())).unwrap();
        tx.send(Message::Closed).unwrap();
        inbox.feed(&mut vt, b"first");
        assert!(matches!(vt.take_outbox().as_slice(), [Output::Prompt]));
        let frame = vt.frame(false).unwrap();
        let text: String = frame.lines[0].spans.iter().map(|s| s.s.as_str()).collect();
        // A fresh OSC 133 prompt moves to its own row.
        assert_eq!(text.trim_end(), "first");
        assert_eq!(frame.lines[1].spans[0].s, "界");
        assert!(matches!(
            inbox.next(Duration::ZERO),
            Ok(Message::Input(Input::Running))
        ));
        let Message::Output(bytes) = inbox.next(Duration::ZERO).unwrap() else {
            panic!()
        };
        assert_eq!(bytes, b"after");
        inbox.feed(&mut vt, &bytes);
        assert!(matches!(inbox.next(Duration::ZERO), Ok(Message::Closed)));
    }

    #[test]
    fn a_flood_returns_to_the_frame_clock() {
        let (tx, mut inbox) = Inbox::open();
        let mut vt = Vt::new(40, 5, -1).unwrap();
        for _ in 0..5 {
            tx.send(Message::Output(vec![b' '; BATCH / 4])).unwrap();
        }
        inbox.feed(&mut vt, b"");
        assert!(matches!(inbox.next(Duration::ZERO), Ok(Message::Output(_))));
        assert!(matches!(
            inbox.next(Duration::ZERO),
            Err(RecvTimeoutError::Timeout)
        ));
    }
}
