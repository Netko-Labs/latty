# Playing a recorded patch stream directly into the Rust host

[Back to the live terminal study](row-groups.md)

We sent the same six-grid patch stream to both hosts from a standalone
Bun sender. This feed has a different mix of text and colours from the
screen used in the live terminal test. There is no terminal engine or
React driver here. A marker identifies the arrival of each screen at
the compositor. The starting host is Mirin `79a0fa17`, the updated host
is `b2882219`. The [build table and commands](row-groups.md#builds-and-method)
give their hashes and setup.

## All 24 launches

Each launch had a ten-second visual pass and another ten seconds
with capture off to measure CPU, instructions, cycles and memory. In
each pass the sender scheduled 1,200 frames. The [raw launches](grouped-host-2026-12-20.ndjson)
include write times, scheduled origins, observed IDs and process counters.
We pooled observed delays within each build. Late sends count writes
at least one refresh behind schedule across both passes. A missing
marker counts against both delivery and the percentage within 16.67 ms.

| Set | Build | Seen | Within 16.67 ms | Median ms | p95 ms | Host CPU ms/s | M inst/s | M cycles/s | Late sends |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Starting | 4800 | 81.8% | 15.18 | 18.57 | 337.5 | 1828 | 601 | 0 |
| 1 | Updated | 4800 | 88.3% | 14.66 | 17.50 | 368.2 | 1061 | 696 | 0 |
| 2 | Starting | 4800 | 77.6% | 15.05 | 18.28 | 375.5 | 1827 | 619 | 0 |
| 2 | Updated | 4800 | 92.6% | 14.53 | 17.28 | 348.1 | 1060 | 683 | 2 |
| 3 | Starting | 4790 | 57.1% | 14.30 | 33.41 | 365.7 | 1824 | 739 | 0 |
| 3 | Updated | 4773 | 43.8% | 16.94 | 32.24 | 378.5 | 1062 | 686 | 22 |
| All | Starting | 14390 | 72.2% | 15.09 | 31.78 | 362.8 | 1826 | 645 | 0 |
| All | Updated | 14373 | 74.9% | 14.94 | 27.58 | 368.2 | 1061 | 689 | 24 |

The [inclusive deadline](latency-method.md#checking-the-excluded-launches)
counts two exact ties missed by the original summary, one per build.
In the third set the updated host met the deadline for 2,100 of
4,800 writes. Both overall percentages are unchanged at this precision.

The first set showed all 4,800 IDs on each build. Host CPU rose
9.1% on that set even though the new build executed 42% fewer
instructions. We added two more sets of four pairs to check that
surprising result. The middle set reversed the opening order. The
new build used less CPU in the second set and more in the third.
Of 24 late sends to the updated build, 23 were during observation
and one was in a separate CPU pass. The table retains every launch.
A late send and a missing marker measure different things. The starting
build missed ten IDs even though the sender was on time.

The host used less CPU in six of twelve pairs. The median across all
twelve launches per build rose 1.5%. The updated host executed 41.9%
fewer instructions per second but used 6.8% more cycles. Neither the
instruction count nor the CPU change in the live app predicts CPU
time here. The test does not identify a cause for the variation.

## Visible updates

The two hosts delivered 119.92 and 119.78 distinct updates/s. The
updated build missed 17 more IDs out of 14,400. Median write-to-visible
delay fell 0.15 ms. The p95 delay fell 4.20 ms, with much longer tails
for both builds in the last set. Each delay starts just before a write,
so a late send can affect spacing without counting towards the delay.

To check all launches from the Latty root, run

```sh
bun scripts/bench/terminals/host-results.ts docs/benchmarks/grouped-host-2026-12-20.ndjson
```

To repeat the per-set breakdown, run the same command on lines 1–8,
9–16 and 17–24 separately. Each line contains one whole launch.

## Replay the files

Prepare the [two apps and host binaries](row-groups.md#repeat-the-tests)
first. `BEFORE_HOST` should point to the starting Mirin executable.
From the grouped Latty checkout, run

```sh
set -e
export NODE_ENV=production
export LATTY_ENGINE="$PWD/target/app/latty-engine"
export LATTY_METAL_HOST="$PWD/target/app/mirin-metal-host"
out=$(mktemp -d)
bun scripts/bench/driver.tsx 64 "$out/mixed.ndjson" --mixed
for build in after before before after after before before after \
  before after after before before after after before \
  after before before after after before before after
do
  host="$BEFORE_HOST"
  if [ "$build" = after ]
  then
    host="$LATTY_METAL_HOST"
  fi
  bun scripts/bench/host.ts "$host" "$out/mixed.ndjson" >> "$out/host.ndjson"
done
bun scripts/bench/terminals/host-results.ts "$out/host.ndjson"
```
