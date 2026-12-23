//! Keys, wheel notches and drags, at rest and over a 120 Hz redraw.
//! Each input that reaches the program shows the next marker, so the
//! observer can time it and send the one after it.
use std::path::Path;
use std::thread::sleep;
use std::time::{Duration, Instant};
use std::{io, str::FromStr};

use serde_json::{Value, json};

use super::{
    tty::Session,
    visual::{Marker, next, ticks},
    wait,
    workload::screen,
    write,
};

pub(super) const COUNT: u16 = 24;
const HZ: u64 = 120;
const MOUSE_ON: &[u8] = b"\x1b[?1002h\x1b[?1006h";
const MOUSE_OFF: &[u8] = b"\x1b[?1006l\x1b[?1002l";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Key,
    Wheel,
    Drag,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Phase {
    kind: Kind,
    streams: bool,
}

impl FromStr for Phase {
    type Err = io::Error;

    fn from_str(name: &str) -> io::Result<Self> {
        let unknown = || io::Error::other(format!("Unknown input phase {name}"));
        let (kind, load) = name.split_once('-').ok_or_else(unknown)?;
        Ok(Self {
            // Only the observer's delay tells lone keys from quick ones.
            kind: match kind {
                "keys" | "lone" => Kind::Key,
                "wheel" => Kind::Wheel,
                "drag" => Kind::Drag,
                _ => return Err(unknown()),
            },
            streams: match load {
                "rest" => false,
                "120" => true,
                _ => return Err(unknown()),
            },
        })
    }
}

/// One input as the program sees it. A notch arrives as several equal reports and
/// a drag can repeat its cell, so only a change from the last one counts. The
/// observer alternates the direction and the cell.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Seen {
    Key,
    Wheel { up: bool },
    Drag { column: u16 },
}

#[derive(Default)]
struct Reports {
    pending: Vec<u8>,
    last: Option<Seen>,
}

impl Reports {
    /// Whether `bytes` complete an input of `kind`.
    fn take(&mut self, kind: Kind, bytes: &[u8]) -> io::Result<bool> {
        self.pending.extend_from_slice(bytes);
        let mut found = false;
        while let Some(&first) = self.pending.first() {
            let seen = if first == b'a' {
                self.pending.remove(0);
                Some(Seen::Key)
            } else if b"\x1b[<".starts_with(&self.pending[..self.pending.len().min(3)]) {
                let Some(end) = self.pending.iter().position(|b| matches!(b, b'M' | b'm')) else {
                    break;
                };
                let report: Vec<u8> = self.pending.drain(..=end).collect();
                mouse(&report)?
            } else {
                return Err(io::Error::other("Unexpected input during an input probe"));
            };
            let Some(seen) = seen else { continue };
            let expected = match seen {
                Seen::Key => kind == Kind::Key,
                Seen::Wheel { .. } => kind == Kind::Wheel,
                Seen::Drag { .. } => kind == Kind::Drag,
            };
            if !expected {
                return Err(io::Error::other("Another kind of input arrived"));
            }
            if seen == Seen::Key || self.last != Some(seen) {
                self.last = Some(seen);
                found = true;
            }
        }
        Ok(found)
    }
}

/// An SGR mouse report. The press and release around a drag are not inputs.
fn mouse(report: &[u8]) -> io::Result<Option<Seen>> {
    let bad = || io::Error::other("Unreadable mouse report");
    let text = std::str::from_utf8(report).map_err(|_| bad())?;
    let body = text.get(3..text.len() - 1).ok_or_else(bad)?;
    let fields = body
        .split(';')
        .map(u16::from_str)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| bad())?;
    let [button, column, _] = fields[..] else {
        return Err(bad());
    };
    Ok(match button {
        0 => None,
        32 => Some(Seen::Drag { column }),
        64 | 65 => Some(Seen::Wheel { up: button == 64 }),
        _ => return Err(io::Error::other("Unexpected mouse button")),
    })
}

