# Additional terminal runs

The [main comparison](../terminals.md) uses Latty’s normal 760 × 480 window.
Archive names use the local date in Bogotá. Timestamps in the raw files use UTC.
A [desktop comparison](macos-2026-12-18.ndjson) begins with the configuration and
binary digests, followed by one record per launch. Use the [interactive report](../terminals.html)
to see how much the measurements varied between launches.

## Raw trials

The `.ndjson` files are not in git. `bun run bench-data` fetches them into this
folder from the release that `bench-data.json` pins, so the links to them work in a
checkout and not on GitHub. To add trials, pack every `.ndjson` again, publish it and
update the pin:

```sh
COPYFILE_DISABLE=1 tar -czf latty-bench-data.tar.gz docs/benchmarks/*.ndjson
gh release create bench-data-DATE latty-bench-data.tar.gz --prerelease --title "Benchmark data, DATE"
shasum -a 256 latty-bench-data.tar.gz
```

The Latty commits these pages name come from before the trials left the history.
They are in the first release's `latty-original-history.bundle`:

```sh
curl -LO https://github.com/Netko-Labs/latty/releases/download/bench-data-2026-12-21/latty-original-history.bundle
git fetch latty-original-history.bundle feat/app:original-history
```

## Scrolling and dragging during 120 Hz output

