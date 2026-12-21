//! PTY reads and app commands arrive in one FIFO. A write to the slave can
//! reach the master in several small reads. Feed the available pieces in
//! order and tell the frame clock whether this could be a partial write.
use crate::{Message, vt::Vt};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::time::Duration;

const CAPACITY: usize = 64;
const BATCH: usize = 64 * 1024;
// macOS commonly splits a screen-sized write into 1 KiB reads and a
// short tail. This is only a hint. The VT consumes every byte either way.
const CHUNK: usize = 1024;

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

    /// True if the last read was large and we ran out of immediately
    /// available data before a command, closure or the batch limit.
    pub(crate) fn feed(&mut self, vt: &mut Vt, first: &[u8]) -> bool {
        // The first read goes straight to the VT. The reader can run in
        // parallel while we parse, especially for a screen-sized rewrite.
        vt.feed(first);
        let mut used = first.len();
        let mut last = used;
        while used < BATCH {
            self.scratch.clear();
            while used < BATCH {
                match self.rx.try_recv() {
                    Ok(Message::Output(bytes)) => {
                        last = bytes.len();
                        used += last;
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
        last >= CHUNK && used < BATCH && self.held.is_none()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{Input, Output};

    #[test]
    fn only_a_large_trailing_read_can_request_more_time() {
        let (tx, mut inbox) = Inbox::open();
        let mut vt = Vt::new(40, 5, -1).unwrap();
        let block = [b' '; CHUNK];
        assert!(!inbox.feed(&mut vt, b"a"));
        assert!(inbox.feed(&mut vt, &block));
        tx.send(Message::Output(block.to_vec())).unwrap();
        assert!(inbox.feed(&mut vt, b"first"));
        tx.send(Message::Output(b"end".to_vec())).unwrap();
        assert!(!inbox.feed(&mut vt, &block));
        tx.send(Message::Input(Input::Running)).unwrap();
        tx.send(Message::Closed).unwrap();
        assert!(!inbox.feed(&mut vt, &block));
        assert!(matches!(inbox.next(Duration::ZERO), Ok(Message::Input(_))));
        assert!(!inbox.feed(&mut vt, &block));
        assert!(matches!(inbox.next(Duration::ZERO), Ok(Message::Closed)));
    }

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
        assert!(!inbox.feed(&mut vt, b""));
        assert!(matches!(inbox.next(Duration::ZERO), Ok(Message::Output(_))));
        assert!(matches!(
            inbox.next(Duration::ZERO),
            Err(RecvTimeoutError::Timeout)
        ));
    }
}
