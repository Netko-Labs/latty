# Swapping the Rust binary in a live terminal

[Whole app](row-groups.md) · [Standalone replay](replay-120.md) · [Wide trials](live-rust-wide-2026-12-20.ndjson) · [Default trials](live-rust-small-2026-12-20.ndjson)

The whole-app comparison changed the driver and PTY timer as well as the
renderer. This test keeps both fixed. We put the same compiled Latty
driver (`455ab9629f76`) and engine (`14445482c559`) beside each Rust
binary. That keeps React, the terminal process and the transport in the run.

- The starting Mirin host is `79a0fa17` (`97f6adbf4294`).
- The updated host is `3640fe94` (`b8da76751be4`). Compared with
  the host in the [five-terminal comparison](row-groups.md#five-terminals),
  this build also skips an unnecessary idle timer outside glibc Linux.
  This comparison measures all the host changes together.

## Cost and delivery

There are eight pairs per grid, with the opening order changing each
round. We scheduled 9,600 writes per build and grid at 120 Hz.
A separate pass recorded CPU and memory with capture off. The table
reports the median cost across launches in CPU ms/s and millions of
instructions per second. One busy core uses 1,000 ms/s. The RSS and
physical footprint columns cover all app processes in MiB.
Delay starts just before a PTY write and ends at its first observed
marker. Missing IDs count against both rate and deadline coverage.

| Cells | Build | Host 60 | Host 120 | Host M inst/s | App 60 | App 120 | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 190.8 | 260.8 | 1862 | 307.3 | 415.3 | 167.8 | 214.0 |
| 172 × 43 | Updated | 155.9 | 207.1 | 1106 | 292.6 | 412.7 | 165.6 | 212.9 |
| 93 × 23 | Starting | 183.2 | 236.0 | 697 | 272.3 | 357.1 | 153.8 | 164.8 |
| 93 × 23 | Updated | 174.5 | 228.5 | 482 | 274.9 | 364.7 | 153.6 | 163.9 |

| Cells | Build | Seen | Seen/s | Within 16.67 ms | Median ms | p95 ms | Median gap ms | p95 gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 9509 | 118.863 | 11.0% | 28.67 | 33.51 | 8.33 | 8.99 |
| 172 × 43 | Updated | 9441 | 118.013 | 14.1% | 29.37 | 35.91 | 8.34 | 9.12 |
| 93 × 23 | Starting | 9518 | 118.975 | 43.1% | 17.35 | 26.96 | 8.31 | 10.27 |
| 93 × 23 | Updated | 9554 | 119.425 | 35.3% | 19.15 | 30.57 | 8.30 | 10.65 |

On the wide grid the host used less CPU in all eight pairs, with
20.6% lower median time, 40.6% fewer instructions and 39.5% fewer
cycles per second. Median app CPU fell 0.6% and was lower in three
pairs. This was not a consistent reduction across the whole app.
The compositor showed 68 fewer IDs over 80 seconds. Median delay
rose 0.70 ms and p95 rose 2.40 ms. Four pairs had lower median delay.

On the default grid the updated host executed 30.8% fewer instructions
but used less CPU in just four pairs. Median host CPU fell 3.2% while
the whole app used 2.1% more CPU. The new host showed 36 more IDs
over 80 seconds, with more visible writes in five pairs and ties in
two. Median delay rose 1.80 ms and p95 rose 3.61 ms. The updated
host delivered every ID in 53 of 80 blocks here and 37 of 80 on
the wide grid.

At either size, close to 120 distinct updates per second leaves room
for delay on individual writes. Only 190 wide writes and 32 small
writes on the new host reached the compositor within one refresh.

### A pause during the wide run

The largest gap was 53.08 ms in pair 7 with the updated host.
In the 120 Hz pass the compositor went from index 518 to 519, counting
from zero. The probe started those writes 8.18 ms apart, then paused
57.59 ms before starting 520. The observer received frames 516–518
within 0.314 ms of one another after a delay. The probe then started
520–527 in 9.54 ms. Only 527 appeared after 519. The timestamps show
a pause in both sending and observation, so they cannot assign its
cause to the renderer. The counts and gaps retain this launch.

## Where the CPU time went

At 172 × 43 the unchanged driver and engine spent more time on CPU
with the new host, while their instruction counts changed by less
than 1%. Across all three processes we measured fewer cycles per
millisecond of CPU time. A drop in instructions or cycles need not
translate to the same reduction in CPU time. We did not measure power
or identify which cores ran the work.

Each column is the median across launches. The two ratios are medians
of per-launch ratios, so dividing the adjacent medians can give
different numbers. The counters use the 120 Hz period with capture off.

### Wide window

| Process | Build | CPU ms/s | M inst/s | M cycles/s | Inst/cycle | M cycles/CPU ms | RSS MiB | Footprint MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Driver | Starting | 92.1 | 699.1 | 200.3 | 3.51 | 2.15 | 59.2 | 9.7 |
| Driver | Updated | 123.7 | 703.2 | 207.7 | 3.40 | 1.63 | 59.2 | 10.8 |
| Rust host | Starting | 260.8 | 1862.4 | 547.7 | 3.40 | 2.10 | 104.1 | 201.2 |
| Rust host | Updated | 207.1 | 1105.7 | 331.4 | 3.33 | 1.58 | 101.5 | 199.0 |
| Engine | Starting | 62.7 | 601.0 | 126.3 | 4.77 | 2.02 | 4.6 | 3.0 |
| Engine | Updated | 82.6 | 602.4 | 126.6 | 4.76 | 1.54 | 4.6 | 3.0 |

### Default window

| Process | Build | CPU ms/s | M inst/s | M cycles/s | Inst/cycle | M cycles/CPU ms | RSS MiB | Footprint MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Driver | Starting | 81.3 | 246.7 | 176.7 | 1.40 | 2.19 | 50.8 | 8.9 |
| Driver | Updated | 90.9 | 247.1 | 194.7 | 1.27 | 2.10 | 51.2 | 9.2 |
| Rust host | Starting | 236.0 | 696.8 | 483.9 | 1.44 | 2.03 | 99.1 | 153.8 |
| Rust host | Updated | 228.5 | 482.2 | 433.3 | 1.11 | 1.96 | 98.6 | 152.7 |
| Engine | Starting | 38.7 | 191.1 | 78.4 | 2.44 | 2.04 | 3.7 | 2.1 |
| Engine | Updated | 40.9 | 191.1 | 85.7 | 2.23 | 2.02 | 3.7 | 2.1 |

## Continuous updates

A full block contains every one of 120 scheduled IDs, including late
arrivals. The longest run counts consecutive IDs in a single launch.
See the [definitions](row-groups.md#how-long-the-terminal-held-every-update).

| Cells | Build | Within 8.33 ms | Full blocks | Longest run | p99 gap ms | Worst gap ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 0 | 38 / 80 | 874 | 13.94 | 27.95 |
| 172 × 43 | Updated | 190 | 37 / 80 | 1,183 | 16.40 | 53.08 |
| 93 × 23 | Starting | 2 | 44 / 80 | 927 | 11.79 | 25.23 |
| 93 × 23 | Updated | 32 | 53 / 80 | 1,193 | 11.37 | 28.84 |

### Other costs

The table shows median key-to-visible delay
at rest and during bursts of output. The last three columns cover full
screen writes at 60 Hz, with 6,400 scheduled IDs per build and grid.
All times are in ms.

| Cells | Build | Idle key ms | Busy key ms | Seen 60 | Median 60 | p95 60 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Starting | 11.47 | 11.87 | 6400 | 12.46 | 19.56 |
| 172 × 43 | Updated | 11.53 | 11.87 | 6400 | 13.55 | 19.26 |
| 93 × 23 | Starting | 11.31 | 11.67 | 6400 | 13.09 | 18.54 |
| 93 × 23 | Updated | 11.50 | 11.86 | 6400 | 11.63 | 17.70 |

## Every pair

All values run from starting to updated, regardless of launch order.
One pair contains two ten-second capture samples and two ten-second
CPU samples at 120 Hz. Delay in the pairs is the launch median. The
summary pools observations across all eight launches per build.

### 172 × 43

| Pair | First | Host CPU | App CPU | Seen/s | Median delay ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | Starting | 245.7 → 185.6 | 396.4 → 361.1 | 119.5 → 119.9 | 10.94 → 30.15 |
| 2 | Updated | 279.6 → 202.5 | 443.9 → 406.4 | 119.4 → 117.5 | 31.13 → 35.48 |
| 3 | Starting | 263.0 → 210.4 | 417.8 → 421.8 | 117.9 → 116.5 | 28.89 → 17.12 |
| 4 | Updated | 258.7 → 181.0 | 412.8 → 349.4 | 119.4 → 119.8 | 28.40 → 29.65 |
| 5 | Starting | 266.1 → 213.4 | 431.4 → 431.7 | 118.8 → 118.6 | 17.85 → 27.49 |
| 6 | Updated | 242.4 → 207.5 | 390.7 → 409.2 | 118.2 → 113.6 | 33.12 → 17.10 |
| 7 | Starting | 254.9 → 206.8 | 406.2 → 416.1 | 118.3 → 118.8 | 25.75 → 11.97 |
| 8 | Updated | 268.4 → 211.7 | 422.8 → 423.3 | 119.4 → 119.4 | 29.61 → 29.42 |

### 93 × 23

| Pair | First | Host CPU | App CPU | Seen/s | Median delay ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | Starting | 220.7 → 221.5 | 337.8 → 362.6 | 119.5 → 119.5 | 17.23 → 16.54 |
| 2 | Updated | 234.4 → 235.4 | 351.1 → 366.8 | 118.1 → 119.8 | 11.40 → 30.17 |
| 3 | Starting | 232.2 → 158.2 | 354.9 → 254.5 | 118.0 → 119.4 | 26.49 → 17.70 |
| 4 | Updated | 257.5 → 212.5 | 389.5 → 334.1 | 119.2 → 119.4 | 22.63 → 10.68 |
| 5 | Starting | 253.8 → 249.4 | 388.8 → 394.2 | 119.0 → 119.0 | 25.05 → 17.71 |
| 6 | Updated | 189.9 → 199.4 | 285.3 → 322.8 | 119.7 → 119.2 | 12.75 → 15.31 |
| 7 | Starting | 246.3 → 257.7 | 364.3 → 402.1 | 119.6 → 119.9 | 12.70 → 22.08 |
| 8 | Updated | 237.6 → 235.9 | 359.2 → 368.2 | 118.7 → 119.2 | 15.11 → 24.20 |

## Repeat the test

Follow the [build and desktop setup](row-groups.md#repeat-the-tests).
Set `BEFORE_HOST` and `UPDATED_HOST` to absolute paths to the two release
host executables. Use `target/app` from the grouped build for both runs.
Check the compiled driver and engine hashes before comparing results.

```sh
set -e
export LATTY_AOT="$PWD/target/app/latty" LATTY_BASE_AOT="$PWD/target/app/latty"
export LATTY_ENGINE="$PWD/target/app/latty-engine" LATTY_BASE_ENGINE="$PWD/target/app/latty-engine"
export LATTY_BASE_HOST="$BEFORE_HOST" LATTY_METAL_HOST="$UPDATED_HOST"
out=$(mktemp -d)
for grid in wide small
do
  if [ "$grid" = wide ]
  then
    cols=172 rows=43
    export LATTY_BENCH_SIZE=1386x840
  else
    cols=93 rows=23
    unset LATTY_BENCH_SIZE
  fi
  bun scripts/bench/terminals.ts --visual-only --steady --resources --long-visual \
    --terminals=base,aot --rounds=8 --cols="$cols" --rows="$rows" --out="$out/$grid.json"
  bun scripts/bench/terminals/archive.ts "$out/$grid.json" > "$out/$grid.ndjson"
  bun scripts/bench/terminals/metrics.ts "$out/$grid.ndjson"
  bun scripts/bench/terminals/rank.ts "$out/$grid.ndjson"
done
```
