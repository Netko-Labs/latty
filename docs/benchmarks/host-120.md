# How close can Latty get to 120 Hz?

[Explore the 10-second runs and terminal rankings](host-120.html)

The map opens on the [grouped build](row-groups.md) with a newer Rust host.
Choose **Earlier build** to inspect the trials below. Each comparison uses
its own baseline launches. In the grouped study, **One row per grid**
isolates React changes and **Earlier Rust host** isolates the renderer.

The [direct host test](#the-host-on-its-own) replays a recording. The
[live comparison](#live-latty) starts at a PTY write and includes the
engine and the React app. The answers differ because the engine can
combine several chunks of PTY output before it sends a frame.

## Five terminals

All five ran the same screen updates in each window size. Each started
in each position once across five rounds. The observer followed 6,000
writes per program per size in the [wide](terminal-wide-2026-12-19.ndjson)
and [default](terminal-small-2026-12-19.ndjson) runs. The other builds were
Ghostty 1.4.0, Alacritty 0.17.0, WezTerm 20240203-110809-5046fc22 and Rio 0.5.32.

| Cells | Terminal | Seen/s | Within 16.67 ms | Median / p95 ms | Idle / busy key ms | CPU ms/s | RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Rio | 119.66 | 0.18% | 29.83 / 34.24 | 13.96 / 22.67 | 362.0 | 106.4 |
| 172 × 43 | Latty | 118.62 | 1.67% | 27.64 / 30.29 | 11.89 / 11.67 | 413.0 | 160.5 |
| 172 × 43 | Ghostty | 112.00 | 19.72% | 18.88 / 22.67 | 19.93 / 19.42 | 387.0 | 133.5 |
| 172 × 43 | Alacritty | 101.90 | 72.05% | 13.05 / 18.71 | 11.28 / 11.32 | 204.0 | 107.4 |
| 172 × 43 | WezTerm | 39.24 | 4.93% | 21.88 / 29.13 | 30.41 / 43.06 | 369.0 | 293.4 |
| 93 × 23 | Latty | 119.10 | 38.15% | 19.59 / 26.42 | 11.66 / 11.04 | 307.0 | 151.8 |
| 93 × 23 | Rio | 114.96 | 11.45% | 26.01 / 31.97 | 13.98 / 22.54 | 304.0 | 104.7 |
| 93 × 23 | Alacritty | 114.46 | 88.47% | 11.05 / 17.95 | 10.91 / 10.86 | 143.0 | 103.9 |
| 93 × 23 | Ghostty | 102.96 | 32.15% | 17.72 / 23.16 | 19.49 / 19.62 | 311.0 | 130.9 |
| 93 × 23 | WezTerm | 39.94 | 12.48% | 20.91 / 25.10 | 30.70 / 38.83 | 279.0 | 213.4 |

Latty ranked second for both delivery and typing under load in the wide
window. In the default window it led on delivery and placed second for
typing under load. It placed fourth for p95 delay and memory on both
grids. CPU use ranked fifth in the wide window and fourth in the default.
The median gaps between visible updates were 8.33 and 8.32 ms.
At p95 the gaps were 9.03 and 9.87 ms. Delay from the write itself
varied much more. Only 100 wide and 2,289 default-size writes arrived
within two intervals. The independent Latty pairs below show how much
that fraction can change from run to run.

The five-way test uses `ps` for every app because macOS denied detailed
process counters for Ghostty. CPU and RSS include the app processes
and exclude the probe. We retained all completed foreground launches.
We repeated two default-size launches after the window lost focus.

## Live Latty

### Four pairs with sustained output

Each [wide](app-wide-2026-12-19.ndjson) and [default](app-small-2026-12-19.ndjson)
comparison alternates which build goes first. The starting build uses the
original host and engine. The other combines the compact host with the
adjusted engine. The table shows medians without window capture at 120 Hz.

| Cells | Host CPU ms/s | Host G instructions/s | Host M cycles/s | App CPU ms/s | App RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | 282.4 → 241.3 | 2.235 → 1.485 | 639 → 452 | 432.7 → 437.0 | 163.4 → 161.7 |
| 93 × 23 | 217.1 → 180.8 | 0.894 → 0.684 | 404 → 412 | 315.7 → 276.8 | 151.9 → 150.2 |

Rust host CPU fell in **all eight pairs**, by 14.6% on the wide grid
and 16.7% on the default grid at the median. On the wide grid, driver CPU
rose from 93.5 to 121.9 ms/s and engine CPU from 57.3 to 72.2 ms/s. That
left app CPU 1.0% higher. On the default grid the app saved 12.3%,
although host cycles rose 1.9%. At 60 Hz the app used less CPU at both
sizes, from 287.0 to 266.6 and from 213.0 to 196.8 ms/s.

| Cells | IDs seen / 4,800 | Updates/s | Within 16.67 ms | Median / p95 ms | Idle / busy key ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | 4,495 → 4,586 | 112.38 → 114.65 | 59.8% → 46.2% | 14.16 / 21.30 → 19.70 / 29.16 | 10.84 / 11.77 → 11.45 / 12.39 |
| 93 × 23 | 4,552 → 4,732 | 113.80 → 118.30 | 71.5% → 52.5% | 11.90 / 20.54 → 16.12 / 25.93 | 10.94 / 12.00 → 11.69 / 12.19 |

The adjusted build showed more updates per second. It also took longer
to show them. Only one update on the wide grid and 510 on the default
grid arrived within 8.33 ms. Wide-window launch medians ranged from
11.04 to 28.48 ms.
The short pilot below missed this variation. Focus changes interrupted
six wide and five default-size attempts. We repeated the interrupted
launches and kept every completed foreground trial. Other desktop
activity can still affect the results.

### First live comparison

The [first wide-window comparison](rust-wide-2026-12-19.ndjson)
used the intermediate host. Its Rust process used less CPU in all four
pairs at 120 Hz, with the median dropping from 207.3 to 178.6 ms/s.
The median instruction rate fell from 2.216 to 1.452 billion/s.
The driver and engine used more CPU, leaving app CPU almost unchanged
at 350.7 and 349.0 ms/s. Total app RSS went from 163.6 to 159.8 MiB.
The observer matched 4,522 and 4,526 IDs out of 4,800, or 113.05
and 113.15 per second. The display test still had room to improve.

### What changed in the engine

The engine used to start a fresh 8.33 ms interval on every wake. Small
timer delays then accumulated across a stream. The new clock recovers
up to 0.45 ms of that delay after drawing a visible PTY frame. It resets
after a delay over 1.2 ms and keeps the full interval for hidden work
and updates from app commands alone. It never spins while it waits.

In the [wide](pace-wide-2026-12-19.ndjson) and [default](pace-small-2026-12-19.ndjson)
pilots we held the compact host fixed, changed only the engine and ran
two pairs in opposite orders. Each engine received 2,400 full-screen
updates per size. Values show original → adjusted. Delays are in ms.

| Cells | Updates/s | Median | p95 | Within 16.67 ms | Idle key | Key under load |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | 113.10 → 118.45 | 12.06 → 11.85 | 19.61 → 13.51 | 79.8% → 97.9% | 10.72 → 11.22 | 11.39 → 11.01 |
| 93 × 23 | 112.30 → 119.20 | 11.16 → 12.12 | 17.42 → 14.44 | 88.3% → 99.2% | 11.38 → 10.58 | 12.12 → 11.23 |

On the smaller grid the median wait grew by 0.96 ms while p95 fell by
2.98 ms. The fraction seen within one interval fell from 20.4% to 8.6%.
The observer saw more of the scheduled IDs within two intervals at both
sizes. The wide-window median for a key at rest rose by 0.50 ms. Each
key result here includes just 60 events, so these small differences
deserve a separate check.

## The host on its own

We replayed the same full-screen patches against three Mirin builds in
two separate four-pair trials. The CPU and memory figures come from the
capture-free pass. The other columns come from the window observer.

| Trial | Host | CPU ms/s | Billion instructions/s | Million cycles/s | RSS MiB | IDs seen / 4,800 | Within 16.67 ms | Median / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [First](host-direct-2026-12-19.ndjson) | Starting | 298.7 | 2.278 | 880 | 106.3 | 4,800 | 66.5% | 15.02 / 19.24 |
| First | Intermediate | 323.0 | 1.453 | 840 | 104.7 | 4,800 | 60.0% | 15.98 / 23.88 |
| [Repeat](host-repeat-2026-12-19.ndjson) | Starting | 275.9 | 2.277 | 841 | 106.1 | 4,800 | 62.0% | 15.47 / 18.84 |
| Repeat | Compact | 216.9 | 1.419 | 523 | 104.0 | 4,799 | 99.3% | 13.49 / 15.61 |

The starting host was already capable of showing 120 updates/s on this
recording. The compact host used **21.4% less CPU** in the repeat,
winning three of four pairs. Its cycle count fell 37.8%. The observer
matched 4,799 distinct IDs, an average of **119.975/s**.
In its first launch, the driver started write 447 11.39 ms late. Write 448
followed just 0.21 ms later and was the only ID missing from capture.
We counted it as missed. No other write in either trial ran a full
interval late.

The intermediate host had **8.1% higher CPU** and a slower p95 in the
first trial, even though it retired 36.2% fewer instructions. CPU time
varied even for the same starting binary. Compare within each trial.
The difference between the two trials includes scheduling and machine
conditions as well as code changes.

The [headless replay](https://github.com/Netko-Labs/mirin/blob/main/docs/metal/engine.md#from-a-patch-to-a-new-scene)
isolates the code change further. On this Mac it measured 1.154, 0.686
and 0.616 ms for a patch to reach a complete scene on the three builds.
The intermediate and compact hosts share the same decoder. Most of the
additional saving came from drawing.

## Builds

| Label | Mirin revision | Host SHA-256 prefix |
| --- | --- | --- |
| Starting | `79a0fa17` | `97f6adbf4294` |
| Intermediate | `bf4d5851` | `f1daa63b2c10` |
| Compact | `7a506b11` | `e202aba5fc0c` |

Latty `c1d03c8` added the [long test](../../scripts/bench/terminals.ts).
The compiled driver from `5d4534d` (`d84526ee5b3e`) is the same in every
live Latty run. The host comparison kept the original engine
(`33b5f3a8a611`). The pacing pilot used a test build (`7210cb3174b9`).
The final comparison uses the release engine from `f1bed8d`
(`14445482c559`) with the compact host. The Linux fallback fix at
`3b180042` produced an identical macOS host. The archives contain the
full hashes. Both engines generated the same 16,047,502-byte direct
input file. Its SHA-256 starts with `147423e3c52d`.

## What the measurements cover

We used an Apple M3 Pro with 36 GB of memory, macOS 27.0.1, a 2×
120 Hz display, Rust 1.99.0 and Bun 1.5.0. Each trial uses a newly
launched process. The live runs use Latty’s production React executable
and its real PTY with libghostty-vt. The row pattern mixes box-drawing
characters, ASCII counters, colours and double-width Han characters.

**Direct playback** sends previously recorded patches to a standalone
Mirin host in a 1410 × 808 window. The recordings below predate
[row grouping](../performance.md#row-groups) and use 43 one-row grid updates.
For newer recordings, the runner restores layout changes before starting
the clock and replaces row 21 inside its grid.
The middle row carries an ID. Absolute Mach deadlines space the writes
at 120 Hz. The runner measures CPU with an additional pass in the same
process after capture stops. This isolates the host and excludes React,
terminal parsing and PTY scheduling.

**Live Latty** measures a 93 × 23 grid at 760 × 480 points and a 172 × 43
grid at 1386 × 840 points. Each launch starts with a ten-second warmup.
The two measured streams run for ten seconds each at 60 and 120 Hz.
A five-second quiet period follows. The observer starts afterwards. It
posts 30 targeted keys at rest and 30 under load, then watches 800 row
updates, 800 full screens at 60 Hz and 1,200 full screens at 120 Hz.

**CPU and memory** use the median of launch readings. For sustained
output, CPU time includes the short drain at the end of each workload
and is divided by ten scheduled seconds. One whole CPU core would use
1,000 ms/s. The app total is summed within each launch, so per-process
medians need not add to it. RSS is resident memory. Physical footprint
is a separate macOS measure. Both are end-of-phase values in MiB.
Instruction and cycle counts cover the same ten seconds as the CPU
samples. CPU time can increase even when cycle counts fall, for
example if the process runs at a lower clock speed. These counters
do not tell us which cores ran the workload or how much power it used.

**Delivery** counts IDs once, at the first matching compositor timestamp.
This measures a captured window. Panel response adds further delay. Capture can
miss a presented update. Each long run uses 12 ID bits, parity and two
colour guards. The clock starts just before sending a patch or writing a
PTY packet. Key latency starts at the targeted event post. Median and p95
delay pool the observed IDs. Percentages within a deadline include missed
IDs in the denominator. A 120 Hz interval is 8.33 ms. Showing a new frame
every interval can still leave a queue of older frames.

## Repeat the comparisons

Follow the [desktop setup](../terminals.md#reproduce) on a 120 Hz Mac
and the [build steps](README.md#reproduce-the-desktop-runs). Build the
Mirin hosts with `cargo build --locked --release --bin mirin-metal-host`
from `crates/mirin-metal` at the revisions above. Save the starting
host as `$BEFORE_HOST`, the compact one as `$AFTER_HOST` and the
original Latty engine as `$BEFORE_ENGINE`. Use absolute paths.
Run the commands below from the Latty root after `bun run build:app`.

```sh
export NODE_ENV=production
export LATTY_AOT="$PWD/target/app/latty" LATTY_BASE_AOT="$PWD/target/app/latty"
export LATTY_ENGINE="$PWD/target/app/latty-engine" LATTY_BASE_ENGINE="$BEFORE_ENGINE"
export LATTY_METAL_HOST="$AFTER_HOST" LATTY_BASE_HOST="$BEFORE_HOST"
out=$(mktemp -d)
cargo build --locked --release --example terminal_probe
bun scripts/bench/driver.tsx 64 "$out/mixed.ndjson" --mixed
for version in after before before after after before before after
do
  host="$BEFORE_HOST"
  if [ "$version" = after ]
  then
    host="$AFTER_HOST"
  fi
  bun scripts/bench/host.ts "$host" "$out/mixed.ndjson" >> "$out/host.ndjson" || exit 1
done
bun scripts/bench/terminals/host-results.ts "$out/host.ndjson"

for grid in wide small
do
  if [ "$grid" = wide ]
  then
    cols=172 rows=43
    export LATTY_BENCH_SIZE=1386x840 LATTY_RIO_WIDTH=1384 LATTY_RIO_HEIGHT=700
  else
    cols=93 rows=23
    unset LATTY_BENCH_SIZE LATTY_RIO_WIDTH LATTY_RIO_HEIGHT
  fi
  bun scripts/bench/terminals.ts --visual-only --long-visual --steady --resources \
    --terminals=base,aot --rounds=4 --cols="$cols" --rows="$rows" \
    --out="$out/app-$grid.json" || exit 1
  bun scripts/bench/terminals.ts --visual-only --long-visual --steady --apps="$APPS" \
    --terminals=aot,ghostty,alacritty,wezterm,rio --rounds=5 --cols="$cols" --rows="$rows" \
    --out="$out/terminal-$grid.json" || exit 1
  for run in app terminal
  do
    file="$out/$run-$grid"
    bun scripts/bench/terminals/archive.ts "$file.json" > "$file.ndjson" || exit 1
    bun scripts/bench/terminals/rank.ts "$file.ndjson" || exit 1
  done
done
bun scripts/bench/terminals/host-study.ts \
  "$out/app-wide.ndjson" "$out/app-small.ndjson" \
  "$out/terminal-wide.ndjson" "$out/terminal-small.ndjson" > "$out/host-120.html"
```

For host-only changes set both engine variables to the same binary.
The first direct trial used the intermediate host and reversed the order
shown above. To repeat just the pacing test, keep both hosts fixed at
the compact build, use two rounds and omit `--steady`. For the five
terminals, point `$APPS` at the directory containing their app bundles.

The [ranking command](../../scripts/bench/terminals/rank.ts) defaults to
observed updates per scheduled second. Pass `within`, `p50`, `p95`, `gap`,
`gap99`, `complete`, `key`, `busy`, `cpu` or `rss` after the archive to
rank by one column. The gap columns give p95 and p99 time between
successive observed IDs in one launch. A missed ID lengthens the gap.
For `--long-visual`, `complete` counts blocks with all 120 writes seen.
Equal values share a rank before rounding. Read all counters
with `bun scripts/bench/terminals/metrics.ts "$out/app-wide.ndjson"`.

The HTML file works offline. Select a second to inspect both terminals
at that point. Run `bun scripts/bench/terminals/host-study.ts --check`
without paths to verify all twelve archives. The command above accepts four
paths per study, earlier first, then row comparisons and host swaps in grid order.

Use `--resume` with the same arguments if the desktop loses focus during
a live comparison. The runner validates the completed prefix, order,
workloads, tools and build hashes before adding a launch. Leave the
benchmark window in front. The observer discards screenshots after
decoding markers. The archives contain times, IDs and counters.
