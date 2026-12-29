//! A 120 Hz redraw whose every write has its own marker, while the observer
//! scrolls, drags or leaves the window alone. Missing markers are updates that
//! never reached the screen.
use std::io;
use std::path::Path;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{
    tty::Session,
    visual::{Marker, next, ticks},
    wait,
    workload::screen,
    write,
};

/// Four and a half seconds. Three phases stay within the marker's 12 ID bits.
pub(super) const FRAMES: u16 = 540;
const HZ: u64 = 120;
const PHASES: [&str; 3] = ["still", "scroll", "drag"];

/// Mouse reports by button, however the PTY splits them.
#[derive(Default)]
struct Reports {
    pending: Vec<u8>,
    wheel: usize,
    drag: usize,
}

impl Reports {
    fn take(&mut self, bytes: &[u8]) -> io::Result<()> {
        self.pending.extend_from_slice(bytes);
        while let Some(end) = self.pending.iter().position(|b| matches!(b, b'M' | b'm')) {
            let report: Vec<u8> = self.pending.drain(..=end).collect();
            let button = report
                .strip_prefix(b"\x1b[<")
                .and_then(|rest| rest.split(|&b| b == b';').next());
            match button {
                Some(b"0") => {}
                Some(b"32") => self.drag += 1,
                Some(b"64" | b"65") => self.wheel += 1,
                _ => return Err(io::Error::other("Unexpected input during a stream")),
            }
        }
        if !self.pending.is_empty() && !self.pending.starts_with(b"\x1b") {
            return Err(io::Error::other("Unexpected input during a stream"));
        }
        Ok(())
    }
}

fn measure(tty: &mut Session, marker: &Marker, group: u16) -> io::Result<Value> {
    let row = tty.rows.div_ceil(2);
    let first = group * FRAMES;
    let packets: Vec<_> = (0..FRAMES)
        .map(|i| {
            let mut packet = screen(i.into(), tty.cols, tty.rows, row);
            packet.push_str(&marker.encode(first + i, tty.cols, row));
            packet
        })
        .collect();
    let mut reports = Reports::default();
    let mut starts = Vec::with_capacity(packets.len());
    let mut bytes = [0; 1024];
    let start = Instant::now() + Duration::from_millis(60);
    for (index, packet) in packets.iter().enumerate() {
        loop {
            match tty.receive(&mut bytes, next(start, index, HZ))? {
                0 => break,
                n => reports.take(&bytes[..n])?,
            }
        }
        starts.push(ticks());
        tty.send(packet.as_bytes())?;
    }
    // The last updates still have to reach the screen, and a release the program.
    let rest = Instant::now() + Duration::from_millis(140);
    loop {
        match tty.receive(&mut bytes, rest)? {
            0 => break,
            n => reports.take(&bytes[..n])?,
        }
    }
    Ok(json!({"first": first, "starts": starts, "wheel": reports.wheel, "drag": reports.drag}))
}

/// `plan` lists the phases in the order they run, separated by commas.
pub(super) fn run(dir: &Path, tty: &mut Session, wall: u128, plan: &str) -> io::Result<()> {
    let names: Vec<_> = plan.split(',').collect();
    if names.len() > PHASES.len() || names.iter().any(|name| !PHASES.contains(name)) {
        return Err(io::Error::other(format!("Unknown stream phases {plan}")));
    }
    let marker = Marker::new(FRAMES, true);
    write(
        dir,
        "ready",
        json!({
            "pid": std::process::id(), "cols": tty.cols, "rows": tty.rows, "wall": wall,
            "count": 0, "frames": FRAMES, "phases": names,
        }),
    )?;
    // Every phase asks for the mouse, so the phases differ in their events alone.
    tty.send(b"\x1b[?1049h\x1b[?25l\x1b[2J\x1b[?1002h\x1b[?1006h")?;
    for (group, name) in names.iter().enumerate() {
        wait(dir, name)?;
        let result = measure(tty, &marker, group as u16)?;
        write(dir, name, result)?;
    }
    tty.send(b"\x1b[?1006l\x1b[?1002l")?;
    if tty.size()? != (tty.cols, tty.rows) {
        return Err(io::Error::other("The window was resized during the run"));
    }
    write(dir, "done", json!({}))?;
    wait(dir, "close")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_count_by_button_however_they_are_split() -> io::Result<()> {
        let mut reports = Reports::default();
        reports.take(b"\x1b[<0;46;12M\x1b[<32;4")?;
        reports.take(b"7;12M\x1b[<64;1;1M\x1b[<65;1;1M")?;
        reports.take(b"\x1b[<0;46;12m")?;
        assert_eq!((reports.wheel, reports.drag), (2, 1));
        assert!(reports.take(b"q").is_err());
        assert!(Reports::default().take(b"\x1b[<35;1;1M").is_err());
        Ok(())
    }

    #[test]
    fn every_phase_fits_the_marker() {
        assert!(FRAMES * PHASES.len() as u16 <= 1 << 12);
    }
}
