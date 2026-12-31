# Comparing terminal windows

[Latest latency results](benchmarks/latency.md) · [Compare five terminals](benchmarks/latency.html) · [Row grouping](benchmarks/row-groups.md) · [Earlier 120 Hz traces](benchmarks/host-120.html) · [First host study](benchmarks/host-120.md) · [Compiled Latty](benchmarks/resources.html) · [Original results](terminals.html) · [Raw desktop trials](benchmarks/macos-2026-12-18.ndjson) · [Engine stress trials](benchmarks/pressure-2026-12-18.ndjson) · [Longer sessions and larger windows](benchmarks/README.md)

We ran the same compiled program inside Latty, Ghostty, Alacritty, Rio and WezTerm.
We also ran Latty with its previous engine and Mirin host to separate the effect of
the changes from differences between apps. Each program had its own window and PTY.
Each key required a visible reply before the next one. The archive keeps every
sample in the accepted trials, including slow launches and missed redraws. The
[large-window notes](benchmarks/README.md#large-window-results) document two rejected trials.

## Desktop results

At **93 × 23**, Latty’s median key-to-compositor delay fell from **46.5 to
11.1 ms** at rest and from **48.3 to 13.1 ms** during output. All six paired
rounds improved in both conditions. A key reached the running program in
about 1.9 ms in both versions. Almost all of the improvement came after that
point. For context, Alacritty measured 10.9 ms at rest. The small difference
does not establish a reliable ordering. The first key after launch was
slower than subsequent keys, even after calibration.

Latty showed every full-screen marker at 60 Hz. Whole-app CPU time fell from 472.5
to 325 ms per second of scheduled output. The host went from 285 to 152.5
ms/s, Bun from 155 to 142.5 and the engine held at 30. Component medians
need not sum to the total. This is still more CPU than the four other apps
used here. Whole-app memory changed little, despite the reduction in engine
memory under pressure.

At 120 Hz Latty showed 1,025 of 1,080 updates and 670 appeared within
16.7 ms. Alacritty showed 903 and met that limit for 854. Compare both
rates in the [fixed time comparison](benchmarks/README.md#time-to-show-a-full-screen).
Ghostty sustained higher bulk throughput. Position queries took 4.8 µs
longer in Latty with the concurrent writer. Median launch time improved
by 4.5 ms, with considerable variation across six launches.

At [172 × 43](benchmarks/README.md#large-window-results), typing during
output fell from 59.9 to 12.8 ms. The observer saw all 720 full redraws
at 60 Hz. At 120 Hz the median delay was 16.8 ms. See also the
[longer warm runs](benchmarks/README.md#sustained-output) and
[frame interval experiments](benchmarks/pacing.md).

### Typing in a foreground window

The old macOS probe wrote in bursts between keys. Each cell gives median / p95 ms
over 180 keys. The last two columns split the idle path at PTY receipt.

| Terminal | Idle | With output bursts | Key to PTY | PTY to compositor |
| --- | ---: | ---: | ---: | ---: |
| Latty | 11.1 / 20.1 | 13.1 / 17.0 | 1.9 / 4.3 | 9.3 / 15.2 |
| Latty before | 46.5 / 52.7 | 48.3 / 53.7 | 1.9 / 4.5 | 44.2 / 50.0 |
| Ghostty | 19.6 / 32.0 | 19.4 / 31.1 | 2.3 / 4.3 | 17.6 / 23.1 |
| Alacritty | 10.9 / 20.2 | 10.9 / 15.5 | 2.1 / 4.4 | 7.8 / 15.2 |
| Rio | 13.2 / 20.1 | 21.3 / 28.6 | 2.1 / 4.5 | 10.9 / 16.1 |
| WezTerm | 31.3 / 37.7 | 37.2 / 43.2 | 1.7 / 4.7 | 29.6 / 33.0 |

The observer records a slower first response in many launches. The first-key column
has one sample per launch. All idle samples remain in the table above.

| Terminal | First idle key (ms) | Later idle keys (ms) |
| --- | ---: | ---: |
| Latty | 52.3 | 11.0 |
| Latty before | 81.8 | 46.4 |
| Ghostty | 56.1 | 19.5 |
| Alacritty | 40.4 | 10.9 |
| Rio | 56.4 | 12.9 |
| WezTerm | 40.2 | 31.1 |

### Redraws and coverage

Delays are median / p95 in ms among observed IDs. Compare each delay with the
number of IDs seen, particularly at 120 Hz. Missing markers have unknown delays.

| Terminal | One row at 60 Hz | Full at 60 Hz | Seen at 60 Hz | Full at 120 Hz | Seen at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: |
| Latty | 10.6 / 18.3 | 12.7 / 19.5 | 720/720 (100.0%) | 13.9 / 26.1 | 1,025/1,080 (94.9%) |
| Latty before | 32.4 / 41.7 | 41.7 / 48.3 | 718/720 (99.7%) | 39.4 / 46.1 | 946/1,080 (87.6%) |
| Ghostty | 9.8 / 15.2 | 12.8 / 18.7 | 705/720 (97.9%) | 15.8 / 22.4 | 882/1,080 (81.7%) |
| Alacritty | 10.8 / 15.9 | 11.7 / 16.1 | 720/720 (100.0%) | 10.0 / 16.7 | 903/1,080 (83.6%) |
| Rio | 11.0 / 17.7 | 18.7 / 24.4 | 720/720 (100.0%) | 27.7 / 35.4 | 1,028/1,080 (95.2%) |
| WezTerm | 23.8 / 32.7 | 25.3 / 34.1 | 512/720 (71.1%) | 19.8 / 28.6 | 362/1,080 (33.5%) |

### Output and startup

Median rates in MiB/s across 24 batches per case. The query column is the median of
1,536 verified position replies. Smaller times and larger throughput are better.

| Terminal | ASCII | Styled logs | TUI | Query (µs) | Launch (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Latty | 192.6 | 203.7 | 164.6 | 17.25 | 172.0 |
| Latty before | 187.5 | 189.0 | 153.8 | 12.46 | 176.5 |
| Ghostty | 338.6 | 216.0 | 179.9 | 20.67 | 222.0 |
| Alacritty | 144.0 | 126.8 | 148.7 | 21.96 | 241.0 |
| Rio | 153.7 | 137.3 | 113.2 | 21.04 | 236.0 |
| WezTerm | 36.0 | 21.4 | 40.4 | 3881.40 | 155.0 |

### CPU and memory

Median whole-app CPU in ms per second of scheduled output, idle CPU as a fraction of
one core, and total resident memory in MiB. Each build contributes six samples per column.

| Terminal | One row at 60 Hz | Full at 60 Hz | Full at 120 Hz | Idle CPU | Idle RSS | Final RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Latty | 277.5 | 325.0 | 413.3 | 0.50% | 157.7 | 213.2 |
| Latty before | 297.5 | 472.5 | 523.3 | 0.50% | 156.6 | 215.2 |
| Ghostty | 117.5 | 197.5 | 300.0 | 0.50% | 127.1 | 194.1 |
| Alacritty | 137.5 | 145.0 | 120.0 | 0.00% | 102.2 | 137.5 |
| Rio | 100.0 | 227.5 | 383.3 | 0.00% | 102.9 | 122.4 |
| WezTerm | 175.0 | 247.5 | 286.7 | 0.00% | 120.5 | 213.3 |

## What changed in Latty

- The [engine](../crates/latty-engine/src/inbox.rs) puts backpressure on the PTY reader.
  It feeds the first read directly into libghostty-vt, then combines output already queued.
  A command or close ends the batch. A separate [writer](../crates/latty-engine/src/pty/writer.rs)
  lets the engine drain the echo while a large paste is still going in.
- The [frame clock](../crates/latty-engine/src/pace.rs) gives consecutive visible PTY
  updates up to 2.78 ms of flexibility while preserving the 120 Hz schedule.
  [The protocol](protocol.md#scheduling-and-flow-control) describes the minimum
  spacing and how the engine handles late wakes and hidden tabs.
  A large PTY read can leave part of a screen rewrite in transit. The first batch can
  allow 0.2 ms for its tail so it does not spend an entire frame on the first part.
  An idle key that leaves the screen alone leaves room for the shell’s reply. A vectorized
  search identifies possible ends of shell integration commands, including split terminators.
- [Mirin and Sumi](../../mirin/docs/metal/engine.md#presenting-a-changed-window-on-macos)
  wake dirty windows on the main queue and acquire a Metal drawable when there is a frame
  to present. A fixed-cell Menlo grid can reuse glyph positions even when its values change.
  Sumi also reuses the rounded clip while bounds and scale stay the same within a
  single retained drawing. A nested drawing calculates its own clip.
  See the [stage replay](performance.md) for separate CPU timings and glyph comparisons.

## Pressure inside the engine

[Six paired trials per change](benchmarks/pressure.md) measured control latency, throughput
and peak RSS under load. Each updated engine also had to echo a 2 MiB paste and the final key.

## Machine and builds

On 18 December 2026 (local time) we used one Apple M3 Pro Mac, 36 GiB RAM, macOS 27.0.1 arm64,
a 2× display with a 120 Hz maximum, Bun 1.4.0, React 19.3.1 and Rust 1.99.0.
All six builds ran at **93 × 23** and **172 × 43** with Menlo 13. Each app resolved its
own line height, fallback fonts, padding, scrollback and renderer settings. We matched
terminal cells. Pixel counts and work performed per frame can differ. The test runs
on the local machine, without a login shell workload, shell integration or a remote
connection.

| Build | Source |
| --- | --- |
| Latty before | Engine at `44b0d86`, Mirin host at `fa56726f` |
| Latty | Engine at `81fee2f`, Mirin host at `cefe1086` |
| [Ghostty 1.4.0](https://release.files.ghostty.org/1.4.0/Ghostty.dmg) | macOS release |
| [Alacritty 0.17.0](https://github.com/alacritty/alacritty/releases/tag/v0.17.0) | macOS release |
| [WezTerm 20240203-110809-5046fc22](https://github.com/wezterm/wezterm/releases/tag/20240203-110809-5046fc22) | Stable macOS release |
| [Rio 0.5.32](https://github.com/raphamorim/rio/releases/tag/v0.5.32) | macOS release |

We checked the downloads against the SHA-256 values in the corresponding Homebrew
casks and verified bundle integrity. Both Latty builds used the same production Bun
entry point. The raw desktop header records the executable, probe, host, engine,
entry file, TypeScript source and observer digests. It identifies these local
builds even if a later rebuild changes a hash.

## How the tests work

In the six-build run, every build takes each launch position and follows each peer
once. Each archive starts with a header and lists the trials in launch order.
The [driver](../scripts/bench/terminals.ts) starts its [probe](../crates/latty-engine/examples/terminal_probe/main.rs)
in a temporary home and config. The terminal has two seconds to register with macOS
and take focus before warmup. The probe checks the grid at launch and between phases.
The run stops on an invalid trial. A focus check never reactivates a window.

### Keys and frames

The optional [window observer](../scripts/bench/terminals/observe.swift) uses a
[ScreenCaptureKit window filter](https://developer.apple.com/documentation/screencapturekit/sccontentfilter/init(desktopindependentwindow:))
for the single new window owned by the target PID. It reads a row of coloured cells
in memory, checking two guards, a nine-bit ID and parity. Only IDs, counters and
timestamps are retained. Frames without a readable ID, including capture startup,
increment the invalid counter. Consecutive copies of an ID count once.

- **Typing** starts immediately before posting a synthetic key directly to the
  benchmark process. After each visible acknowledgment the next delay varies between
  47 and 87 ms. The raw PTY records receipt, writes a new marker and records write
  completion. The endpoint is the first matching [compositor display time](https://developer.apple.com/documentation/screencapturekit/scstreamframeinfo/displaytime)
  on the same Mach clock. The observer arrival time provides an ordering check.
  We post 30 keys at rest, then 30 during 60 Hz output. `--busy-hz=120` changes
  the rate. `--busy-hz=both` tests 60 Hz then 120 Hz in the same window.
  Missing acknowledgments, focus loss and clock reversals fail the visual test.
- **Redraws** use prebuilt packets and absolute deadlines. The probe writes 120
  single-row changes and 120 full-screen changes at 60 Hz, then 180 full screens
  at 120 Hz. Every packet ends with a marker. Delay runs from write start to the
  first observation of that ID. Coverage divides the observed count by all scheduled
  IDs. A missed ID has no measured delay. Coalescing, the compositor and the observer
  can all affect coverage. A marker alone cannot verify the other glyphs in a frame.
  The fixed time comparison counts all scheduled updates seen within 1/60 s of
  the write. It uses that same time budget at both input rates.
- [Latency by launch](../scripts/bench/terminals/latency.ts) separates key delivery
  to the running program from its echo reaching the compositor. For redraws it
  includes every PTY write in the producer statistics, even if no matching
  marker appeared. A long write can include time blocked by the terminal.
  `writeInterval` measures consecutive start times. `intervalError` gives
  their absolute difference from the target interval. This catches a writer
  alternating short and long gaps even when its average rate is on target.
  The probe records actual starts on an absolute schedule. Subtract each
  scheduled offset, then subtract the earliest remaining timestamp. This is
  a lower bound on start lateness because even the earliest write may have
  started late. The report counts writes and starts that exceeded one update
  period at each rate. No slow samples are removed from the comparison.
- The software path excludes a physical keyboard, panel scanout and pixel response.
  A display’s maximum refresh rate does not guarantee a fixed refresh interval.
  The observer adds work even though its CPU time is excluded from the app total.

### Parser, startup and resources

The probe uses raw mode. It sends a character followed by a
[cursor position request](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html)
and verifies the position in the reply. This fence measures progress through the input
stream. Displaying every intermediate state would be a different workload.
The bulk cases follow the separate-workload approach of
[Alacritty’s vtebench](https://github.com/alacritty/vtebench) with our own payloads.

- **Launch** starts immediately before spawning the app and ends at the first verified
  reply at the requested grid size. It includes PTY setup. Timing uses the wall clock
  at millisecond precision. Filesystem and OS caches remain warm between trials.
- **Queries** use 16 warmups and 256 verified round trips, alternating two positions.
- **Bulk** uses ASCII build logs, styled Unicode test output and an alternate-screen
  TUI with changing counters. Each case warms up once and times four batches of at
  least 4 MiB with a trailing fence. MiB/s divides actual payload bytes by elapsed
  time and 1,048,576. Payload construction happens outside the timed section.
- **Resources** use `ps` snapshots for the app and its descendants, excluding the probe
  and its children. Latty includes Bun, the host and the engine. GPU work, WindowServer
  and the observer are outside these totals. RSS can double-count shared pages. Idle
  sampling lasts two seconds after 1.25 seconds of warmup. CPU time has 10 ms
  resolution. Redraw CPU includes 60 ms of lead time, a 140 ms drain and sampling
  overhead, divided by the scheduled stream duration. Treat small differences cautiously.
- The charts pool samples across runs. Each tick represents one run’s median. For
  coverage the ticks give individual run percentages. The CLI table and chart pool
  actual counts. The metrics JSON includes the median run percentage as well.
  The 95th percentile uses nearest rank. The measurements describe this display,
  operating system and workload. The experiment does not measure power
  consumption, GPU time or Linux performance.

## Reproduce

Use a quiet local macOS 14+ session with Xcode command line tools. Follow the
[setup guide](../README.md#build). Save the two earlier release binaries before
building the current ones. Use absolute paths for `BASE_ENGINE` and `BASE_HOST`.

```sh
bun install --frozen-lockfile
bun run libghostty
cargo build --release --locked --bin latty-engine --example terminal_probe
(cd ../mirin/crates/mirin-metal && cargo build --release --locked --bin mirin-metal-host)
cargo test --locked --example terminal_probe
```

Place trusted Ghostty, Alacritty, WezTerm and rio app bundles in `$APPS` or use
`/Applications`. The driver launches the bundles directly. It only closes the processes
it started. Keep the desktop available and do not type in, move or resize test windows.

The default parser run requires no window observer. **Visual mode** takes foreground
focus repeatedly and needs existing macOS Screen Recording and event posting permissions.
It posts only to the target PID after verifying its marker. It fails if permission is
missing. No screenshots, keyboard content or shell history go into the report.

```sh
export LATTY_BASE_ENGINE="$BASE_ENGINE" LATTY_BASE_HOST="$BASE_HOST"
bun scripts/bench/terminals.ts --apps="$APPS" --terminals=latty,ghostty \
  --quick --out=/tmp/latty-pilot.json
bun scripts/bench/terminals.ts --apps="$APPS" --rounds=6 --visual \
  --terminals=base,latty,ghostty,alacritty,wezterm,rio --out=/tmp/latty-run.json
bun scripts/bench/terminals/metrics.ts /tmp/latty-run.json
bun scripts/bench/terminals/report.ts /tmp/latty-run.json /tmp/latty-report.html
bun scripts/bench/pressure.ts "$BASE_ENGINE" target/release/latty-engine 6
```

Omit `base` and both environment variables to compare just the five apps. For an odd
number of builds use twice as many rounds as builds to balance the preceding program.
Use `--visual-only` for just the window phases. Use `--steady` alone for two ten-second
phases at 60 Hz, one at 120 Hz and five quiet seconds. This activates and checks the
window without capturing it or sending keys. Combine the flags to measure both.
See [CPU and memory](benchmarks/resources.md) for `--resources`, `aot` and the sustained 120 Hz test.
Use `--quick` to check setup without those long measurements. Each run needs a new
output path. A completed trial is saved atomically. A measurement that fails
validation is written alongside it as `*.rejected-*.json` and never enters
the score. To continue a run, repeat it with `--resume`. Mismatched builds,
options, order or a completed report are rejected. Avoid combining different display
setups. Rio uses logical pixels. If the probe rejects its grid, adjust
`LATTY_RIO_WIDTH` and `LATTY_RIO_HEIGHT` for the display and check again.

Pass the [large window run](benchmarks/README.md#window-dimensions) after the HTML output
path to include both window sizes. Select any terminal name to compare with Latty.

### Time keys, wheel and drags

[`input.ts`](../scripts/bench/input.ts) compares inputs in one launch, each at rest and during
full-screen output at 120 Hz.

| Phase | Input | Gap after the last echo |
| --- | --- | ---: |
| `keys` | a key | 48–86 ms |
| `lone` | a key | 302–420 ms |
| `wheel` | one wheel notch, up then down | 48–86 ms |
| `drag` | a move with the button held, left then right | 48–86 ms |

The [probe](../crates/latty-engine/examples/terminal_probe/input.rs) turns on mouse reporting,
so a notch or a drag reaches it through the PTY like a key. It answers each one with the next
marker. This does not time Latty's own scrollback or selection. Real drags and touchpad scrolling
send events faster, and Mirin repeats a held drag every 16 ms, which these events do not trigger.

Every phase opens with a 400 ms pause, so its first input is not scored. The order of the
phases rotates, and eight rounds put each phase in every place once. The [poster](../scripts/bench/terminals/input.swift)
sends events to Latty's process alone and never moves the pointer. It uses two private CoreGraphics
details to address mouse events to a window, and stops if macOS no longer offers them.

```sh
export LATTY_AOT="$APP/latty" LATTY_ENGINE="$APP/latty-engine" LATTY_METAL_HOST="$APP/mirin-metal-host"
bun scripts/bench/input.ts --rounds=8 --out=/tmp/latty-input.ndjson
bun scripts/bench/terminals/input-timing.ts /tmp/latty-input.ndjson
```

Add `--builds=aot,base` and the `LATTY_BASE_*` variables to compare two builds. `--phases` limits a
comparison to the phases it needs, such as `--phases=keys-120,wheel-120,drag-120`.

### Count what scrolling and dragging cost a stream

`--test=stream` numbers every update of a 4.5-second full-screen stream at 120 Hz and counts the
ones that reach the screen. Each launch runs the stream three times, in rotating order.

| Phase | Events, about 110 a second |
| --- | --- |
| `still` | none |
| `scroll` | precise two-way scrolling, as from a trackpad |
| `drag` | a held button moving across the window and back |

The [probe](../crates/latty-engine/examples/terminal_probe/stream.rs) reads the mouse reports and
does nothing with them, so the phases differ in their input alone. The report gives missed updates
in percent, gaps over 20 ms per second, the mean delay from write to screen, and CPU for the app and
its host. The capture runs throughout, so compare the CPU of two builds, not its absolute value.

```sh
bun scripts/bench/input.ts --test=stream --builds=aot,base --rounds=12 --out=/tmp/latty-stream.ndjson
bun scripts/bench/terminals/stream-timing.ts /tmp/latty-stream.ndjson
```

### Audit or archive a run

```sh
bun scripts/bench/terminals/report.ts docs/benchmarks/macos-2026-12-18.ndjson --check \
  docs/benchmarks/wide-2026-12-18.ndjson
bun scripts/bench/terminals/metrics.ts docs/benchmarks/macos-2026-12-18.ndjson
bun scripts/bench/terminals/latency.ts docs/benchmarks/macos-2026-12-18.ndjson
bun scripts/bench/terminals/archive.ts /tmp/latty-run.json > /tmp/latty-run.ndjson
```