`stream-timing-2026-12-30.ndjson` holds 12 pairs of launches from before and after
[Mirin #155](https://github.com/Netko-Labs/mirin/pull/155), with the window left alone,
scrolled and dragged. [Mirin’s latency study](https://github.com/Netko-Labs/mirin/blob/main/docs/metal/latty-latency.md#smoothness-and-cpu)
has the results. Print the numbers again with

```sh
bun scripts/bench/terminals/stream-timing.ts docs/benchmarks/stream-timing-2026-12-30.ndjson
```

## [Latency from the PTY to the compositor](latency.md) · [Compare five terminals](latency.html)

See [typing under load](latency-cadence.md), [stage timings](latency-stages.md) and [the method](latency-method.md). The [grouped row comparison](row-groups.md) follows the [first host study](host-120.md).
[Explore timing traces and rankings for both builds](host-120.html).
The [compiled driver measurements](resources.md) compare the original app on Bun 1.4
and 1.5, the updated source and the compiled driver. The
[interactive comparison](resources.html) includes a separate run against
four native terminals on both grids. It can show per-process costs,
individual launches and every scheduled full-screen marker. The tables
below refer to the earlier desktop study.

## Reproduce the desktop runs

Use a quiet macOS session. See [desktop setup](../terminals.md#reproduce)
for capture and targeted key permissions.

The original sources are Latty `8e7c1e7` and Mirin `350d7b01`. Build these
in a separate directory containing the sibling checkouts. Keep the earlier
`app`, `node_modules`, Rust engine and Rust host together. The updated
builds use Latty `d327b8b` and Mirin `10d9d709` with Dashi UI from
`c2d10ed0`. The package locks resolve React 19.3.1 and react-reconciler 0.33.0.
Both engines link the pinned libghostty-vt 1.1.0. We used Rust 1.99.0.
These trials predate a macOS fix that cancels a delayed activation
notification on close. A new build can have different executable hashes.
Use the report generator in the current checkout for the final step.

Run the [build instructions](../../README.md#build) in both directories.
Use Bun 1.4.0 for installing the old source tree and Bun 1.5.0 for the
current tree. The benchmark itself runs with Bun 1.5.0. Set `BEFORE` to
the directory containing the earlier `latty` and `mirin` folders, `BUN14`
to the earlier Bun executable and `APPS` to the directory containing
the [four macOS app bundles](../terminals.md). From the updated Latty checkout run

```sh
bun install --frozen-lockfile
bun run build:app
cargo build --release --locked --example terminal_probe
export LATTY_PRIOR_BUN="$BUN14"
export LATTY_BASE_APP="$BEFORE/latty/app/main.tsx"
export LATTY_BASE_ENGINE="$BEFORE/latty/target/release/latty-engine"
export LATTY_BASE_HOST="$BEFORE/mirin/crates/mirin-metal/target/release/mirin-metal-host"
export LATTY_ENGINE="$PWD/target/app/latty-engine"
export LATTY_METAL_HOST="$PWD/target/app/mirin-metal-host"
unset LATTY_AOT LATTY_BASE_AOT
out=$(mktemp -d)
for run in cost-wide cost-small field-wide field-small; do
  if [ "${run#*-}" = wide ]; then
    export LATTY_BENCH_SIZE=1386x840 LATTY_RIO_WIDTH=1384 LATTY_RIO_HEIGHT=700
    cols=172 rows=43
  else
    unset LATTY_BENCH_SIZE LATTY_RIO_WIDTH LATTY_RIO_HEIGHT
    cols=93 rows=23
  fi
  if [ "${run%-*}" = cost ]; then
    bun scripts/bench/terminals.ts --visual --steady --resources \
      --cols="$cols" --rows="$rows" --rounds=4 --terminals=prior,base,latty,aot \
      --out="$out/$run.json"
  else
    bun scripts/bench/terminals.ts --visual --steady --apps="$APPS" \
      --cols="$cols" --rows="$rows" --rounds=6 \
      --terminals=base,aot,ghostty,alacritty,wezterm,rio --out="$out/$run.json"
  fi
done
bun scripts/bench/terminals/resources.ts "$out/report.html" \
  "$out/cost-wide.json" "$out/cost-small.json" "$out/field-wide.json" "$out/field-small.json"
```

To recover from an interruption, repeat that command with `--resume`.
The runner checks executable hashes, driver sources, display, workload
and order. Run `bun scripts/bench/terminals/resources.ts --check` to
check the published chart against the archived trials.

## Time to show a full screen

A terminal can show fewer frames and still have a short median delay among
those it shows. As a second way to read the same trials, we counted every
full-screen marker that appeared within **1/60 second** of the write. The
denominator includes late and unseen markers. We chose this threshold after
looking at the delay and coverage results. It corresponds to the interval
between updates in the 60 Hz test and two intervals at 120 Hz. It says
nothing about actual monitor scanout.

| Terminal | 93 × 23 at 60 Hz | 93 × 23 at 120 Hz | 172 × 43 at 60 Hz | 172 × 43 at 120 Hz |
| --- | ---: | ---: | ---: | ---: |
| Latty | 625/720 (86.8%) | 670/1,080 (62.0%) | 536/720 (74.4%) | 480/1,080 (44.4%) |
| Latty before | 0/720 (0.0%) | 0/1,080 (0.0%) | 0/720 (0.0%) | 0/1,080 (0.0%) |
| Ghostty | 643/720 (89.3%) | 563/1,080 (52.1%) | 476/720 (66.1%) | 236/1,080 (21.9%) |
| Alacritty | 702/720 (97.5%) | 854/1,080 (79.1%) | 699/720 (97.1%) | 999/1,080 (92.5%) |
| Rio | 177/720 (24.6%) | 45/1,080 (4.2%) | 100/720 (13.9%) | 3/1,080 (0.3%) |
| WezTerm | 34/720 (4.7%) | 30/1,080 (2.8%) | 12/720 (1.7%) | 124/1,080 (11.5%) |

## Bytes written by the program

The probe prebuilt each timed packet. The archive records the payload size
for each phase. Each redraw includes its ID. A bulk batch ends with a
separate cursor query and has no per-frame acknowledgment.

| Payload | 93 × 23 (bytes) | 172 × 43 (bytes) |
| --- | ---: | ---: |
| One row | 500 | 752 |
| One full redraw at either rate | 4,943 | 16,815 |
| ASCII batch | 4,259,840 | 4,259,840 |
| Styled log batch | 4,270,944 | 4,270,944 |
| TUI batch | 4,224,556 | 4,245,444 |

The large grid has 3.46 times as many cells and its full packets are 3.40
times as large. Terminal escape sequences, wide characters and the ID row
make byte and cell counts differ.

## Development measurements

The [first desktop run](preclip-2026-12-18.ndjson) used engine `27cf35e` and
Mirin host `f0a084cb`. It followed the same six-round design as the final run.
Latty took 11.6 ms at the median to show an idle key and 12.3 ms during output.
The observer saw 720 of 720 full updates at 60 Hz and 1,053 of 1,080 at 120 Hz.
The final run also reuses the current clip within each retained drawing and
uses a 1/120-second frame interval. Each run has its own machine conditions.

## Sustained output

The [sustained run](steady-2026-12-18.ndjson) asks whether a short test overstates
the CPU cost of an established session. Each build ran twice in its own fresh window.
We used the same terminals and 93 × 23 grid as in the first desktop run. Each window
received two consecutive 600-update sequences at 60 Hz. Each sequence wrote
2,965,800 bytes of styled screen updates. The PTY verified progress with a final
cursor query. The app was foregrounded before the run and checked after each
sequence. Process accounting includes the small setup and drain cost.

The observer attached **after** those sequences. The first two CPU columns measure
CPU time to handle scheduled output. The last two columns come from later
key and 60 Hz tests with the observer running in that same window. They cannot establish
how many updates were visible during the unobserved twenty seconds.

| Build | First 10 s (ms/s) | Next 10 s (ms/s) | RSS after 20 s (MiB) | Idle typing after warmup (ms) | Later full updates seen |
| --- | ---: | ---: | ---: | ---: | ---: |
| Latty | 247.5 | 240.0 | 213.6 | 12.8 | 240/240 |
| Latty before | 363.0 | 356.0 | 211.8 | 45.4 | 239/240 |
| Ghostty | 132.0 | 170.0 | 131.0 | 19.5 | 223/240 |
| Alacritty | 105.0 | 117.5 | 104.2 | 11.7 | 240/240 |
| Rio | 151.0 | 174.0 | 105.0 | 14.0 | 240/240 |
| WezTerm | 215.0 | 222.0 | 191.1 | 29.6 | 176/240 |

Each value except coverage is a median. Two launches give a rough check on the
scale of the effect. In the second ten seconds, the two Latty runs used 219 and
261 ms of CPU per second. The earlier build used 354 and 358. The new host used
136.5 ms/s, Bun 75 and the PTY engine 28.5. The corresponding earlier figures
were 256.5, 71 and 28.5. Warming Bun helped in both versions. The reduction in
host work persisted. Whole-app memory remained higher than in the four other apps
at this checkpoint.

With the binaries and environment from the [setup instructions](../terminals.md#reproduce),
run the following from the Latty checkout.

```sh
apps=base,latty,ghostty,alacritty,wezterm,rio
bun scripts/bench/terminals.ts --apps="$APPS" --terminals="$apps" \
  --rounds=2 --steady --visual-only --out=/tmp/latty-steady.json
bun scripts/bench/terminals/metrics.ts /tmp/latty-steady.json
```

## Frame pacing

The [paired experiments](pacing.md) compare 7 ms, 8 ms, an interval of
1/120 second, compensating for late wakeups and changing the number of
Metal drawables. They explain why the release uses a fresh 1/120-second
deadline and keeps three drawables.

## Cross-platform checks

We exercised the macOS release host against the previous host and repeated
the native checks in an ARM64 Debian container with Xvfb and Mesa software
rendering. The 13 macOS checks and all 24 nested Wayland checks passed.
The Wayland suite ran Dashi's compositor under Xvfb, covering 1×, 1.25×
and 1.5× scale, layer surfaces and 40 hide and reopen races. The Latty smoke
test exercised the GUI over macOS, X11 and Wayland. Linux also completed
the pressure and paste tests. No Linux timings enter the desktop tables.

## Window dimensions

Latty and Rio accept logical pixel dimensions in the benchmark. The other three
apps accept cells. Latty’s driver still runs its production entry point. For a
non-default size, a temporary launcher sets `MIRIN_METAL_SIZE` and immediately
executes the real host in the same process. This extra launch step affects startup
measurements. It runs for both versions of Latty. The PTY checks the requested
width and height in cells before any test and between phases.

```sh
LATTY_BENCH_SIZE=1386x840 LATTY_RIO_WIDTH=1384 LATTY_RIO_HEIGHT=700 \
  bun scripts/bench/terminals.ts --apps="$APPS" --terminals="$apps" \
  --cols=172 --rows=43 --rounds=6 --visual --out=/tmp/latty-large.json
```

## Large window results

The [raw large-window trials](wide-2026-12-18.ndjson) cover the same
binaries, application code, screen, observer and probe as the main run.
Two additional Ghostty launches in rounds two and three failed the
observer ordering check. We excluded both before scoring. The first
diagnostic did not distinguish a nonmonotone ID from inconsistent timestamps.
The second reported ID 5 after ID 6, with time still increasing. The cause
could be in rendering or capture. We resumed after seven and twelve valid
launches respectively, preserving their order, configurations and hashes.
The acceptance rules stayed fixed. The original runner discarded those
two failed samples. It now retains rejected measurements in separate files.

The accepted set includes 72 launches and 4,320 acknowledged keys across
both grids. The observer reported no out-of-focus markers. The total span
between first and last writes in each paced phase was within 0.33% of
target. Timing varied within the runs. For example, the 95th percentile
between writes at 60 Hz in the large full-screen case was 19.9 ms.

At 172 × 43, Latty took **11.8 ms** to show a key at rest and **12.8 ms**
during output, down from 46.6 and 59.9 ms. In all six pairs the updated
build improved both typing medians and used less CPU for full-screen
changes at each rate. At 60 Hz the host went from 407.5 to 195 ms/s, Bun
from 160 to 162.5 and the engine from 55 to 60. Separate component medians
do not always sum to the whole-app median.

At 120 Hz Latty showed 1,018 full-screen markers, 480 within 16.7 ms.
Alacritty showed 1,027, with 999 within that limit. Latty’s median delay
among observed IDs was 16.8 ms and its p95 was 32.1 ms. Further work
on rapid redraws should measure the delay alongside the number of updates
seen. The largest remaining resource costs are in the driver and native
host. The engine alone accounted for only 60 ms of CPU per second at 60 Hz.

### Typing in a foreground window

Times are median / p95 in ms over 180 keys per build and condition. The last two
columns split the idle path at PTY receipt. Percentiles of the two stages do not add up.

| Terminal | Idle | With output bursts | Key to PTY | PTY to compositor |
| --- | ---: | ---: | ---: | ---: |
| Latty | 11.8 / 21.2 | 12.8 / 17.8 | 1.8 / 4.3 | 10.1 / 17.9 |
| Latty before | 46.6 / 53.3 | 59.9 / 66.3 | 1.8 / 4.7 | 44.3 / 49.5 |
| Ghostty | 19.8 / 31.9 | 19.7 / 31.4 | 1.9 / 4.3 | 17.9 / 29.4 |
| Alacritty | 10.7 / 19.8 | 11.8 / 16.1 | 1.9 / 4.6 | 7.8 / 14.6 |
| Rio | 14.7 / 26.7 | 23.8 / 37.4 | 2.2 / 4.4 | 12.2 / 22.2 |
| WezTerm | 30.8 / 36.5 | 43.8 / 50.3 | 1.9 / 4.6 | 28.7 / 33.1 |

The observer records a slower first response in many launches. The first-key column
has one sample per launch. All idle samples remain in the table above.

| Terminal | First idle key (ms) | Later idle keys (ms) |
| --- | ---: | ---: |
| Latty | 56.7 | 11.7 |
| Latty before | 82.3 | 46.4 |
| Ghostty | 52.8 | 19.7 |
| Alacritty | 40.6 | 10.6 |
| Rio | 56.6 | 14.6 |
| WezTerm | 41.3 | 30.6 |

### Redraws and coverage

Delays are median / p95 in ms among observed IDs. Compare each delay with the
number of IDs seen, particularly at 120 Hz. Missing markers have unknown delays.

| Terminal | One row at 60 Hz | Full at 60 Hz | Seen at 60 Hz | Full at 120 Hz | Seen at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: |
| Latty | 13.5 / 17.1 | 13.8 / 21.0 | 720/720 (100.0%) | 16.8 / 32.1 | 1,018/1,080 (94.3%) |
| Latty before | 33.6 / 38.7 | 43.1 / 48.3 | 717/720 (99.6%) | 38.3 / 44.1 | 978/1,080 (90.6%) |
| Ghostty | 14.0 / 16.7 | 15.7 / 23.6 | 705/720 (97.9%) | 18.6 / 23.8 | 964/1,080 (89.3%) |
| Alacritty | 12.7 / 16.2 | 11.5 / 15.8 | 720/720 (100.0%) | 12.9 / 16.4 | 1,027/1,080 (95.1%) |
| Rio | 16.9 / 24.2 | 20.3 / 24.9 | 720/720 (100.0%) | 30.4 / 34.7 | 1,057/1,080 (97.9%) |
| WezTerm | 24.8 / 32.4 | 27.7 / 35.2 | 484/720 (67.2%) | 21.8 / 28.3 | 364/1,080 (33.7%) |

### Output and startup

Median rates in MiB/s across 24 batches per case. The query column is the median of
1,536 verified position replies. Smaller times and larger throughput are better.

| Terminal | ASCII | Styled logs | TUI | Query (µs) | Launch (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Latty | 191.0 | 202.4 | 160.7 | 17.17 | 396.5 |
| Latty before | 185.2 | 184.3 | 150.6 | 12.38 | 394.5 |
| Ghostty | 338.4 | 204.6 | 178.8 | 21.00 | 196.0 |
| Alacritty | 109.7 | 104.3 | 149.9 | 21.92 | 252.5 |
| Rio | 291.4 | 121.9 | 119.3 | 21.04 | 238.0 |
| WezTerm | 35.3 | 17.7 | 40.1 | 3887.46 | 166.5 |

### CPU and memory

Median whole-app CPU in ms per second of scheduled output, idle CPU as a fraction of
one core, and total resident memory in MiB. Each build contributes six samples per column.

| Terminal | One row at 60 Hz | Full at 60 Hz | Full at 120 Hz | Idle CPU | Idle RSS | Final RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Latty | 272.5 | 417.5 | 583.3 | 0.50% | 160.9 | 244.0 |
| Latty before | 310.0 | 617.5 | 763.3 | 0.50% | 160.2 | 245.7 |
| Ghostty | 135.0 | 265.0 | 383.3 | 0.50% | 128.1 | 194.7 |
| Alacritty | 185.0 | 205.0 | 140.0 | 0.00% | 105.0 | 162.7 |
| Rio | 140.0 | 255.0 | 373.3 | 0.00% | 104.0 | 132.0 |
| WezTerm | 217.5 | 330.0 | 366.7 | 0.00% | 121.2 | 303.1 |
