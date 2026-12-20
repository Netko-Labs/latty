# Choosing the frame interval

For the later correction to this clock, see the [120 Hz tests](host-120.md#what-changed-in-the-engine).

Latty has to do two things during a burst of output. It should show recent
text quickly and it should preserve smooth motion. A high frame count alone
can hide a queue of old frames. A low delay can hide skipped updates.

These development experiments used two builds at a time, alternating launch
order in each pair. They ran on the same M3 Pro as the [desktop comparison](../terminals.md)
with the same probe and single-window observer. We used `--visual-only`
and kept the same input packets for each build. The archive uses `base` for
the first row in each table and `latty` for the second. These test binaries have
their own digests. The six-way comparison uses the final release binaries.

All timing columns are median / p95 in ms. The two redraw columns include
only observed full-screen IDs. **Within 16.7 ms** counts IDs seen within
1/60 second of write start among **all** scheduled 120 Hz writes. CPU is
the median in ms per second of scheduled output. All builds in this series
showed every full-screen 60 Hz marker and acknowledged every key.

## A shorter interval

[Four pairs at 93 × 23](pacing-2026-12-18.ndjson) changed only the interval
in [the engine](../../crates/latty-engine/src/pace.rs).

| Setting | Idle key | Busy key | 60 Hz full | 120 Hz full | 120 Hz seen | Within 16.7 ms | CPU at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 ms | 11.74 / 19.19 | 12.58 / 18.38 | 11.57 / 17.20 | 22.54 / 35.74 | 700/720 | 19.7% | 356.7 |
| 7 ms | 11.36 / 20.80 | 11.73 / 16.70 | 13.08 / 17.01 | 29.10 / 36.05 | 701/720 | 10.6% | 396.7 |

At 7 ms, the typing medians improved by less than a millisecond. The observer
saw one more rapid update, with a 6.56 ms increase in median delay and 40
additional ms of CPU time per second. We ruled it out.

## An interval of 1/120 second

An 8 ms minimum leaves room for 125 frame starts per second. We compared
that with a full 1/120 second measured from the start of the last frame,
rebasing after each late wake. An idle key without a visual change still
leaves the next frame available for the echo.

### [Six pairs at 93 × 23](interval-2026-12-18.ndjson)

| Setting | Idle key | Busy key | 60 Hz full | 120 Hz full | 120 Hz seen | Within 16.7 ms | CPU at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 ms | 12.32 / 20.97 | 12.00 / 17.11 | 11.42 / 17.93 | 20.42 / 33.06 | 1,053/1,080 | 33.9% | 426.7 |
| 1/120 s | 11.86 / 20.23 | 12.76 / 17.05 | 12.54 / 17.31 | 13.60 / 23.32 | 1,019/1,080 | 69.1% | 393.3 |

### [Four pairs at 172 × 43](interval-wide-2026-12-18.ndjson)

| Setting | Idle key | Busy key | 60 Hz full | 120 Hz full | 120 Hz seen | Within 16.7 ms | CPU at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 ms | 12.03 / 19.09 | 13.12 / 16.55 | 13.30 / 20.60 | 28.85 / 35.89 | 686/720 | 0.0% | 600.0 |
| 1/120 s | 11.92 / 18.89 | 12.26 / 17.71 | 15.09 / 23.22 | 17.13 / 30.04 | 677/720 | 35.6% | 590.0 |

The longer interval reduced the median and p95 at 120 Hz on both grids.
The share of rapid updates visible within 16.7 ms rose by about 35 percentage
points at each size. The observer saw 34 fewer rapid IDs on the small grid
and nine fewer on the large one. Median full redraws at 60 Hz took an extra
1.1 and 1.8 ms, respectively. With fast typing and full 60 Hz coverage
intact, we chose the shorter delay at high rates. The change does not
guarantee 120 distinct updates per second. A busy engine can combine
writes before sending a frame.

## Compensating for late wakeups

In [four large-window pairs](correction-2026-12-18.ndjson), the second build
kept its previous 120 Hz schedule if the clock woke up to 1.5 ms late.
This can shorten the next wait. A later wake restarted the schedule.

| Setting | Idle key | Busy key | 60 Hz full | 120 Hz full | 120 Hz seen | Within 16.7 ms | CPU at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8 ms | 11.53 / 19.88 | 12.52 / 16.72 | 16.39 / 20.90 | 24.80 / 36.82 | 702/720 | 23.6% | 616.7 |
| Correct late wakes | 12.38 / 20.61 | 12.98 / 17.61 | 14.97 / 21.43 | 29.53 / 33.08 | 719/720 | 0.4% | 610.0 |

We recovered almost all of the IDs but lost time on most updates. A simple
fresh deadline kept visible content more current.

## Two or three drawables

[Four large-window pairs](drawables-2026-12-18.ndjson) used the same 8 ms
engine and two builds of the earlier host before clip reuse. The second
host sets the maximum drawable count on `CAMetalLayer` to two.

| Setting | Idle key | Busy key | 60 Hz full | 120 Hz full | 120 Hz seen | Within 16.7 ms | CPU at 120 Hz |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Three | 12.32 / 21.16 | 12.92 / 17.36 | 12.88 / 19.30 | 30.50 / 38.37 | 702/720 | 0.1% | 606.7 |
| Two | 12.16 / 20.02 | 15.93 / 19.50 | 15.48 / 21.01 | 24.15 / 27.53 | 682/720 | 0.1% | 613.3 |

Two drawables reduced the delay of rapid updates but showed fewer of them.
Typing during output took about 3 ms longer. We kept three drawables.

## Waiting for a Metal presentation

We repeated the test after the [compact host and engine changes](host-120.md)
on a 172 × 43 grid. A prototype counted ordinary Metal submissions until
their presentation handlers ran. If three were still outstanding, it
deferred the next draw callback once and let the display link retry.
Synchronous resizing kept its normal path. No thread waited for a
notification. The driver and the engine were identical in the two builds.

[Four pairs](guard-wide-2026-12-19.ndjson) used the long foreground test
with the separate sustained CPU pass. Each build received 4,800 rapid
updates. The release host starts with hash `e202aba5fc0c`. The test host
starts with `10247f237a12`.

| Host | Seen | Within 16.67 ms | Median / p95 ms | Rust CPU ms/s | App CPU ms/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Compact | 4,710 | 28.0% | 21.26 / 30.94 | 224.1 | 402.8 |
| Defer once | 4,713 | 24.4% | 18.42 / 21.84 | 251.5 | 448.0 |

The prototype reduced p95 by 9.10 ms. It cost more Rust CPU in all four
pairs and a smaller fraction of the writes met the two-interval deadline.
We kept the existing presentation path.

## Reducing the correction for a late PTY frame

[Four wide-window pairs](pace-240-wide-2026-12-19.ndjson) held the
compact host fixed and changed the maximum timer correction. Both engines
restarted the schedule after 1.2 ms of delay. The 0.24 ms prototype
(`70f726f7c5ff`) gave the presentation queue more time to drain.

| Maximum correction | Updates/s | Within 16.67 ms | Median / p95 ms | Rust CPU ms/s | App CPU ms/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.45 ms | 118.00 | 18.6% | 23.95 / 34.92 | 221.7 | 396.8 |
| 0.24 ms | 117.35 | 54.3% | 13.03 / 28.06 | 230.6 | 418.5 |

The smaller correction cut median delay by 10.92 ms. It also cost
4.0% more host CPU and 5.5% more app CPU. Each build ran in four
separate launches. Only in the third did the smaller correction raise
the median delay. It raised app CPU in all four. We kept 0.45 ms for
the full comparison, where CPU and coverage matter as well as delay.

## Repeating a pair

Build two release versions following the [setup instructions](../terminals.md#reproduce).
For an engine comparison point both host variables to the same host. For
a drawable comparison point both engine variables to the same engine.
The following invocation runs four large-window pairs.

```sh
LATTY_BASE_ENGINE="$ENGINE_A" LATTY_ENGINE="$ENGINE_B" \
LATTY_BASE_HOST="$HOST_A" LATTY_METAL_HOST="$HOST_B" \
LATTY_BENCH_SIZE=1386x840 bun scripts/bench/terminals.ts \
  --cols=172 --rows=43 --terminals=base,latty --rounds=4 --visual-only \
  --out=/tmp/latty-pair.json
bun scripts/bench/terminals/metrics.ts /tmp/latty-pair.json
```

Omit the size, column and row settings for the smaller grid. Each of
the linked archives can also be read directly by the metrics script.
