# How long Latty takes to show a change

[Compare deadlines and individual rounds](latency.html) · [Trace each stage](latency-stages.md) · [Previous measurements](row-groups.md)

We changed how the PTY engine collects split writes, how it schedules
frames and when Sumi draws a window on macOS. Median full-screen delay
at 120 Hz fell **from 29.59 to 16.42 ms** on the wide grid and
**from 21.01 to 16.04 ms** at the default size. All twelve pairs
improved on this measure. The largest saving in an instrumented trace
came after submission to Metal. Typing delays changed little and the
app spent more CPU time on sustained 120 Hz output.

## The whole app at 120 Hz

Six pairs per grid compared the earlier compiled app with the updated
one. Each build received 7,200 full-screen writes on the
[wide grid](latency-app-wide-2026-12-20.ndjson) and another 7,200 on
the [default grid](latency-app-small-2026-12-20.ndjson). We recorded
when macOS first showed each marker at the compositor.

| Grid | Build | Observed | Seen/s | Median ms | p95 ms | By 16.67 ms | Full blocks | p95 gap | p99 gap |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 7,082 | 118.033 | 29.59 | 35.51 | 5.90% | 25/60 | 9.09 | 16.52 |
| 172 × 43 | Updated | 7,169 | 119.483 | 16.42 | 23.15 | 52.03% | 46/60 | 8.99 | 9.76 |
| 93 × 23 | Before | 7,118 | 118.633 | 21.01 | 29.11 | 12.92% | 32/60 | 10.99 | 15.42 |
| 93 × 23 | Updated | 7,175 | 119.583 | 16.04 | 19.93 | 66.56% | 43/60 | 10.92 | 11.65 |

Seen/s counts distinct markers per scheduled second. A full block
contains all 120 IDs in one scheduled second. Gaps measure time in ms
between successive observations, including any skipped updates.
The p95 delay fell in nine of twelve pairs. The wide build missed
31 markers, down from 118. The default build missed 25, down from 82.

Delivery rate and time to first observation answer different questions.
The updated app approached 120 distinct updates per second, but none of
its full-screen writes appeared within a single 8.33 ms period. The
share visible within two periods varied from 0.1% to 92.1% across
wide launches. Refresh timing can shift a whole run across this
threshold. Select a round in the [chart](latency.html) to see how
the order of launches and the distribution changed.

The writer targeted 8.33 ms spacing. The median of per-launch median
intervals was between 8.32 and 8.34 ms in all four groups. Six of the
updated wide build's 7,200 writes took longer than one period to
complete. No other build or grid in these pairs had one. We retained
all six. The delay clock starts before the write so it includes stalls.

## Typing and 60 Hz output

Each cell shows the median and p95 in milliseconds. Each key column
has 180 samples per build per grid. Both redraw columns use 4,800
scheduled writes per build per grid at 60 Hz.

| Grid | Build | Idle key | Busy key | One row | Full screen |
| --- | --- | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 11.07 / 20.30 | 20.01 / 28.46 | 11.37 / 16.29 | 13.03 / 18.72 |
| 172 × 43 | Updated | 11.26 / 19.72 | 19.58 / 27.77 | 12.03 / 17.13 | 12.76 / 17.69 |
| 93 × 23 | Before | 10.86 / 17.71 | 18.48 / 27.25 | 9.75 / 16.31 | 11.31 / 16.54 |
| 93 × 23 | Updated | 10.91 / 19.62 | 18.58 / 26.61 | 10.05 / 15.58 | 11.59 / 18.08 |

All row markers appeared. In the wide full-screen run the observer
missed one ID before and four after. The share within 16.67 ms fell
from 90.9% to 88.2% even though the median and p95 improved. On the
default grid both builds showed every ID. The full-screen median
rose in five of six pairs there.

The next table splits each key at the program's receipt of the
character. The input column starts at the targeted event post. Echo
covers the rest of the trip to the compositor. Both columns are
medians in ms. They need not add up to the median of the whole path.

| Grid | Build | Idle to PTY | Idle echo | Busy to PTY | Busy echo |
| --- | --- | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 1.58 | 9.33 | 8.18 | 11.69 |
| 172 × 43 | Updated | 1.77 | 9.50 | 5.01 | 11.63 |
| 93 × 23 | Before | 1.96 | 8.67 | 4.85 | 10.49 |
| 93 × 23 | Updated | 1.77 | 8.92 | 4.99 | 10.40 |

