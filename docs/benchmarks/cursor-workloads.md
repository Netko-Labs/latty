# What happens when the cursor moves during a redraw?

A terminal can update its block cursor and every line of the screen
together. The UI sends the cursor as a view, sometimes with a text label.
The other updates are text grids. We tested two changes to the Rust
host in live Latty windows on the [same Mac](row-groups.md#builds-and-method).

Each test compares successive host builds, using the same grouped driver
(`455ab9629f76`) and [clock](frame-deadlines.md#repeat-with-both-starting-orders)
(`14445482c559`). The window has 172 × 43 cells. A real PTY writes to
42 rows and reserves the middle one for the marker. Four pairs alternate
launch order. Each build receives 4,800 full-screen writes during the
120 Hz capture. We took CPU and memory readings in the separate streams
before capture.

The CPU columns report median ms/s across launches. One busy core
costs 1,000 ms/s. Host instructions are in millions per second.
RSS and footprint are in MiB. Unless marked 60, these figures are
for 120 Hz. Delay starts at the write to the PTY. The observer measures
when the marker reached the compositor. It cannot see panel scanout.

## Moving a block cursor

[Four pairs](moving-cursor-2026-12-20.ndjson) compare Mirin `674e3b9f`
(`b82a10fe9a6f`) with [the mixed-patch reader](https://github.com/Netko-Labs/mirin/pull/127)
at `774784fd` (`19870d66f0f6`). Each full redraw moves the cursor
one cell along the last row. The first host sent the whole patch
through the general JSON decoder when any operation updated a view.
The second still reads the grid spans directly. The observed stream
carries 20,264,400 bytes over ten seconds. The CPU phase carries
20,196,000 bytes.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 176.1 | 251.7 | 1805 | 300.5 | 417.7 | 166.5 | 212.5 |
| 172 × 43 | After | 143.2 | 218.4 | 1143 | 266.4 | 422.9 | 165.6 | 212.8 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 4769 | 119.225 | 22.6% | 24.07 | 27.96 | 8.33 | 8.98 |
| 172 × 43 | After | 4731 | 118.275 | 17.3% | 26.90 | 35.63 | 8.33 | 9.11 |

Host CPU fell in all four pairs at 120 Hz. At the median it fell 13.2%,
while the number of host instructions fell 36.7%. The driver (98 to
123 ms/s) and the engine (68 to 80 ms/s) both cost more. App CPU rose
1.3% at 120 Hz and fell 11.3% at 60 Hz. Per-process medians need not
sum to the app median.

We saw 38 fewer updates and p95 delay rose 7.7 ms in the live test.
This case shows why a faster decoder alone cannot predict the time
from a PTY write to its appearance in the window.

## Quoted text with an underline

[Four more pairs](styled-rows-2026-12-20.ndjson) compare Mirin
`540bb6fd` (`546caa20ae3f`) with [the field reader](https://github.com/Netko-Labs/mirin/pull/130)
at `b2882219` (`331703e35c1a`). This time we fill the last four
cells on every line of output with the literal text `"ok"` and turn
on underlining and dim text. The cursor still moves. The previous host
decoded each affected row again when it reached the quoted string.
The new host lets Serde read that string and the individual style values.

The 120 Hz capture carries 20,718,000 bytes per launch. The separate
120 Hz CPU phase uses a shorter marker and carries 20,649,600 bytes.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 169.5 | 244.8 | 1657 | 294.1 | 413.6 | 167.3 | 213.1 |
| 172 × 43 | After | 152.0 | 199.8 | 1154 | 288.2 | 390.0 | 167.4 | 213.8 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 4775 | 119.375 | 22.6% | 21.41 | 27.35 | 8.32 | 8.96 |
| 172 × 43 | After | 4757 | 118.925 | 1.9% | 21.40 | 33.13 | 8.34 | 9.07 |

The new reader used less host CPU in every pair. Its median fell 18.4%
and its instruction count fell 30.3%. The whole app used less CPU in
three of four pairs and saved 5.7% at the median. RSS was within
0.2 MiB. Median delay barely moved. We saw 18 fewer updates, p95 rose
5.8 ms and the fraction arriving within two refreshes fell from 22.6%
to 1.9%. Ten of the new build's 4,800 updates arrived within one refresh.

The host saved CPU on both workloads. Neither trial establishes a
latency gain. The [clock experiments](frame-deadlines.md#writes-that-cross-a-frame-boundary)
show how much the time after the engine sends a frame varies across
process launches.

## Repeat the comparisons

Follow the [desktop setup](../terminals.md#reproduce). Use a separate
copy of the Latty source at `bc95398` for these probes. Keep a local
release folder with that driver and engine. Use the same driver for both
names. Set `APP` to this folder, and `BEFORE` and `AFTER` to the two
release Mirin executables for the chosen test.

Both probe variants make one addition at the end of `Marker::packet` in
[visual.rs](../../crates/latty-engine/examples/terminal_probe/visual.rs).
After the marker is appended and before returning `output`, add

```rust
if matches!(phase, "screen" | "fast") {
    let _ = write!(output, "\x1b[?25h\x1b[{};{:03}H", tty.rows, 1 + index % tty.cols);
}
```

The separate sustained stream also uses the `screen` case. Showing and
placing the cursor adds 15 bytes to each full-screen write. For the
second variant only, replace the final erase in `line` in
[workload.rs](../../crates/latty-engine/examples/terminal_probe/workload.rs)
with the following block.

```rust
if cols == 172 {
    value.push_str("\x1b[0;2;4m\"ok\"\x1b[0m");
} else {
    value.push_str("\x1b[0m\x1b[K");
}
```

Build the example in that copy. For each pair of hosts, run

```sh
set -e
cargo build --release --locked --example terminal_probe
export LATTY_BASE_AOT="$APP/latty" LATTY_AOT="$APP/latty"
export LATTY_ENGINE="$APP/latty-engine" LATTY_BASE_ENGINE="$APP/latty-engine"
export LATTY_BASE_HOST="$BEFORE" LATTY_METAL_HOST="$AFTER"
export LATTY_BENCH_SIZE=1386x840
out=$(mktemp -d)
bun scripts/bench/terminals.ts --visual-only --steady --resources --long-visual \
  --terminals=base,aot --rounds=4 --cols=172 --rows=43 --out="$out/window.json"
bun scripts/bench/terminals/archive.ts "$out/window.json" > "$out/window.ndjson"
bun scripts/bench/terminals/rank.ts "$out/window.ndjson"
bun scripts/bench/terminals/metrics.ts "$out/window.ndjson"
```

We built each probe as a separate example and copied it into its own
runner. The moving probe hash starts with `02aa35a95559`, the styled
one with `f8e41b4ba76c`. Build names and paths can affect the binary
hash. Each pair in an archive must use the same probe. The
[five-terminal comparison](row-groups.md) uses the original workload.
