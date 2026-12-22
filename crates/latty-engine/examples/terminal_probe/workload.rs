//! The visual test and the parser test share the same coloured rows.
use std::fmt::Write;
use std::io;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::tty::Session;

pub(super) fn line(step: usize, row: usize, cols: usize) -> String {
    let mut value = format!("\x1b[{row};1H");
    for column in 0..(cols - 1) / 8 {
        let counter = (step * 71 + row * 17 + column) & 0xffff;
        let _ = write!(
            value,
            "\x1b[0;3{}m│{counter:04x} 界",
            1 + (row + column) % 6
        );
    }
    value.push_str("\x1b[0m\x1b[K");
    value
}

pub(super) fn screen(step: usize, cols: usize, rows: usize, skip: usize) -> String {
    (1..=rows)
        .filter(|&y| y != skip)
        .map(|y| line(step, y, cols))
        .collect()
}

fn block(case: &str, cols: usize, rows: usize) -> String {
    let mut value = String::new();
    for i in 0..1024 {
        match case {
            "plain" => {
                let _ = write!(
                    value,
                    "build {i:04}  compiling module {i:04}  {:043}\r\n",
                    i * 73
                );
            }
            "logs" => {
                let _ = write!(
                    value,
                    "\x1b[2m12:14:{:02}\x1b[0m \x1b[1;32m✓\x1b[0m src/界面/part-{i:04}.tsx \x1b[36m{:04} tests\x1b[0m · {} ms\r\n",
                    i % 60,
                    i * 7,
                    i % 100
                );
            }
            "tui" => {
                value.push_str(&screen(i, cols, rows, 0));
                if value.len() >= 64 * 1024 {
                    break;
                }
            }
            _ => unreachable!("the benchmark selects its own case"),
        }
    }
    value
}

pub(super) fn flood(tty: &mut Session, case: &str, samples: usize) -> io::Result<Value> {
    let data = block(case, tty.cols, tty.rows);
    let blocks = (4 * 1024 * 1024usize).div_ceil(data.len());
    // Build data before timing. The PTY's normal flow control paces writes.
    if case == "tui" {
        tty.send(b"\x1b[?1049h")?;
    }
    tty.send(data.as_bytes())?;
    tty.fence()?;
    std::thread::sleep(Duration::from_millis(80));
    let mut ns = Vec::with_capacity(samples);
    for _ in 0..samples {
        let start = Instant::now();
        for _ in 0..blocks {
            tty.send(data.as_bytes())?;
        }
        tty.fence()?;
        ns.push(start.elapsed().as_nanos() as u64);
    }
    if case == "tui" {
        tty.send(b"\x1b[?1049l")?;
    }
    Ok(json!({"bytes":blocks * data.len(), "ns":ns}))
}

pub(super) fn queries(tty: &mut Session) -> io::Result<Value> {
    let mut ns = Vec::with_capacity(256);
    for i in 0..272 {
        let (command, reply) = if i % 2 == 0 {
            (b"\x1b[8;24HA\x1b[6n", b"\x1b[8;25R")
        } else {
            (b"\x1b[9;23HB\x1b[6n", b"\x1b[9;24R")
        };
        let start = Instant::now();
        tty.send(command)?;
        tty.reply(reply)?;
        if i >= 16 {
            ns.push(start.elapsed().as_nanos() as u64);
        }
    }
    Ok(json!({"ns":ns}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrolling_and_redraw_workloads_are_repeatable_and_stay_in_bounds() {
        for case in ["plain", "logs", "tui"] {
            let first = block(case, 93, 23);
            assert_eq!(first, block(case, 93, 23));
            assert!(first.len() >= 65536);
            assert!(!first.contains("\x1b[6n"));
            if case == "tui" {
                assert!(!first.contains("\x1b[24;"));
            } else {
                assert_eq!(first.lines().count(), 1024);
            }
        }
        assert_eq!(line(2, 1, 93).matches('界').count(), 11);
    }
}
