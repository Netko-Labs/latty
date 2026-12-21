# Redrawing a live terminal at 120 Hz

[Explore both builds and the terminal rankings](host-120.html)

We measured the window a user would see, then repeated the work with
one part changed at a time. On a 172 × 43 grid, the updated app showed
119.05 distinct updates per second with 31.0% less Rust host CPU. It also
took longer to show each write. These two findings held in all four
wide pairs.

## The whole app

We compared the [starting and updated binaries](#builds-and-method)
on the same Mac. The [wide](grouped-app-wide-2026-12-20.ndjson) and
[default](grouped-app-small-2026-12-20.ndjson) tests have four pairs
each. Each pair starts both builds in fresh processes.
The order alternates. Each build receives 4,800
full-screen writes per grid during observation.

The first table shows median CPU ms/s over four launches. One busy
core costs 1,000 ms/s. We count instructions in millions per second
and memory in MiB at the end of each interval. All figures use the
120 Hz stream unless marked 60. Capture runs after the resource tests.
The second table pools observed writes, counting missing IDs against
the rate and the 16.67 ms deadline.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 215.3 | 290.4 | 2228 | 328.9 | 444.1 | 163.7 | 216.2 |
| 172 × 43 | Updated | 147.0 | 200.3 | 1110 | 274.2 | 395.9 | 166.1 | 211.5 |
| 93 × 23 | Starting | 184.7 | 235.5 | 902 | 264.2 | 342.8 | 152.0 | 164.6 |
| 93 × 23 | Updated | 174.9 | 206.1 | 483 | 270.8 | 327.9 | 153.9 | 164.6 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 4485 | 112.125 | 47.9% | 12.47 | 20.50 | 8.35 | 16.66 |
| 172 × 43 | Updated | 4762 | 119.050 | 1.2% | 26.76 | 35.43 | 8.32 | 9.04 |
| 93 × 23 | Starting | 4539 | 113.475 | 68.4% | 14.12 | 22.23 | 8.32 | 16.33 |
| 93 × 23 | Updated | 4741 | 118.525 | 37.3% | 22.65 | 26.24 | 8.31 | 10.35 |

At 120 Hz, whole-app CPU fell 10.9% on the wide grid and 4.3% on the
small one. Rust host CPU fell 12.5% on the small grid. Both the host
and app saved CPU time in four wide and three default-size pairs. The
host executed 50.2% and 46.4% fewer instructions per second respectively.
At 60 Hz the app saved 16.6% on the wide grid but cost 2.5% more on
the small grid.

| Cells | Build | Driver ms/s | Engine ms/s | Rust ms/s | Host M cycles/s | Host RSS MiB | Resting app ms/s |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 95.7 | 58.0 | 290.4 | 637.3 | 104.8 | 2.70 |
| 172 × 43 | Updated | 119.9 | 75.7 | 200.3 | 363.0 | 101.6 | 2.63 |
| 93 × 23 | Starting | 72.8 | 34.7 | 235.5 | 445.2 | 99.0 | 0.63 |
| 93 × 23 | Updated | 83.1 | 38.7 | 206.1 | 425.2 | 98.8 | 2.26 |

The driver and PTY engine both consumed more CPU during full redraws
at 120 Hz. Each process column is a median, so the columns need not add
up to the app median. Resting CPU uses the five quiet seconds after
the steady output. The wide window used 3.2 MiB less host RSS and
2.4 MiB more total RSS. The app's physical footprint fell 4.7 MiB.
See [memory after eight bursts](#memory-after-eight-bursts) for the
longer comparison.

### Gap between updates and delay from a write

The observer saw 277 more wide and 202 more default-size updates.
The p95 gap fell by about 7.6 ms and 6.0 ms respectively. In every pair, more
of the 120 Hz writes were visible and median delay rose. A window can
show a new update every 8.33 ms while the update itself has been in
flight for several intervals. These runs count distinct markers in the
compositor. We cannot tell when the panel scanned them out.

| Cells | Build | Seen in 8.33 ms at 120 Hz | Keys at rest / busy ms | 60 Hz seen / 3,200 | 60 Hz median / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 1 | 11.72 / 11.68 | 3,200 | 15.61 / 19.73 |
| 172 × 43 | Updated | 0 | 11.95 / 12.09 | 3,200 | 13.49 / 18.94 |
| 93 × 23 | Starting | 35 | 11.07 / 11.98 | 3,200 | 12.81 / 18.86 |
| 93 × 23 | Updated | 0 | 11.12 / 11.41 | 3,200 | 12.47 / 18.78 |

At 60 Hz all 3,200 full screens arrived in both builds at both sizes.
We timed typing separately from screen writes, with 30 targeted key
events per condition per launch. Busy windows received bursts of output between keys.
The median time to see the key under load rose 0.41 ms on the wide
grid and fell 0.57 ms on the smaller grid.

### How long the terminal held every update

Each ten-second launch has ten fixed blocks of 120 scheduled writes.
A full block must show every marker at least once, including late ones.
A run of consecutive markers can cross a block boundary. It ends at
a missing ID or the end of one launch. Gaps use successive observations,
so a missing ID lengthens the gap.

| Cells | Build | Full blocks / 40 | Fewest to most per block | Longest run | p99 gap ms | Max gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 0 | 110–115 | 27 | 17.42 | 19.08 |
| 172 × 43 | Updated | 20 | 116–120 | 1,115 | 10.59 | 18.00 |
| 93 × 23 | Starting | 0 | 112–115 | 26 | 19.73 | 21.97 |
| 93 × 23 | Updated | 14 | 108–120 | 1,054 | 15.96 | 19.80 |

The updated app reached 120 visible IDs in half the wide blocks and
35% of the smaller ones. The worst small block dropped 12 updates.
Neither build missed two IDs in a row on these runs.

## Just the Rust host

With the same grouped driver and PTY engine, Mirin `3640fe94`
used 20.6% less Rust CPU in the wide window and 3.2% less in the small
one. App CPU fell 0.6% and rose 2.1% respectively. The new host
showed 118.013 and 119.425 updates/s. The [eight-pair comparison](live-rust.md)
lists every pair, the counts within one refresh and a long pause during
capture. These runs also include the fix for idle timers on macOS.

## Only the React driver changed

In these [wide](row-pairs-wide-2026-12-20.ndjson) and
[default](row-pairs-small-2026-12-20.ndjson) tests we kept Mirin
`b2882219` and the updated PTY timer fixed across four pairs per
window. A [grouped redraw](frame-deadlines.md#react-updates-and-correctness)
sends six grids instead of 43 on the wide screen. One changing line
still sends one row. CPU costs are in ms/s.

| Cells | Build | Host 60 | Host 120 | App 60 | App 120 | Seen/s | Median ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | One row | 163.9 | 232.9 | 301.8 | 421.6 | 118.550 | 27.34 |
| 172 × 43 | Grouped | 138.4 | 209.4 | 258.0 | 418.9 | 118.275 | 27.70 |
| 93 × 23 | One row | 172.7 | 241.8 | 261.2 | 380.7 | 118.075 | 18.83 |
| 93 × 23 | Grouped | 162.6 | 223.4 | 253.4 | 357.3 | 119.550 | 20.74 |

Grouping reduced wide host CPU in all four pairs at 120 Hz. The median
fell 10.1%. The app saved 0.7% in the median but only one pair used
less app CPU. At 60 Hz the wide app saved 14.5%. Host instruction
counts at 120 Hz fell 24.8% on the wide grid and 29.6% at default size.

In the small window the grouped driver showed more writes in all four
pairs. Median host and app CPU fell 7.6% and 6.2% respectively, with
only two pairs improving on both. Small-window p95 delay rose from
23.20 to 30.11 ms. Grouping added 4.9 MiB to wide app RSS and
1.7 MiB to small app RSS. The [first build](frame-deadlines.md#what-the-row-change-buys)
also saved wide host CPU. Its small-window CPU results were mixed.

The [cursor runs](cursor-workloads.md) isolate two Rust decoder changes.
We also tested [when the PTY builds the next frame](frame-deadlines.md)
and [how many images Metal can queue](drawables.md). We kept the timer
and drawable count used in the main comparison.

## Memory after eight bursts

The [longer test](memory-recovery.md) kept each window open for eight
bursts of 1,200 writes. One minute after output stopped, app footprint
was 102.8 MiB on the starting build and 98.3 MiB on the updated build
in the wide window. The small window went from 56.4 to 54.4 MiB.
RSS moved by −0.4 and +2.7 MiB respectively. Each build had two
launches per grid. These are short recovery measurements
and cannot establish a long-term leak rate.

## Five terminals

These are separate [wide](grouped-terminal-wide-2026-12-20.ndjson)
and [default](grouped-terminal-small-2026-12-20.ndjson) runs. Each program
appeared once in each launch position. Each had 6,000 writes per grid.
All use the same `ps` sampler because per-process resource counters were
unavailable for Ghostty. CPU covers each whole app, excluding the probe
and observer. Compare costs within this table. Key times are medians.

| Cells | Terminal | Seen/s | Within 16.67 ms | Median / p95 ms | Idle / busy key ms | CPU ms/s | RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Rio | 119.76 | 0.00% | 29.80 / 31.43 | 14.39 / 23.18 | 381.0 | 106.5 |
| 172 × 43 | Latty | 118.16 | 25.35% | 27.12 / 36.02 | 11.58 / 12.08 | 395.0 | 165.3 |
| 172 × 43 | Alacritty | 113.94 | 87.90% | 13.06 / 19.38 | 10.82 / 10.71 | 210.0 | 107.4 |
| 172 × 43 | Ghostty | 112.46 | 11.68% | 19.06 / 22.59 | 19.88 / 19.95 | 380.0 | 133.7 |
| 172 × 43 | WezTerm | 39.78 | 9.70% | 22.13 / 28.24 | 30.08 / 42.86 | 364.0 | 293.3 |
| 93 × 23 | Latty | 119.52 | 36.53% | 19.67 / 28.49 | 10.96 / 11.96 | 362.0 | 153.5 |
| 93 × 23 | Rio | 118.34 | 9.18% | 27.84 / 32.20 | 14.21 / 22.43 | 368.0 | 104.7 |
| 93 × 23 | Alacritty | 114.76 | 78.52% | 10.01 / 17.85 | 10.86 / 11.02 | 143.0 | 103.9 |
| 93 × 23 | Ghostty | 106.42 | 39.65% | 17.38 / 20.06 | 19.77 / 19.52 | 309.0 | 131.0 |
| 93 × 23 | WezTerm | 39.92 | 12.22% | 17.65 / 25.35 | 30.15 / 38.45 | 292.0 | 213.3 |

Latty came second for updates/s in the wide window and first at the
default size. It came second for keys both at rest and under load. It
used the most CPU on the wide grid and the second most on the small
one. RSS ranked fourth on both. Latty placed last and fourth for
p95 delay. Alacritty used the least CPU and had the lowest median
and p95 write delays on both grids.

Latty showed every ID in 22 of 50 wide blocks and 34 of 50 small
blocks. Rio did so in 41 and 30. See the [timing maps](host-120.html)
to inspect a launch or rank by p99 gap and complete blocks.
The app versions were Ghostty 1.4.0, Alacritty 0.17.0,
WezTerm 20240203-110809-5046fc22 and Rio 0.5.32.

## Replay without the PTY or React

The Rust hosts received the same recording of six colour grids. There
were twelve pairs. See the [per-set results](replay-120.md) and
[raw launches](grouped-host-2026-12-20.ndjson).

| Rust host | Seen | Within 16.67 ms | Median / p95 ms | CPU ms/s | M inst/s | M cycles/s | RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Starting | 14,390/14,400 | 72.2% | 15.09 / 31.78 | 362.8 | 1826 | 645 | 105.3 |
| Updated | 14,373/14,400 | 74.9% | 14.94 / 27.58 | 368.2 | 1061 | 689 | 104.0 |

Both hosts came close to 120 distinct updates/s, at 119.92 and 119.78.
CPU time rose 1.5% in the median and fell in six of the twelve pairs.
The updated host retired 41.9% fewer instructions. The sender was a
refresh late on 24 writes across both passes of the updated build.
We kept those runs. The wide app's 31% host CPU reduction applies to
the live terminal workload with the driver and engine changes.

## Builds and method

The Mac was an M3 Pro with 36 GB of memory, macOS 27.0.1, a 2× display
set to 120 Hz, Bun 1.5.0 and Rust 1.99.0. We compared these release
binaries. The table gives SHA-256 prefixes. Each archive has the full
hashes and the probe, observer and machine details.

| Component | Starting | Updated |
| --- | --- | --- |
| Mirin host | `79a0fa17` / `97f6adbf4294` | `b2882219` / `331703e35c1a` |
| Latty engine | `c42c8e2` / `33b5f3a8a611` | `f1bed8d` / `14445482c559` |
| Compiled React driver | `5d4534d` / `d84526ee5b3e` | `bc95398` / `455ab9629f76` |

We reproduced both driver hashes from the listed commits. The driver
source stayed the same between `5d4534d` and `1470940`, but the compiled
hash changed when we added benchmark files. Use the listed snapshots
for an exact comparison. The starting and adjusted engines produced
identical recordings with the one-row driver. The one-row file
starts with `147423e3c52d`
and the grouped file starts with `a807ebc9c113`. Their PTY content
digest starts with `60936c48f76f`.

We followed the [desktop method](host-120.md#what-the-measurements-cover).
Every fresh process ran ten seconds of warmup, ten seconds each at 60
and 120 Hz, then five seconds of rest. Capture began afterwards. The
observer posted 30 keys at rest and 30 under load, then tracked 800 row
updates, 800 full screens at 60 Hz and 1,200 full screens at 120 Hz.
The 120 Hz capture used a 13-bit marker and sent 20,246,400 bytes in
the wide window and 5,996,400 in the small window. CPU and recovery
passes used the 10-bit marker, sending 20,178,000 and 5,931,600 bytes.
The observer checks focus, the two colour guards, ID order and
parity. It retains timing data and discards images.

Every scheduled launch in the whole-app, five-terminal, row and
host comparisons on 20 December completed without a restart. The
standalone replay also retains its late sends.

## Repeat the tests

The [build commands and workloads](repeat-120.md) cover the two driver
builds, the process counters and all five terminals. The
[Linux checks](repeat-120.md#linux-checks) compare native scenes under
X11 and Wayland. All timings here use macOS.
