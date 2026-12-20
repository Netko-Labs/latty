# When a terminal write crosses a frame deadline

We tracked three questions before the [final comparison](row-groups.md).
Does batching the rows save CPU? Can the host present the same work on
every refresh? What happens if the engine starts a frame partway through
a terminal write?

The observer tracks distinct markers in the compositor. It cannot see
panel scanout. A high marker rate can coincide with a long wait between
a write and the corresponding image. The [method](host-120.md#what-the-measurements-cover)
covers the capture, the clocks and the process counters.

## First grouped build

These [wide](grouped-app-wide-2026-12-19.ndjson) and
[default](grouped-app-small-2026-12-19.ndjson) pairs compared the original
build with Mirin `674e3b9f`, the grouped driver from Latty `bc95398` and
the `f1bed8d` engine. The [starting binaries](row-groups.md#builds-and-method)
stay the same throughout the study. Times in the CPU columns are median
CPU ms per second of output, with 1,000 equal to one busy core. Host
instructions are in millions per second. RSS and physical footprint are
in MiB. Unless marked 60, results use the 120 Hz full-screen stream.
Each row covers four launches with 4,800 writes. Capture runs after
the CPU measurement.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 210.1 | 284.0 | 2232 | 320.9 | 443.7 | 163.2 | 216.1 |
| 172 × 43 | Grouped | 155.3 | 202.0 | 1136 | 290.4 | 395.0 | 165.9 | 211.9 |
| 93 × 23 | Starting | 209.5 | 239.9 | 902 | 299.4 | 351.2 | 151.0 | 164.5 |
| 93 × 23 | Grouped | 168.3 | 238.0 | 492 | 264.6 | 374.5 | 153.1 | 164.3 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 4524 | 113.100 | 65.4% | 15.20 | 21.09 | 8.34 | 16.46 |
| 172 × 43 | Grouped | 4743 | 118.575 | 7.1% | 23.63 | 31.04 | 8.32 | 9.11 |
| 93 × 23 | Starting | 4519 | 112.975 | 72.8% | 14.51 | 20.69 | 8.35 | 16.39 |
| 93 × 23 | Grouped | 4760 | 119.000 | 25.6% | 22.99 | 27.87 | 8.32 | 9.84 |

The wide build saved 28.9% of Rust host CPU and 11% across the app.
The smaller window saved 0.8% in the host and used 6.6% more across the
app. Both windows added about one refresh interval to the median delay.
The next test isolates the row change.

## What the row change buys

These are separate [wide](row-pairs-wide-2026-12-19.ndjson) and
[default](row-pairs-small-2026-12-19.ndjson) runs. Both sides use the same
Rust host and PTY engine as the first grouped build. Only the compiled
UI differs. Each side has four
launches and 4,800 writes. The cost columns use the same units as the
full app comparison above.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | One row | 166.7 | 227.7 | 1486 | 307.9 | 412.3 | 160.9 | 213.0 |
| 172 × 43 | Grouped | 147.8 | 204.4 | 1139 | 273.4 | 405.5 | 165.4 | 212.3 |
| 93 × 23 | One row | 181.6 | 212.4 | 687 | 275.6 | 332.2 | 152.1 | 164.2 |
| 93 × 23 | Grouped | 151.5 | 212.7 | 492 | 241.8 | 339.8 | 152.9 | 164.5 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | One row | 4719 | 117.975 | 6.1% | 22.27 | 35.89 | 8.33 | 9.10 |
| 172 × 43 | Grouped | 4734 | 118.350 | 26.9% | 24.38 | 33.55 | 8.33 | 9.08 |
| 93 × 23 | One row | 4757 | 118.925 | 13.5% | 20.87 | 24.30 | 8.33 | 9.58 |
| 93 × 23 | Grouped | 4759 | 118.975 | 25.8% | 17.50 | 24.20 | 8.33 | 9.77 |

During a wide 120 Hz stream, grouping saved host CPU in all four pairs.
The median fell 10.2%, and the host executed 23.3% fewer instructions.
App CPU fell 1.7%. The extra 4.5 MiB of RSS was mostly in the driver.
Physical footprint fell by about 0.8 MiB. Wide median delay increased by
2.1 ms while p95 improved by 2.3 ms. The grouped launches had medians
from 14.2 to 33.0 ms.

In the small window grouping saved 28.3% of host instructions. Host CPU
time was nearly unchanged and app CPU rose 2.3%. The direction of the CPU
difference split two pairs each way. At 60 Hz, app CPU fell 11.2% in the
wide window and 12.2% in the small one. The same work can use different
amounts of CPU time at different clock speeds.

### React updates and correctness

The [screen store](../../app/lib/store.ts) checks for two consecutive
dense updates within each group of at most eight lines. A group joins
when at least three quarters of its lines changed on both updates.
The next sparse edit splits that group. Repeated single-row edits send
one row. Cursor-only changes keep every row. Older hosts get styled views.

In a mixed 172 × 43 recording a changing screen went from 43 grid
operations to six, and from 103,502 to 97,886 bytes. A single-row update
stayed at one operation and 2,418 bytes. The native scene digests matched
on 64 cursor, 64 single-row, 64 screen and 64 streaming updates. They
cover box drawing, coloured ASCII and two-cell Han characters. The two
hosts also agreed across 240 scenes in the separate native replay.

## The host on its own

The [eight standalone launches](grouped-host-2026-12-19.ndjson) feed
the same recorded six-grid patches directly to both Rust executables,
bypassing the PTY and React. A second pass measures CPU with the observer
off. The runner missed no full-interval write deadlines in either pass.

| Host | Seen | Within 16.67 ms | Median / p95 ms | CPU ms/s | M inst/s | M cycles/s | RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starting | 4800/4800 | 50.3% | 16.66 / 18.53 | 353.2 | 1827 | 564 | 105.2 |
| Updated | 4800/4800 | 89.4% | 13.87 / 17.05 | 314.2 | 1079 | 619 | 103.9 |

The observer saw 120 updates per second on both builds. Median CPU
fell 11.1% and instructions fell 40.9%. Cycles rose by 9.8%. The updated
host used less CPU time in three pairs and more in one. Timing varied
across launches, from 277 to 366 ms/s for that build. The
[earlier standalone runs](host-120.md#the-host-on-its-own) used 43
one-row grids and a different recording. Compare each host with the
control measured in the same run.

## Timing experiments

We kept the 1/120-second engine interval. In [two wide pairs](rate-8400-wide-2026-12-19.ndjson)
we tried 8.4 ms (test engine `9d60cf60f088`). More writes arrived in 16.67 ms (48.5% to 79.1%),
but delivery fell from 118.55 to 116.15 updates/s and Rust CPU rose
2.6%. This pilot used two launches per build. In [two other pairs](range-wide-2026-12-19.ndjson)
the display link requested a 60–120 Hz range with 120 Hz preferred. The
test host (`3312576fb246`) saved no CPU and p95 rose from 24.7 to 30.3 ms.
Those launches used the same prototype driver (`d37da003d55c`) on both
sides. Neither timing experiment shipped.

A separate headless trial tested a shorter path through Sumi for
layered rectangles. It saved less than 1% of the time to decode, apply
and draw the grouped screen. Skipping redundant subpixel bookkeeping
also saved less than 1%. Both were left out.

## Writes that cross a frame boundary

For a separate timing check, two temporary release engines recorded
timestamps and byte counts between the first PTY read and each frame sent to
React. They kept no terminal text. A 16,872-byte screen typically arrived
in 17 reads. Even with one write per frame, the deadline can land in the
middle of those reads.

We joined engine and observer timestamps on the Mac's absolute clock.
To time individual writes we required that the engine received exactly
one aligned payload between draws, that the first and last reads were in
the same write interval and that the observer saw the ID. The remaining
time after send includes React, transport, drawing and the compositor.
It does not identify a single bottleneck.

Two wide launches per build, run in opposite orders, gave these medians.
The two delay columns use the same matched sample, so adding their
medians may differ from the median end-to-end delay.

| Build | Launch | IDs seen | Matched writes | Write to engine send | Send to window |
| --- | ---: | ---: | ---: | ---: | ---: |
| Starting | 1 | 1,116 | 1,021 | 2.52 ms | 10.38 ms |
| Starting | 2 | 1,137 | 1,073 | 1.88 ms | 14.85 ms |
| Grouped, 0.45 ms recovery | 1 | 1,192 | 1,181 | 0.55 ms | 14.03 ms |
| Grouped, 0.45 ms recovery | 2 | 1,193 | 1,185 | 0.74 ms | 30.38 ms |

The engine sent its frames sooner in the grouped build. In these two pairs
the increase in end-to-end delay came after the engine sent its frame.
Across the two grouped launches the median time after send differed by
16.35 ms, close to two refresh intervals. We kept these diagnostic runs
separate from the release measurements.

## Recovering a late wake

The [engine clock](../../crates/latty-engine/src/pace.rs) budgets one
interval per screen. The earlier version recovered up to 450 µs from a
slightly late wake. It treated time waiting for the program's first
output like time spent waiting on the timer. A draw could then sample
the next update before its last bytes had arrived.

We tested a lower bound on the start of the interval. Record the first
time a pending group of PTY reads reaches the terminal model. Count
lateness only after that point. Further reads in the same interval
leave that time alone. A stall over 1.2 ms, a command-only redraw or
output that produces no frame still gets no correction.

In two traced wide launches per build, the earlier clock split an
input write across draws 49 times. The first-batch version did so once. The observer saw
2,349 and 2,384 of 2,400 markers respectively. But the matched samples'
p95 delay rose from about 21 ms to 36 ms. Recording timestamps can
affect scheduling, so we repeated with release builds and the tracing
removed.

### Pilot

For the [wide](clock-pilot-wide-2026-12-20.ndjson) and
[default](clock-pilot-small-2026-12-20.ndjson) trials, the same grouped
driver and Mirin host `674e3b9f` ran both engines. Only the clock changed
(`14445482c559` → `e23b1488e0dd`). The CPU columns use ms/s at 120 Hz.
Each build again received 4,800 writes at each size.

| Cells | Build | Seen/s | Median ms | p95 ms | Within 16.67 ms | Idle key ms | Busy key ms | Host 120 | App 120 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Timer | 118.525 | 20.98 | 28.90 | 26.3% | 11.49 | 11.63 | 205.8 | 400.7 |
| 172 × 43 | First batch | 119.650 | 18.41 | 27.62 | 43.1% | 12.19 | 11.73 | 203.3 | 399.1 |
| 93 × 23 | Timer | 118.925 | 22.95 | 32.13 | 16.9% | 11.04 | 11.46 | 229.9 | 375.3 |
| 93 × 23 | First batch | 119.350 | 13.75 | 23.05 | 74.6% | 12.19 | 11.86 | 228.5 | 367.4 |

The first-batch build missed 14 of 4,800 wide writes. Its default-size
median was 9.2 ms lower. The median response to a key at rest was
slower on both grids. We repeated with Mirin `540bb6fd`.

### Repeat with both starting orders

The confirmation runs used the same grouped driver with host
`546caa20ae3f`. Engine `14445482c559` uses the current timer. Engine
`70c7a127b3d5` rebuilds the first-batch prototype from the same sources
as the pilot. Each size has two sessions, one starting with each engine.
Each session has four alternating pairs. We pooled the observed delays
and took the median of eight cost samples per build and size. This keeps
the pilot, which used a different Mirin release, separate.

| Cells | Clock | Seen / 9,600 | Seen/s | Median ms | p95 ms | Within 16.67 ms | Host 120 | App 120 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Timer | 9,550 | 119.375 | 24.60 | 35.26 | 6.7% | 196.5 | 384.5 |
| 172 × 43 | First batch | 9,531 | 119.138 | 18.92 | 36.13 | 31.9% | 208.0 | 411.8 |
| 93 × 23 | Timer | 9,533 | 119.163 | 19.38 | 28.28 | 24.5% | 224.8 | 362.4 |
| 93 × 23 | First batch | 9,525 | 119.063 | 15.82 | 26.46 | 62.8% | 226.9 | 365.1 |

The prototype cut median delay in 14 of 16 pairs. It also cost more
Rust CPU in 11 pairs. On the wide grid that was 5.9% more host CPU and
7.1% more across the app. Host instructions per second were within
0.1% of each other and cycles fell 9.8%. CPU time alone is a poor way
to judge the amount of work when the processor changes speed.
We kept the existing 0.45 ms timer. It used less CPU and delivered
slightly more distinct updates in both sizes. The difference was just
19 wide updates and eight default-size updates out of 9,600.

| Order in round one | 172 × 43 | 93 × 23 |
| --- | --- | --- |
| Timer first | [Archive](clock-wide-2026-12-20.ndjson) | [Archive](clock-small-2026-12-20.ndjson) |
| First batch first | [Archive](clock-reversed-wide-2026-12-20.ndjson) | [Archive](clock-reversed-small-2026-12-20.ndjson) |

To repeat this experiment in a separate build, give `Pace::output` the
instant just after `Inbox::feed`. Replace the PTY flag with the first
such time, retaining it through subsequent reads until `finish` clears
it. For a visible PTY frame within the 1.2 ms limit, set the interval
start to `(started - late.min(MAX_CORRECTION)).max(first_batch)`.
Run the [app comparison](row-groups.md#repeat-the-tests) with the same
host and driver on both sides. Keep the timer as `base`, the experiment
as `aot` and repeat with `--terminals=aot,base` to reverse the order.

The [cursor and style trials](cursor-workloads.md) measure the Rust
reader while holding that clock fixed. The [release study](row-groups.md)
uses the ordinary workload for the five-terminal comparison.
