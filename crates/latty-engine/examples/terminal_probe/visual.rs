//! Mach times are shared with the observer. The marker contains two red
//! guards, nine or twelve ID bits and a parity bit in one terminal row.
use std::fmt::Write;
use std::io;
use std::thread::sleep;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{
    tty::Session,
    workload::{line, screen},
};

#[cfg(target_os = "macos")]
pub(super) fn ticks() -> u64 {
    // SAFETY: reading the machine's absolute clock takes no arguments.
    #[allow(deprecated)]
    unsafe {
        libc::mach_absolute_time()
    }
}

#[cfg(not(target_os = "macos"))]
pub(super) fn ticks() -> u64 {
    0
}

pub(super) struct Marker {
    frames: u16,
    bits: usize,
    groups: u16,
}

// Use absolute deadlines so delays in one update do not shift the rest
// of the stream.
pub(super) fn next(start: Instant, frame: usize, hz: u64) -> Instant {
    start + Duration::from_nanos(frame as u64 * 1_000_000_000 / hz)
}

/// Ten-second CPU samples in the same foreground window before observation.
/// The optional 120 Hz phase has its own alternate screen.
pub(super) fn sustain(tty: &mut Session, phase: &str) -> io::Result<Value> {
    let hz = if phase == "load120" { 120 } else { 60 };
    if phase != "steady" {
        tty.send(b"\x1b[?1049h\x1b[?25l\x1b[2J")?;
    }
    // Keep the unobserved CPU workload identical in every mode.
    let marker = Marker::new(120, false);
    let packets: Vec<_> = (0..10 * hz as usize)
        .map(|i| marker.packet(tty, "screen", i, (i % 512) as u16))
        .collect();
    let start = Instant::now();
    for (index, packet) in packets.iter().enumerate() {
        sleep(next(start, index, hz).saturating_duration_since(Instant::now()));
        tty.send(packet.as_bytes())?;
    }
    tty.fence()?;
    sleep(next(start, packets.len(), hz).saturating_duration_since(Instant::now()));
    let ns = start.elapsed().as_nanos() as u64;
    if phase != "warm" {
        tty.send(b"\x1b[?1049l")?;
    }
    let bytes: usize = packets.iter().map(String::len).sum();
    Ok(json!({"count":packets.len(),"hz":hz,"ns":ns,"bytes":bytes}))
}

impl Marker {
    pub(super) fn new(frames: u16, both: bool) -> Self {
        // Each typing phase spends one ID on calibration. Three
        // groups of 31 and 420 redraws need 513 IDs, one past 9 bits.
        Self {
            frames,
            bits: if frames > 120 || both { 13 } else { 10 },
            groups: if both { 3 } else { 2 },
        }
    }

    pub(super) fn encode(&self, id: u16, cols: usize, row: usize) -> String {
        let bands = self.bits + 2;
        let band = " ".repeat(cols / (bands + 2));
        let x = (cols - bands * band.len()) / 2 + 1;
        let mut value = format!("\x1b[{row};{x}H");
        let code = (id << 1) | ((id.count_ones() & 1) as u16);
        let _ = write!(value, "\x1b[48;2;246;32;32m{band}");
        for bit in (0..self.bits).rev() {
            let rgb = if code & (1 << bit) == 0 {
                "32;50;240"
            } else {
                "32;240;50"
            };
            let _ = write!(value, "\x1b[48;2;{rgb}m{band}");
        }
        let _ = write!(value, "\x1b[48;2;246;32;32m{band}\x1b[0m");
        value
    }