fn measure(tty: &mut Session, marker: &Marker, phase: Phase, group: u16) -> io::Result<Value> {
    let row = tty.rows.div_ceil(2);
    let first = group * (COUNT + 1) + 1;
    let prompts: Vec<_> = (first..first + COUNT)
        .map(|id| marker.encode(id, tty.cols, row))
        .collect();
    let mut reports = Reports::default();
    let mut received = Vec::with_capacity(COUNT as usize);
    let mut sent = Vec::with_capacity(COUNT as usize);
    let mut writes = Vec::new();
    if phase.kind != Kind::Key {
        tty.send(MOUSE_ON)?;
    }
    let start = Instant::now();
    let deadline = start + Duration::from_secs(18);
    tty.send(marker.encode(first - 1, tty.cols, row).as_bytes())?;
    for text in prompts {
        loop {
            let now = Instant::now();
            if now >= deadline {
                return Err(io::Error::other("No targeted input event"));
            }
            if phase.streams && now >= next(start, writes.len(), HZ) {
                let output = screen(writes.len(), tty.cols, tty.rows, row);
                writes.push(ticks());
                tty.send(output.as_bytes())?;
            }
            let until = if phase.streams {
                next(start, writes.len(), HZ).min(deadline)
            } else {
                deadline
            };
            let mut bytes = [0; 256];
            let n = tty.receive(&mut bytes, until)?;
            let at = ticks();
            if n > 0 && reports.take(phase.kind, &bytes[..n])? {
                received.push(at);
                tty.send(text.as_bytes())?;
                sent.push(ticks());
                break;
            }
        }
    }
    // The observer releases a drag once it has seen the last marker.
    let rest = Instant::now() + Duration::from_millis(200);
    let mut bytes = [0; 256];
    while tty.receive(&mut bytes, rest)? > 0 {}
    if phase.kind != Kind::Key {
        tty.send(MOUSE_OFF)?;
    }
    Ok(json!({"first": first, "received": received, "sent": sent, "backgroundStarts": writes}))
}

/// `plan` lists the phases in the order they run, separated by commas.
pub(super) fn run(dir: &Path, tty: &mut Session, wall: u128, plan: &str) -> io::Result<()> {
    let names: Vec<_> = plan.split(',').collect();
    let phases = names
        .iter()
        .map(|name| name.parse())
        .collect::<io::Result<Vec<Phase>>>()?;
    let marker = Marker::new(120, true);
    write(
        dir,
        "ready",
        json!({
            "pid": std::process::id(), "cols": tty.cols, "rows": tty.rows, "wall": wall,
            "count": COUNT, "frames": 0, "phases": names,
        }),
    )?;
    tty.send(b"\x1b[?1049h\x1b[?25l\x1b[2J")?;
    for (group, (name, phase)) in names.iter().zip(phases).enumerate() {
        wait(dir, name)?;
        let result = measure(tty, &marker, phase, group as u16)?;
        write(dir, name, result)?;
        // Leave the screen empty at rest, whatever the phase before drew.
        tty.send(b"\x1b[2J")?;
        sleep(Duration::from_millis(60));
    }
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
    fn a_notch_or_a_drag_counts_once_however_it_is_split() -> io::Result<()> {
        let mut wheel = Reports::default();
        assert!(!wheel.take(Kind::Wheel, b"\x1b[<64;4")?);
        assert!(wheel.take(Kind::Wheel, b"0;12M\x1b[<64;40;12M")?);
        assert!(!wheel.take(Kind::Wheel, b"\x1b[<64;40;12M")?);
        assert!(wheel.take(Kind::Wheel, b"\x1b[<65;40;12M\x1b[<65;40;12M")?);

        let mut drag = Reports::default();
        assert!(!drag.take(Kind::Drag, b"\x1b[<0;46;12M")?);
        assert!(drag.take(Kind::Drag, b"\x1b[<32;30;12M")?);
        assert!(!drag.take(Kind::Drag, b"\x1b[<32;30;12M")?);
        assert!(drag.take(Kind::Drag, b"\x1b[<32;60;12M")?);
        assert!(!drag.take(Kind::Drag, b"\x1b[<0;60;12m")?);
        Ok(())
    }

    #[test]
    fn keys_count_each_time_and_other_input_ends_the_run() -> io::Result<()> {
        let mut keys = Reports::default();
        assert!(keys.take(Kind::Key, b"a")?);
        assert!(keys.take(Kind::Key, b"a")?);
        assert!(keys.take(Kind::Key, b"q").is_err());
        assert!(
            Reports::default()
                .take(Kind::Key, b"\x1b[<64;1;1M")
                .is_err()
        );
        assert!(
            Reports::default()
                .take(Kind::Drag, b"\x1b[<35;1;1M")
                .is_err()
        );
        Ok(())
    }

    #[test]
    fn phases_name_their_input_and_load() -> io::Result<()> {
        let lone: Phase = "lone-120".parse()?;
        assert_eq!(lone, "keys-120".parse()?);
        assert!(!"drag-rest".parse::<Phase>()?.streams);
        for name in ["drag", "drag-60", "tap-rest", ""] {
            assert!(name.parse::<Phase>().is_err(), "{name}");
        }
        Ok(())
    }
}
