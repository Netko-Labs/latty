//! The real program launched in each terminal by scripts/bench/terminals.ts.
//! Handshakes and JSON never travel through the terminal under test.
mod input;
mod pressure;
mod stream;
mod tty;
mod visual;
mod workload;

use serde_json::{Value, json};
use std::{
    fs, io,
    path::Path,
    thread::sleep,
    time::{Duration, Instant, SystemTime},
};

fn write(dir: &Path, name: &str, data: Value) -> io::Result<()> {
    let tmp = dir.join("probe.tmp");
    fs::write(&tmp, serde_json::to_vec(&data)?)?;
    fs::rename(tmp, dir.join(format!("{name}.json")))
}

fn wait(dir: &Path, name: &str) -> io::Result<()> {
    let ack = dir.join(format!("{name}.go"));
    let deadline = Instant::now() + Duration::from_secs(24);
    while !ack.exists() {
        if Instant::now() >= deadline {
            return Err(io::Error::other(format!("No acknowledgement for {name}")));
        }
        sleep(Duration::from_millis(2));
    }
    Ok(())
}

fn run(dir: &Path) -> io::Result<()> {
    let mut tty = tty::Session::new(&fs::read_to_string(dir.join("grid"))?)?;
    tty.send(b"\x1b[?25l\x1b[2J\x1b[H")?;
    tty.fence()?;
    let wall = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(io::Error::other)?;
    let mode = fs::read_to_string(dir.join("mode"))?;
    if mode == "flood" || mode == "paste" {
        let result = if mode == "flood" {
            pressure::flood(&mut tty)?
        } else {
            pressure::paste(&mut tty)?
        };
        write(dir, "result", result)?;
        tty.send(b"\x1b]0;complete\x07")?;
        return wait(dir, "close");
    }
    if let Some(plan) = mode.strip_prefix("input ") {
        return input::run(dir, &mut tty, wall.as_millis(), plan);
    }
    if let Some(plan) = mode.strip_prefix("stream ") {
        return stream::run(dir, &mut tty, wall.as_millis(), plan);
    }
    let quick = mode.contains("quick");
    let visual = mode.contains("visual");
    if visual && !cfg!(target_os = "macos") {
        return Err(io::Error::other("The visual observer requires macOS"));
    }
    let count = if quick { 6 } else { 30 };
    let frames = if mode.contains("long-visual") {
        if quick || !visual {
            return Err(io::Error::other("Long runs require full visual samples"));
        }
        800
    } else if quick {
        24
    } else {
        120
    };
    let both = mode.contains("busy-both");
    let marker = visual::Marker::new(frames, both);
    let mut phases = Vec::new();
    if mode == "recovery" {
        phases.push("idle");
        for _ in 0..8 {
            phases.extend(["load120", "rest"]);
        }
        // Keep the same PTY and hidden cursor for a full minute after the last burst.
        phases.extend(["rest"; 11]);
    }
    if mode.contains("parser") {
        phases.extend(["idle", "queries", "plain", "logs", "tui"]);
    }
    if mode.contains("steady") {
        phases.extend(["warm", "steady"]);
        if mode.contains("load120") {
            phases.extend(["load120", "rest"]);
        }
    }
    if visual {
        phases.extend(["keys", "busy"]);
        if both {
            phases.push("busy120");
        }
        phases.extend(["rows", "screen", "fast"]);
    }
    let labels: Vec<_> = phases
        .iter()
        .enumerate()
        .map(|(i, phase)| {
            if mode == "recovery" {
                format!("{i}-{phase}")
            } else {
                (*phase).to_owned()
            }
        })
        .collect();
    write(
        dir,
        "ready",
        json!({
            "pid":std::process::id(),"cols":tty.cols,"rows":tty.rows,"wall":wall.as_millis(),
            "count":count,"frames":frames,"phases":labels
        }),
    )?;
    for (phase, label) in phases.into_iter().zip(labels) {
        wait(dir, &label)?;
        if tty.size()? != (tty.cols, tty.rows) {
            return Err(io::Error::other("The window was resized during the run"));
        }
        let result = match phase {
            "idle" => {
                sleep(Duration::from_millis(if quick { 250 } else { 2000 }));
                json!({})
            }
            "queries" => workload::queries(&mut tty)?,
            "plain" | "logs" | "tui" => {
                workload::flood(&mut tty, phase, if quick { 1 } else { 4 })?
            }
            "warm" | "steady" | "load120" => visual::sustain(&mut tty, phase)?,
            "rest" => {
                sleep(Duration::from_secs(5));
                json!({})
            }
            "keys" => {
                tty.send(b"\x1b[?1049h\x1b[?25l\x1b[2J")?;
                marker.keys(&mut tty, count, 0, None)?
            }
            "busy" => {
                let hz = if mode.contains("busy120") { 120 } else { 60 };
                marker.keys(&mut tty, count, 1, Some(hz))?
            }
            "busy120" => marker.keys(&mut tty, count, 2, Some(120))?,
            "rows" | "screen" | "fast" => marker.paced(&mut tty, count, phase)?,
            _ => unreachable!("fixed phases"),
        };
        write(dir, &label, result)?;
    }
    if tty.size()? != (tty.cols, tty.rows) {
        return Err(io::Error::other("The window was resized during the run"));
    }
    write(dir, "done", json!({}))?;
    wait(dir, "close")
}

fn main() -> io::Result<()> {
    let path = std::env::args_os().nth(1).ok_or_else(|| {
        io::Error::other("Expected an empty run directory from the benchmark driver")
    })?;
    let dir = Path::new(&path);
    if let Err(error) = run(dir) {
        write(dir, "failure", json!({"error":error.to_string()}))?;
        return Err(error);
    }
    Ok(())
}