    pub(super) fn keys(
        &self,
        tty: &mut Session,
        count: u16,
        group: u16,
        background_hz: Option<u64>,
    ) -> io::Result<Value> {
        let row = tty.rows.div_ceil(2);
        let first = group * (count + 1) + 1;
        let prompts: Vec<_> = (first..first + count)
            .map(|id| self.encode(id, tty.cols, row))
            .collect();
        let mut received = Vec::with_capacity(count as usize);
        let mut sent = Vec::with_capacity(count as usize);
        let mut step = 0;
        let mut background_starts = Vec::new();
        let start = Instant::now();
        let deadline = start + Duration::from_secs(18);
        let mut repaint = start;
        tty.send(self.encode(first - 1, tty.cols, row).as_bytes())?;
        for text in prompts {
            loop {
                if Instant::now() >= deadline {
                    return Err(io::Error::other("No targeted key event"));
                }
                if let Some(hz) = background_hz
                    && Instant::now() >= repaint
                {
                    let output = screen(step, tty.cols, tty.rows, row);
                    background_starts.push(ticks());
                    tty.send(output.as_bytes())?;
                    step += 1;
                    repaint = next(start, step, hz);
                }
                if tty.key(if background_hz.is_some() {
                    repaint.min(deadline)
                } else {
                    deadline
                })? {
                    received.push(ticks());
                    tty.send(text.as_bytes())?;
                    sent.push(ticks());
                    break;
                }
            }
        }
        sleep(Duration::from_millis(140));
        Ok(json!({
            "first": first, "received": received, "sent": sent,
            "backgroundHz": background_hz,
            "background": step, "backgroundStarts": background_starts,
        }))
    }

    fn packet(&self, tty: &Session, phase: &str, index: usize, id: u16) -> String {
        let row = tty.rows.div_ceil(2);
        let mut output = if phase == "rows" {
            line(index, row - 1, tty.cols)
        } else {
            screen(index, tty.cols, tty.rows, row)
        };
        output.push_str(&self.encode(id, tty.cols, row));
        output
    }

    pub(super) fn paced(&self, tty: &mut Session, count: u16, phase: &str) -> io::Result<Value> {
        let frames = self.frames;
        let base = self.groups * (count + 1);
        let (first, frames, hz) = match phase {
            "rows" => (base, frames, 60),
            "screen" => (base + frames, frames, 60),
            "fast" => (base + 2 * frames, frames * 3 / 2, 120),
            _ => unreachable!("fixed phases"),
        };
        debug_assert!(first + frames <= 1 << (self.bits - 1));
        let packets: Vec<_> = (0..frames)
            .map(|i| self.packet(tty, phase, i as usize, first + i))
            .collect();
        let mut starts = Vec::with_capacity(packets.len());
        let mut sent = Vec::with_capacity(packets.len());
        let start = Instant::now() + Duration::from_millis(60);
        for (index, packet) in packets.iter().enumerate() {
            sleep(next(start, index, hz).saturating_duration_since(Instant::now()));
            starts.push(ticks());
            tty.send(packet.as_bytes())?;
            sent.push(ticks());
        }
        sleep(Duration::from_millis(140));
        let bytes: usize = packets.iter().map(String::len).sum();
        Ok(json!({"first":first,"starts":starts,"sent":sent,"bytes":bytes,"hz":hz}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn visual_ids_have_even_parity_and_distinct_guards() {
        for (frames, both, width, start) in [
            (24, false, 10, 11),
            (120, false, 10, 11),
            (800, false, 13, 10),
            (24, true, 13, 10),
            (120, true, 13, 10),
            (800, true, 13, 10),
        ] {
            let marker = Marker::new(frames, both);
            let count = if frames == 24 { 6 } else { 30 };
            assert!(marker.groups * (count + 1) + frames * 7 / 2 <= 1 << (width - 1));
            for i in 0..(1 << (width - 1)) {
                let value = marker.encode(i, 93, 12);
                assert!(value.starts_with(&format!("\x1b[12;{start}H")));
                assert_eq!(value.matches("246;32;32").count(), 2);
                let bits: Vec<_> = value
                    .split("\x1b[48;2;")
                    .skip(2)
                    .take(width)
                    .map(|v| u16::from(v.starts_with("32;240;50")))
                    .collect();
                assert_eq!(bits.iter().sum::<u16>() % 2, 0);
                assert_eq!(
                    bits.into_iter().take(width - 1).fold(0, |v, d| 2 * v + d),
                    i
                );
            }
        }
    }
}