During busy keys we recorded 3,945 background writes across these
24 launches. Median spacing in each group was between 16.58 and
16.62 ms. Only one interval exceeded 33.33 ms. We
[corrected the earlier probe](latency-stages.md#why-we-repeated-the-comparisons)
and repeated the experiment before comparing typing under load.

## CPU and memory

Host and app columns give CPU time in ms/s. Host instructions are
millions per second at 120 Hz. The last two columns are app memory
in MiB after the 120 Hz load.

| Grid | Build | Host 60 | App 60 | Host 120 | App 120 | Host M inst/s | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 153.4 | 296.1 | 202.7 | 392.9 | 1103.9 | 166.6 | 211.3 |
| 172 × 43 | Updated | 139.6 | 271.3 | 201.1 | 399.0 | 1106.2 | 165.8 | 211.4 |
| 93 × 23 | Before | 174.5 | 266.7 | 216.8 | 341.9 | 484.0 | 154.5 | 164.6 |
| 93 × 23 | Updated | 169.7 | 264.4 | 235.8 | 369.8 | 478.3 | 152.8 | 164.3 |

At 120 Hz app CPU rose by 1.5% on the wide grid and 8.2% on the
default grid. CPU fell in three of six wide pairs and two of six
default pairs. Host instructions changed by less than 1.2% on both
grids. At 60 Hz app CPU fell by 8.4% and 0.9%. See the
[capture-free repeats](latency-stages.md#checking-cpu-time-again)
for the extra CPU cost at 120 Hz and variation between sessions.

## Changing only the Rust host

These [wide](latency-host-wide-2026-12-20.ndjson) and
[default](latency-host-small-2026-12-20.ndjson) runs fixed the new
React driver and engine and alternated the previous and updated hosts.
They used four pairs per grid. Each build received 4,800 writes at 120 Hz.
Sumi can now draw a dirty window near its next refresh slot without
waiting for a second wakeup. During fast redraws it samples one Metal
presentation in eight. Two late samples let it keep a redraw pending
and accept newer work. The window uses the latest state at the next turn.

| Grid | Build | Observed | Seen/s | Median ms | p95 ms | By 16.67 ms | Host CPU | App CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 4,780 | 119.500 | 31.68 | 36.17 | 5.56% | 196.2 | 385.8 |
| 172 × 43 | Updated | 4,771 | 119.275 | 17.04 | 21.92 | 33.23% | 230.1 | 445.4 |
| 93 × 23 | Before | 4,796 | 119.900 | 26.72 | 32.62 | 0.06% | 235.5 | 372.0 |
| 93 × 23 | Updated | 4,784 | 119.600 | 18.82 | 21.91 | 5.42% | 261.9 | 406.3 |

The median fell in each of eight pairs. The p95 fell in seven.
The updated host showed nine fewer markers on the wide grid and
twelve fewer on the default grid. At 60 Hz, wide full-screen delay
rose from 11.94 to 13.07 ms. The default median was 11.15 and
11.02 ms. The 120 Hz host instruction counts stayed within 0.3%
on both grids, although CPU time rose in six of the eight pairs.

The updated executable was identical to the one in the whole-app
tests. On the default grid it reached the 16.67 ms deadline for
5.4% of scheduled writes in this session and 66.6% in the earlier
session. Compare builds within a session. The two experiments do
not establish how often a future launch will meet the deadline.

## Five terminals

The [wide](latency-terminal-wide-2026-12-20.ndjson) and
[default](latency-terminal-small-2026-12-20.ndjson) sessions used
Ghostty 1.4.0, Alacritty 0.17.0, WezTerm 20240203-110809-5046fc22,
Rio 0.5.32 and the updated compiled Latty. We rotated the order over
five rounds so each terminal went first once. Each received 6,000
full-screen writes at 120 Hz and 150 keys in each typing condition
per grid. This is a fresh comparison. The previous tables use
different launches of the same Latty bundle.

The table sorts each grid by median full-screen delay. The key
columns give median delay in ms at rest and while redrawing a full
screen at 60 Hz. CPU in ms/s and RSS in MiB cover the entire app
during a separate 120 Hz run with capture off.

| Grid | Terminal | Seen/s | Median ms | p95 ms | By 16.67 ms | Key | Busy | CPU | RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Alacritty | 113.000 | 11.58 | 16.27 | 91.80% | 10.62 | 11.20 | 206.0 | 107.2 |
| 172 × 43 | Latty | 119.160 | 16.88 | 24.16 | 47.68% | 11.14 | 20.18 | 422.0 | 165.3 |
| 172 × 43 | Ghostty | 115.280 | 19.19 | 22.38 | 8.63% | 20.36 | 23.38 | 351.0 | 134.0 |
| 172 × 43 | WezTerm | 38.260 | 25.50 | 29.64 | 3.37% | 31.96 | 29.28 | 369.0 | 283.1 |
| 172 × 43 | Rio | 117.440 | 27.26 | 34.12 | 1.97% | 14.17 | 19.63 | 388.0 | 106.5 |
| 93 × 23 | Alacritty | 115.680 | 12.25 | 14.38 | 96.30% | 10.43 | 10.96 | 176.0 | 104.0 |
| 93 × 23 | Latty | 119.280 | 17.07 | 20.73 | 39.13% | 10.92 | 19.34 | 371.0 | 152.5 |
| 93 × 23 | WezTerm | 39.860 | 20.09 | 26.56 | 5.85% | 31.91 | 31.31 | 295.0 | 206.6 |
| 93 × 23 | Ghostty | 100.460 | 20.37 | 23.17 | 28.22% | 18.63 | 22.56 | 239.0 | 130.9 |
| 93 × 23 | Rio | 114.020 | 22.53 | 30.62 | 8.10% | 14.26 | 15.66 | 330.0 | 104.8 |

On the wide grid Latty showed the most distinct updates and ranked
second for median delay, behind Alacritty. Alacritty showed fewer
markers but put 91.8% of scheduled writes on screen within two
refreshes and used about half as much CPU. Ghostty had a lower p95
than Latty. Latty ranked second for typing at rest and third during
output, behind Alacritty and Rio.

Latty also led the default grid in distinct updates and ranked
second for both median and p95 delay. Alacritty showed 96.3% of
writes within two refresh periods compared with Latty's 39.1%.
On both grids Latty used the most CPU and the second most resident
memory. The software observation method and this Mac's display limit
how far these rankings generalize.

### Excluded measurements

We kept the [unscored trials](latency-unscored-2026-12-20.ndjson)
apart from the accepted runs. Three extra Ghostty launches on the wide
grid showed a smaller marker ID after a larger one during idle keys.
This could happen in rendering or capture. We repeated those launches
under the same ordering requirement used for every terminal.

The independent 120 Hz phases in those three trials had ordered IDs.
As a sensitivity check, pooling those phases with the five accepted
Ghostty launches gives 113.73 observations/s and 18.98 / 23.86 ms
median / p95. The table and chart use only the five complete launches.

On the default grid three more Ghostty launches had reversals
during typing. One also had reversals at 120 Hz. Pooling just the
seven ordered 120 Hz phases gives 99.67/s and 20.20 / 23.05 ms.
A separate Alacritty launch lost focus. We excluded it in full.
One Latty launch stopped during typing on focus loss and two more
could not see the full-size window in the macOS overview. They
stopped before completion and produced no trial record. We resumed
with the same configuration after restoring the test window.

## Measuring the pipeline

We ran the compiled Bun 1.5.0 driver and release Rust processes with a
real PTY on an M3 Pro, macOS 27.0.1 and a 2× 120 Hz display.
The [probe](../../crates/latty-engine/examples/terminal_probe/visual.rs)
scheduled fixed-rate redraws on absolute deadlines, using prebuilt
packets. The
[observer](../../scripts/bench/terminals/observe.swift) recorded the
first compositor display time of each distinct marker on the same Mach
clock. This excludes physical keyboard latency, scanout and panel response.

Each visual launch posted 30 keys at rest and 30 during full-screen 60 Hz
updates. It sent 800 single-row updates and 800 full-screen updates
at 60 Hz, followed by 1,200 full-screen updates at 120 Hz. Typing delay
starts just before posting the key. Redraw delay starts just before
writing the packet. The median and p95 for latency pool observed events.
The deadline column counts every scheduled write, including unseen IDs.
At 120 Hz, 16.67 ms covers two refresh periods. A missing ID may reflect
coalescing anywhere from the parser to the observer.

CPU counters ran with display capture off in separate ten-second phases
in the same launches, after ten seconds of warmup. We left the window
idle for five seconds before capture. Resource columns report the median
across launches. The paired runs used process counters. The field used
`ps` for all five terminals. Compare CPU within the same test.
One fully occupied core uses 1,000 ms/s. Latty CPU and RSS include the
driver, engine and host. The benchmarks exclude the producer and observer
from app CPU. Memory figures use process RSS and can count shared pages
more than once.

## Repeat a comparison

Follow the [desktop setup](../terminals.md#reproduce) and set `BEFORE`
and `AFTER` to the two app directories. Keep the test window in front.
For the default grid use `aot,base` and omit `LATTY_BENCH_SIZE`,
`--cols` and `--rows`. We alternated the starting order each round.

```sh
export LATTY_BASE_AOT="$BEFORE/latty" LATTY_AOT="$AFTER/latty"
export LATTY_BASE_ENGINE="$BEFORE/latty-engine" LATTY_ENGINE="$AFTER/latty-engine"
export LATTY_BASE_HOST="$BEFORE/mirin-metal-host" LATTY_METAL_HOST="$AFTER/mirin-metal-host"
LATTY_BENCH_SIZE=1386x840 bun scripts/bench/terminals.ts \
  --cols=172 --rows=43 --terminals=base,aot --rounds=6 \
  --resources --steady --visual-only --long-visual --out=/tmp/latty-pair.json
bun scripts/bench/terminals/metrics.ts /tmp/latty-pair.json
bun scripts/bench/terminals/latency.ts /tmp/latty-pair.json
bun scripts/bench/terminals/rank.ts /tmp/latty-pair.json within
```

The scripts also accept archived NDJSON. To isolate the host, use
the updated driver and engine on both sides with the two release hosts
in four rounds. For [CPU repeats](latency-stages.md#checking-cpu-time-again)
remove `--visual-only --long-visual`, reverse the starting order and run eight rounds.

For five terminals set `APPS` to the directory of app bundles. Omit the three
size variables, `--cols` and `--rows` for the default grid. To recover from
an interruption add `--resume` to the original command.

```sh
LATTY_BENCH_SIZE=1386x840 LATTY_RIO_WIDTH=1384 LATTY_RIO_HEIGHT=700 \
  bun scripts/bench/terminals.ts --apps="$APPS" --cols=172 --rows=43 \
  --terminals=aot,ghostty,alacritty,wezterm,rio --rounds=5 \
  --steady --visual-only --long-visual --out=/tmp/latty-field.json
bun scripts/bench/terminals/rank.ts /tmp/latty-field.json p50
bun scripts/bench/terminals/rank.ts /tmp/latty-field.json visible
bun scripts/bench/terminals/deadlines.ts --check
```

The [chart generator](../../scripts/bench/terminals/deadlines.ts) checks
the compiled binaries, probes, grids, launch order and byte counts.
Running it without `--check` writes a complete HTML file to stdout.
The script also accepts six input paths, wide then default for each
of the app, host and five-terminal comparisons.

## Executables

The archives contain full SHA-256 digests. Here are their prefixes.

| Build | Compiled driver | PTY engine | Mirin host |
| --- | --- | --- | --- |
| Before | `f7acb2dc9d62` | `14445482c559` | `b8da76751be4` |
| Updated | `721b6e5c3663` | `70b667841ef1` | `3091fb851ac3` |
| Host control | `721b6e5c3663` | `70b667841ef1` | `ca5eb0cec014` |

The earlier bundle used the app code at Latty `0f0d5f8` with Mirin
`3640fe94`. The updated driver used the same app code at `582a064`
with Mirin's [updated wire encoder](https://github.com/Netko-Labs/mirin/pull/133).
Its Rust engine came from `8410bc5` and its host from
[Mirin `d9a50f21`](https://github.com/Netko-Labs/mirin/pull/134).
The control host used Mirin `431fbb1b`. As in the
[earlier builds](repeat-120.md), we used Dashi UI from
`release/0.10.0`, libghostty-vt 1.1.0 and Rust 1.99.0. Bun can
change the executable digest when only benchmark files differ.
Use the corrected probe from `375987e` or later for all builds.
