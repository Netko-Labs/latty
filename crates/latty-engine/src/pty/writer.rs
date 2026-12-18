//! Blocking writes run off the VT thread. An echoing program can fill the
//! reader's bounded output queue while it is still consuming a large paste.
use std::io;
use std::os::fd::{AsRawFd, OwnedFd, RawFd};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, mpsc};

// A program can issue queries indefinitely without reading its own replies.
// Bound those pending replies, including a charge for each short message.
// User input never spends this allowance, even for a multi-MiB paste.
const REPLY_BUDGET: usize = 1024 * 1024;

struct Write {
    bytes: Vec<u8>,
    charge: usize,
}

struct Queue {
    tx: mpsc::Sender<Write>,
    replies: Arc<AtomicUsize>,
}

impl Queue {
    fn enqueue(&self, bytes: Vec<u8>, charge: usize) {
        if charge > 0 {
            self.replies.fetch_add(charge, Ordering::Relaxed);
        }
        if self.tx.send(Write { bytes, charge }).is_err() && charge > 0 {
            self.replies.fetch_sub(charge, Ordering::Relaxed);
        }
    }

    fn reply(&self, bytes: &[u8]) {
        // Only the VT thread adds to this counter. The writer can only lower
        // it between our check and enqueue. Never queue part of a reply.
        let charge = bytes.len() + size_of::<Write>();
        if charge <= REPLY_BUDGET.saturating_sub(self.replies.load(Ordering::Relaxed)) {
            self.enqueue(bytes.to_vec(), charge);
        }
    }
}

pub(crate) struct Writer {
    fd: RawFd,
    queue: Option<Queue>,
}

impl Writer {
    pub(crate) fn new(fd: RawFd) -> Self {
        Self { fd, queue: None }
    }

    pub(super) fn start(&mut self, fd: OwnedFd) -> io::Result<()> {
        let (tx, rx) = mpsc::channel::<Write>();
        let replies = Arc::new(AtomicUsize::new(0));
        let pending = replies.clone();
        std::thread::Builder::new()
            .name("latty-write".into())
            .spawn(move || {
                for write in rx {
                    super::write_all(fd.as_raw_fd(), &write.bytes);
                    if write.charge != 0 {
                        pending.fetch_sub(write.charge, Ordering::Relaxed);
                    }
                }
            })?;
        self.queue = Some(Queue { tx, replies });
        Ok(())
    }

    pub(crate) fn reply(&self, bytes: &[u8]) {
        if let Some(queue) = &self.queue {
            queue.reply(bytes);
        } else {
            super::write_all(self.fd, bytes);
        }
    }

    pub(crate) fn send(&self, bytes: &[u8]) {
        self.send_owned(bytes.to_vec());
    }

    pub(crate) fn send_owned(&self, bytes: Vec<u8>) {
        if let Some(queue) = &self.queue {
            queue.enqueue(bytes, 0);
        } else {
            super::write_all(self.fd, &bytes);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stalled_reader_cannot_fill_memory_with_replies_or_discard_input() {
        let (tx, rx) = mpsc::channel();
        let queue = Queue {
            tx,
            replies: Arc::new(AtomicUsize::new(0)),
        };
        queue.reply(&vec![0; REPLY_BUDGET - size_of::<Write>()]);
        queue.reply(b"no room");
        queue.enqueue(b"key".to_vec(), 0);
        let first = rx.try_recv().unwrap();
        assert_eq!(first.charge, REPLY_BUDGET);
        assert_eq!(rx.try_recv().unwrap().bytes, b"key");
        assert!(rx.try_recv().is_err());
        queue.replies.fetch_sub(first.charge, Ordering::Relaxed);
        queue.reply(b"room again");
        assert_eq!(rx.try_recv().unwrap().bytes, b"room again");
    }
}
