# Replaying Latty

For end-to-end typing, redraws, throughput and memory across several terminals, see the
[desktop comparison](terminals.html) and [its protocol](terminals.md). The replay isolates
individual stages of that path.

The [interactive study](https://github.com/Netko-Labs/mirin/blob/main/docs/metal/latty.html) in Mirin has
the terminal mockups and the measurements below. These workloads exercise parts of a single
terminal window. CPU time to build a frame excludes the compositor and display.

## Row groups

On a native grid, Sumi retains up to eight rows in one view. The store compares row
identities after unchanged content has been filtered out. Two consecutive changes to
at least three quarters of the same group let those rows share a grid. A sparse edit
splits just that group, sending at most eight rows for a one-line change. Further
single-row edits send one row each. Moving the cursor sends no grid data. At 172 × 43,
continuous redraws use six grid sets. The earlier results below used 43.
See [paired measurements](benchmarks/row-groups.md) for host CPU and delivery and
[frame deadlines](benchmarks/frame-deadlines.md) for what happens during a PTY write.

## Repeat the comparison

Use a local desktop session. Build the previous and current Mirin hosts in release mode.
Keep both binaries. Set `REFERENCE` and `HOST` to their absolute paths. The reference host
must support text grids, patches and settling. From the Latty checkout run

```sh
bun install --frozen-lockfile
bun run libghostty  # once per checkout
cargo build --locked --release
bun scripts/bench/compare.ts "$REFERENCE" "$HOST" 4 60
bun scripts/bench/visibility.ts 60
NODE_ENV=production bun scripts/bench/smoke.tsx "$HOST"
cargo test --locked --release --bin latty-engine frame::replay -- \
  --ignored --nocapture --test-threads=1
```

The comparison alternates run order, verifies the captured inputs and checks each workload's
glyph-inclusive scene sequence before timing. It exits on a mismatch. It reports the median
of each run's nearest-rank p50 and p95 as JSON. Its arguments after the binaries are the run
count and samples per workload. Use an even sample count of at least four. The smoke test
launches a real PTY and drives a window through Activity, Find, command copying, keyboard
input and drag selection. Closing Activity must keep the viewport and send no replacement
text grids. In a second tab, it waits for a background request, inspects it, then jumps to
the original tab. Only an explicit key press may answer the question. The test uses its own
[program](../scripts/bench/smoke-program.ts), a second PTY running `/bin/cat` and an
in-memory clipboard. Neither tab runs a user shell or reads shell history.

To keep the raw data for inspection, run the steps separately.

```sh
out=$(mktemp -d)
export NODE_ENV=production
bun scripts/bench/driver.tsx 60 "$out/grid.jsonl"
bun scripts/bench/driver.tsx 60 "$out/views.jsonl" --views
bun scripts/bench/native.ts "$REFERENCE" "$out/grid.jsonl" --verify
bun scripts/bench/native.ts "$HOST" "$out/grid.jsonl" --verify
bun scripts/bench/native.ts "$REFERENCE" "$out/views.jsonl"
bun scripts/bench/native.ts "$REFERENCE" "$out/grid.jsonl"
bun scripts/bench/native.ts "$HOST" "$out/grid.jsonl"
```

The current fallback uses styled views with the new store and driver. A historical comparison
also needs Latty `13044c30` and Mirin `b64a09c2`. We built those sources separately, used the
same paint program, frame capture, driver and engine replay, and omitted the new
`GridSupport` wrapper in the earlier app. The earlier engine replay only needs the test
module registered in `frame.rs` and the `paint.ts` script. Capture the historical view trace
with that driver, then replay it on the earlier host. Use `LATTY_ENGINE` to select the engine
for each capture. Reinstall the local package copies after switching Mirin versions.

## Reading and drawing a screen with Bun 1.5

On 19 December 2026 we repeated the 172 × 43 workload on the same M3 Pro.
The reference was Latty `8e7c1e7` with Mirin `350d7b01`. The new build
used Latty `27823bd` with Mirin `10d9d709`, Rust 1.99.0 and Bun 1.5.0.
The [desktop measurements](benchmarks/resources.md) include the compiled
driver, which can be built with `bun run build:app`. The driver replay in
this section runs the source with `NODE_ENV=production`.

### VT processing and encoding

Each entry gives the median of six run medians and six run p95s in µs.
We alternated order across pairs. Each run discarded 20 warmups and
measured 200 updates. The timer includes applying the bytes to the VT,
extracting changed rows and serializing to JSON. It excludes the PTY,
the pipe to React and the window. See [the recorded runs](benchmarks/pipeline-2026-12-19.ndjson).

| Input | Original | Current | JSON bytes per update |
| --- | ---: | ---: | ---: |
| One row | 4.295 / 4.520 | 2.170 / 2.335 | 381 |
| Plain screen | 161.830 / 169.835 | 68.580 / 73.980 | 9,325 |
| Styled screen, complete rows | 450.875 / 475.230 | 247.895 / 262.935 | 61,655 |
| Same styled screen, [templates](protocol.md#row-templates) | — | 185.210 / 194.565 | 16,211 |

The current engine reads ordinary scalar cells in bulk and keeps short
runs inline. Graphemes and colour-only cells retain the typed iterator.
Templates reduce repeated styling data on the engine-to-driver pipe.
For 60 updates including line endings, visible traffic fell from 3,699,360
to 972,720 bytes. Both hidden trials sent zero frames, reported all
60 progress events and restored the same final grid.

### Identical native commands

The [macOS replay](benchmarks/mac-replay-2026-12-19.json) reports the
median of four run medians and four run p95s in ms. The input was the
same stream of React patches for both release hosts. Parsing, PTY time
and display latency are outside the CPU construction time.

| Change | Mirin `350d7b01` | Mirin `10d9d709` |
| --- | ---: | ---: |
| Cursor | 0.340 / 0.405 | 0.340 / 0.410 |
| One row | 0.520 / 0.790 | 0.445 / 0.835 |
| Alternating screens | 2.170 / 2.365 | 1.620 / 1.940 |
| Unique full screens | 1.945 / 2.380 | 1.840 / 2.305 |

The repeating case gained the most. The single-row median improved and
its p95 rose by 0.045 ms. The separate scene checks compared 240 frames
including glyphs against the previous release host on each platform.
The [Linux ARM64 replay](benchmarks/wayland-replay-2026-12-19.json)
ran under nested Wayland with software rendering. We used it only for
correctness. Both platforms used the same input digest.

A separate [pressure test](benchmarks/pressure-2026-12-19.ndjson)
sent 134,259,300 bytes per trial in six alternating pairs. Median
throughput was 177.1 MiB/s before and 175.4 MiB/s after. Median peak
engine RSS was 3.84 and 3.92 MiB respectively. The program
also verified a complete 2 MiB bracketed paste and the following key.
The [procedure](terminals.md#reproduce) uses the engine directly.

## Memory after repeated output

The [interactive comparison](benchmarks/resources.html#recovery) includes
a separate test on the same Mac. We opened one 172 × 43 window per
build and kept it open for about three minutes. We sampled the idle
window, then sent eight bursts of 1,200 full screens at 120 Hz. Each
burst ended with a cursor query and five seconds of quiet. We continued
sampling every five seconds for a full minute after the last burst.
The chart shows scheduled time. Waiting for process counters and focus
checks adds a few seconds to the run.

We [recorded both sessions](benchmarks/recovery-2026-12-19.ndjson),
starting with compiled Latty and then running the original on Bun 1.4.
The compiled folder used the same engine as the main study,
a fresh build of the same driver and Mirin `79a0fa17`, which includes
the macOS close fix. The original used the same binaries and driver
sources as the main study. Each burst wrote 20,178,000 bytes. We checked
the dimensions and process identities and checked focus after each
sample. There was no screen capture or input injection.

| Sample | Original RSS | Compiled RSS | Original footprint | Compiled footprint |
| --- | ---: | ---: | ---: | ---: |
| Initial idle | 160.9 | 124.8 | 95.3 | 73.8 |
| After burst 1 | 251.7 | 162.8 | 265.5 | 237.1 |
| After burst 4 | 262.6 | 165.0 | 240.8 | 214.6 |
| After burst 8 | 263.4 | 165.4 | 239.8 | 214.1 |
| 5 s quiet | 263.4 | 165.4 | 128.4 | 134.9 |
| 10 s quiet | 263.3 | 165.4 | 128.2 | 122.9 |
| 15 s quiet | 262.8 | 164.8 | 127.5 | 102.1 |
| 30 s quiet | 262.8 | 164.8 | 127.5 | 102.1 |
| 60 s quiet | 262.7 | 164.8 | 126.3 | 102.1 |

All figures are MiB. The first burst raised the compiled app’s RSS by
38.1 MiB. The next seven added a total of 2.5 MiB. Its footprint stayed
near 102.1 MiB from the 15-second sample through the final sample.
The host accounted for 111.97 MiB of the 112.03 MiB drop after the last
burst. One session per build cannot establish a leak rate or predict
memory use over a full working day.

### Repeating the check

Follow [desktop setup](benchmarks/README.md#reproduce-the-desktop-runs)
from this checkout and rebuild the probe for the new mode. Use the same
environment variables for `prior`. Omit `LATTY_BENCH_SIZE` for 93 × 23.
The command also accepts `latty` and `base` for the two Bun 1.5 sources.
Run it in a desktop session and leave the window in front.

```sh
cargo build --release --locked --example terminal_probe
out=$(mktemp -d)
export LATTY_BENCH_SIZE=1386x840
bun scripts/bench/recovery.ts aot "$out/current.json"
bun scripts/bench/recovery.ts prior "$out/earlier.json"
bun scripts/bench/recovery.ts --check "$out/current.json"
bun scripts/bench/recovery.ts --check docs/benchmarks/recovery-2026-12-19.ndjson
```

## Two release replays

On 18 December 2026 we replayed the same grid recording on Mirin `fa56726f`
and `cefe1086`. The first check used Latty at `27cf35e`, Bun 1.4.0, React 19.3.1 and
Rust 1.99.0 on the M3 Pro Mac below. The four alternating rounds and 60
samples per case used the procedure above. The table gives the median of
run medians and the median of run p95s in ms. See the [replay results](benchmarks/replay-2026-12-18.json)
for patch and driver times. Each cell gives p50 / p95.

| 172 × 43 grid | Previous host (ms) | Updated host (ms) | Retained rows |
| --- | ---: | ---: | ---: |
| Cursor only | 0.340 / 0.415 | 0.345 / 0.410 | 43 |
| Last row | 0.545 / 0.790 | 0.515 / 0.760 | 42 |
| Two alternating screens | 1.870 / 2.080 | 1.930 / 2.390 | 0 |
| New values on every update | 2.850 / 3.360 | 1.225 / 2.050 | 0 |

We [repeated the replay](benchmarks/replay-120-2026-12-18.json) with
Latty at `81fee2f` after changing the engine’s frame interval. The hosts,
input digest and patch sizes were identical. The engine is outside the
timed portion. The differences between the two replays show how much
host timing can vary even on one machine.

| 172 × 43 grid | Previous host (ms) | Updated host (ms) | Retained rows |
| --- | ---: | ---: | ---: |
| Cursor only | 0.345 / 0.410 | 0.340 / 0.400 | 43 |
| Last row | 0.645 / 1.215 | 0.585 / 1.135 | 42 |
| Two alternating screens | 2.135 / 2.295 | 2.135 / 2.300 | 0 |
| New values on every update | 3.115 / 3.530 | 2.135 / 2.480 | 0 |

For continuously changing text the median fell by 57% in the first
replay and 31% in the second. On macOS the host can reuse verified
Menlo glyph positions while replacing letters and digits. Sumi also reuses
a rounded clip within one retained drawing. The earlier host already reused
shaped lines on alternating screens. That case was a little slower in
the first replay and tied at the median in the second. Both hosts received
43 operations and 81,271 bytes on every full update. Both verification
passes matched all 240 glyph-inclusive scenes.
We also verified 240 matching scenes in Linux ARM64 with Xvfb and Mesa
software rendering. The CPU numbers in this table come from macOS only.

## First grid rollout

Apple M3 Pro, macOS 27.0.1, Bun 1.4.0, React 19.2.8, Rust 1.99.0, 18 December 2026. A value
pair gives p50 / p95. Each stage was measured separately. Do not add percentiles across
stages or infer a display refresh rate from these timings.

### Background tabs

The visibility replay drives the same program in a real PTY twice. Each of 60 screen rewrites
also sends a progress report and a title. The driver waits for that title and a command reply
before the next rewrite. The visible run emitted 60 frames (3,699,360 bytes including line
terminators). The hidden run emitted none, then one 61,656-byte frame when shown. Both
delivered all 60 progress reports and produced the same final screen digest. The byte counts
exclude progress, title and control traffic. The terminal continues to parse PTY output while
hidden. These are counts, independent of the CPU timers below.

### Rust engine

Six release runs per version, 20 warmups and 200 measurements per workload. The timer includes
feeding the VT, extracting dirty cells, building spans and serializing the JSON. It excludes
PTY delivery and stdout. The row and plain cases are specific to the engine test.

| Workload | Earlier µs | Current µs | Mean bytes, both |
| --- | ---: | ---: | ---: |
| One short coloured row | 8.19 / 8.31 | 4.19 / 4.31 | 381 |
| Plain 172 × 43 | 337.96 / 350.88 | 163.55 / 169.98 | 9,325 |
| Styled 172 × 43 | 989.48 / 1,007.02 | 445.94 / 457.15 | 61,655 |

### React driver

The fixture paints two 172 × 43 screens through the real engine. Each row contains 28 coloured
runs followed by a wide character and a closing line glyph. The digest of the captured frame
pair was `8b3dfe4d31e9564414d2724165032bf958bf27c955829be25ca716c150d5dad6` in all 18 captures.
The stream changes the 28 values in every row for every update. A cursor move changes no rows.

The clock starts with frame JSON in Bun and stops at a stand-in transport receiving the patch.
It includes validation, updating the store, reconciliation and serialization. Six production
runs per variant discarded 12 warmups and measured 60 updates per case. Each update produced
one commit. The original mount occupied 480,700 bytes. The grid mount occupied 84,056 bytes.

| Workload | Earlier µs | Current fallback µs | Current grid µs | Ops, earlier → grid | Bytes, earlier → grid |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cursor | 40.44 / 66.92 | 22.98 / 50.87 | 25.36 / 54.65 | 2 → 2 | 349 → 341 |
| Last row | 84.15 / 103.25 | 78.71 / 96.54 | 44.96 / 66.04 | 28 → 1 | 4,707 → 1,901 |
| Alternating screens | 1,403.54 / 2,235.08 | 1,302.13 / 2,240.81 | 398.77 / 942.83 | 1,204 → 43 | 201,255 → 81,271 |
| Unique stream | 1,386.56 / 2,151.33 | 1,318.63 / 2,166.08 | 398.54 / 445.13 | 1,204 → 43 | 201,255 → 81,271 |

### Native CPU frame construction

Four runs per combination, in alternating order. A real 1,410 × 808 window settled after each
patch. Each run discarded the first 12 frames and timed 60 per case. The two rightmost columns
replay exactly the same wire data. Their 240 sampled scenes all matched in a separate run with
glyph tracing. The original view tree uses different primitives. Its scene hashes are not
comparable with those of a grid.

| Workload | Earlier views and host, ms | Grid on earlier host, ms | Grid on current host, ms |
| --- | ---: | ---: | ---: |
| Cursor | 0.47 / 0.57 | 0.36 / 0.43 | 0.35 / 0.42 |
| Last row | 2.03 / 2.41 | 0.95 / 1.73 | 0.59 / 1.26 |
| Alternating screens | 25.51 / 26.76 | 5.81 / 6.29 | 2.00 / 2.63 |
| Unique stream | 25.67 / 26.49 | 5.76 / 6.17 | 3.12 / 3.63 |

The repeated case benefits from shaped-line reuse. Changing every value still benefits from
fewer native nodes, sized-font reuse and glyph lookups shared within a draw. The small cursor
case keeps all 43 rows. The single-row case keeps 42. Neither full-screen case retains a row
from its immediately preceding frame. These timings describe one machine and synthetic
workloads. Linux display behaviour and input-to-photon latency need independent measurements.

A separate four-round replay after the change to Sumi’s text field caret matched another
240 grid scenes with the same PTY digest. Median CPU frame construction for the unique
stream was 5.80 ms on the earlier host and 2.92 ms on that build. The table above keeps
the full historical comparison together. Latty draws its own terminal cursor. No text
field was active in this replay.
