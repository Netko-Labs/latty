//! Engine-only checks. Both programs run in a real PTY, with no GUI or shell.
use super::tty::Session;
use serde_json::{Value, json};
use std::io;
use std::time::{Duration, Instant};

pub(super) fn flood(tty: &mut Session) -> io::Result<Value> {
    // Repaint the same position so scrollback growth cannot explain queued memory.
    let row = format!("\x1b[1;1H{}\x1b[0m\x1b[K", "\x1b[0;33m│123a 界".repeat(11));
    let block = row.repeat(300);
    let count = (128 * 1024 * 1024usize).div_ceil(block.len());
    tty.send(b"\x1b[?1049h\x1b[?25l\x1b]0;ready\x07")?;
    if !tty.key(Instant::now() + Duration::from_secs(8))? {
        return Err(io::Error::other("No pressure test input"));
    }
    let then = Instant::now();
    for _ in 0..count {
        tty.send(block.as_bytes())?;
    }
    tty.fence()?;
    Ok(json!({"bytes":block.len()*count,"ns":then.elapsed().as_nanos() as u64}))
}

pub(super) fn paste(tty: &mut Session) -> io::Result<Value> {
    let payload = "abcd1234".repeat(256 * 1024);
    let expected = format!("\x1b[200~{payload}\x1b[201~z");
    tty.send(b"\x1b[?1049h\x1b[?2004h\x1b]0;ready\x07")?;
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut buf = [0; 8192];
    let mut remaining = expected.as_bytes();
    while !remaining.is_empty() {
        let n = tty.receive(&mut buf, deadline)?;
        if n == 0 || !remaining.starts_with(&buf[..n]) {
            return Err(io::Error::other("Paste timed out, truncated or reordered"));
        }
        // Fill the output queue while the master is still writing. A blocking
        // master writer on the VT thread would deadlock here.
        tty.send(&buf[..n])?;
        remaining = &remaining[n..];
    }
    tty.send(b"\x1b[?2004l")?;
    tty.fence()?;
    Ok(json!({"bytes":payload.len()}))
}
