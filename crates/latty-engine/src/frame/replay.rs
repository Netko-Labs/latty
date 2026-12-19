//! Isolate VT reads and JSON construction from display pacing and PTY delivery.
//! cargo test --release frame::replay -- --ignored --nocapture --test-threads=1

use crate::{protocol::Output, vt::Vt};
use std::hint::black_box;
use std::process::Command;
use std::time::Instant;

#[test]
#[ignore = "measurement with Bun, in release mode"]
fn terminal_frame() {
    let paint = |pass: &str| {
        let output = Command::new("bun")
            .args(["../../scripts/bench/paint.ts", pass])
            .output()
            .unwrap();
        assert!(output.status.success());
        output.stdout
    };
    let screens = [paint("0"), paint("1")];
    let sparse = [
        b"\x1b[43;1H\x1b[31mfinished\x1b[0m".to_vec(),
        b"\x1b[43;1H\x1b[32mstarting\x1b[0m".to_vec(),
    ];
    let plain = [
        format!("\x1b[H{}", "A".repeat(172 * 43)).into_bytes(),
        format!("\x1b[H{}", "B".repeat(172 * 43)).into_bytes(),
    ];
    for (name, input) in [
        ("row", sparse),
        ("plain", plain),
        ("styled", screens.clone()),
        ("templates", screens),
    ] {
        let mut vt = Vt::new(172, 43, -1).unwrap();
        vt.frame(true);
        let mut times = Vec::new();
        let mut bytes = 0;
        let mut rows = 0;
        for i in 0..220 {
            let start = Instant::now();
            vt.feed(&input[i % 2]);
            let mut frame = vt.frame(false).expect("changed rows");
            if name == "templates" {
                frame.share_row_styles();
            }
            rows += frame.lines.len();
            let line = serde_json::to_string(&Output::Frame(frame)).unwrap();
            bytes += black_box(line.len());
            if i >= 20 {
                times.push(start.elapsed().as_nanos());
            }
        }
        times.sort_unstable();
        eprintln!(
            "{name} rows={} bytes={} p50={:.2} us p95={:.2} us",
            rows / 220,
            bytes / 220,
            times[99] as f64 / 1000.,
            times[189] as f64 / 1000.
        );
    }
}
