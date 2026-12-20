# Memory in a long-lived Latty window

[All live results](row-groups.md) · [Wide window](grouped-recovery-wide-2026-12-20.ndjson) · [Default window](grouped-recovery-small-2026-12-20.ndjson)

We kept the same window, shell probe and process group alive through
eight bursts of output. We took a first reading after two seconds
of rest. Each burst rewrote the screen 1,200 times over ten seconds
and paused for five seconds. After the last burst we took twelve
readings, five seconds apart, over a minute of quiet. There was no
screen capture or synthetic input. Each burst repeated the 10-bit
marker used for the regular CPU pass, sending 20,178,000 bytes in a
wide window and 5,931,600 at the default size.

Each grid used four fresh windows. The updated build ran first
and last. The starting build ran in between. Each table shows the
median of the two windows for a build at that moment. All eight bursts
share state and memory. Treat each build as two independent launches,
with 19,200 writes between them. These observations cover the first
three minutes in each window and cannot establish a long-term leak rate.

CPU is user and system time during the preceding phase, in ms/s.
Each memory column is a snapshot in MiB at the end of the phase.
App totals sum the driver, engine and host. Summed resident memory
can count shared pages more than once. Footprint uses the physical
footprint recorded for each process. The host columns are part of
the app totals. They are especially useful for identifying which
process kept memory after the burst ended.

## 172 × 43

| Phase | Build | App RSS | App footprint | Host RSS | Host footprint | App CPU | Host CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle | Starting | 124.2 | 73.6 | 95.9 | 63.7 | 0.70 | 0.31 |
| Idle | Updated | 124.1 | 73.4 | 95.8 | 63.5 | 0.71 | 0.20 |
| Burst 1 | Starting | 161.3 | 235.9 | 104.9 | 201.9 | 412.28 | 266.18 |
| Burst 1 | Updated | 165.9 | 236.9 | 102.1 | 199.3 | 381.48 | 193.91 |
| Burst 4 | Starting | 166.3 | 216.0 | 104.9 | 202.4 | 437.30 | 284.73 |
| Burst 4 | Updated | 166.4 | 210.6 | 102.1 | 199.3 | 415.22 | 210.40 |
| Burst 8 | Starting | 168.4 | 215.5 | 105.2 | 203.1 | 415.48 | 265.63 |
| Burst 8 | Updated | 168.0 | 211.6 | 102.1 | 199.6 | 390.25 | 203.28 |
| +5 s | Starting | 168.4 | 149.7 | 105.2 | 137.5 | 2.58 | 0.21 |
| +5 s | Updated | 167.9 | 139.1 | 102.1 | 127.7 | 2.00 | 0.23 |
| +15 s | Starting | 167.8 | 102.8 | 104.7 | 90.8 | 0.52 | 0.15 |
| +15 s | Updated | 167.4 | 98.3 | 101.5 | 87.0 | 0.45 | 0.08 |
| +60 s | Starting | 167.8 | 102.8 | 104.7 | 90.8 | 0.05 | 0.05 |
| +60 s | Updated | 167.4 | 98.3 | 101.5 | 87.0 | 0.04 | 0.04 |

### What changed after output

With the updated build, app footprint fell from 211.6 MiB after the
eighth burst to 139.1 MiB after five seconds, 109.1 MiB after ten and
98.3 MiB after fifteen. It remained at 98.3 MiB at the end of the
minute. The host accounted for 112.6 MiB of the 113.3 MiB drop.
App RSS fell only 0.6 MiB over that minute.

Compared with the starting build, the updated app used 3.8 MiB less
footprint after burst eight and 4.5 MiB less after a minute of rest.
The updated host used almost the same RSS at bursts one and eight
(102.1 MiB each). The entire app ended 43.3 MiB above its initial
RSS, with 25.0 MiB more physical footprint.

## 93 × 23

| Phase | Build | App RSS | App footprint | Host RSS | Host footprint | App CPU | Host CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle | Starting | 123.0 | 46.7 | 95.4 | 37.5 | 0.47 | 0.27 |
| Idle | Updated | 123.1 | 46.8 | 95.6 | 37.6 | 0.42 | 0.24 |
| Burst 1 | Starting | 146.1 | 165.8 | 99.1 | 153.8 | 383.46 | 263.09 |
| Burst 1 | Updated | 147.5 | 163.9 | 98.8 | 151.9 | 379.25 | 238.56 |
| Burst 4 | Starting | 152.6 | 165.5 | 99.3 | 155.5 | 372.32 | 256.20 |
| Burst 4 | Updated | 155.2 | 162.4 | 98.9 | 152.2 | 367.79 | 232.82 |
| Burst 8 | Starting | 153.3 | 165.5 | 99.3 | 155.5 | 325.79 | 222.42 |
| Burst 8 | Updated | 156.0 | 162.7 | 98.9 | 152.5 | 335.06 | 212.77 |
| +5 s | Starting | 153.3 | 141.4 | 99.3 | 131.4 | 0.91 | 0.22 |
| +5 s | Updated | 156.0 | 117.4 | 98.9 | 107.3 | 1.23 | 0.24 |
| +15 s | Starting | 152.8 | 72.7 | 98.8 | 62.7 | 0.75 | 0.18 |
| +15 s | Updated | 155.5 | 70.5 | 98.4 | 60.3 | 0.34 | 0.14 |
| +60 s | Starting | 152.8 | 56.4 | 98.8 | 46.5 | 0.07 | 0.03 |
| +60 s | Updated | 155.5 | 54.4 | 98.4 | 44.3 | 0.11 | 0.09 |

The updated app used 162.7 MiB of physical footprint at the end of
burst eight, 70.5 MiB after 15 seconds and 54.4 MiB after a minute.
Its host accounted for 108.2 MiB of the 108.3 MiB drop. The two
launches in each build can release memory at different times.

From burst one to eight, the updated host added 0.1 MiB of RSS
and 0.6 MiB of physical footprint. In the same interval, the app
added 8.5 MiB of RSS. After a minute at rest its footprint was
7.6 MiB above initial idle and 2.0 MiB below the starting build.
App RSS was 2.7 MiB above the starting build. A change in RSS alone
would give the opposite impression of the physical memory cost.

## Repeat the measurement

Use the same [starting binaries, probe and release build](row-groups.md#repeat-the-tests).
Run this in the same Latty checkout with `BEFORE_APP`, `BEFORE_HOST` and
`BEFORE_ENGINE` set to those absolute paths.

```sh
set -e
export NODE_ENV=production
export LATTY_AOT="$PWD/target/app/latty" LATTY_BASE_AOT="$BEFORE_APP/latty"
export LATTY_ENGINE="$PWD/target/app/latty-engine" LATTY_BASE_ENGINE="$BEFORE_ENGINE"
export LATTY_METAL_HOST="$PWD/target/app/mirin-metal-host" LATTY_BASE_HOST="$BEFORE_HOST"
for grid in wide small
do
  if [ "$grid" = wide ]
  then
    export LATTY_BENCH_SIZE=1386x840
  else
    unset LATTY_BENCH_SIZE
  fi
  out=$(mktemp -d)
  i=0
  for name in aot base base aot
  do
    i=$((i + 1))
    bun scripts/bench/recovery.ts "$name" "$out/$i.json"
  done
  bun scripts/bench/recovery-pairs.ts "$out/1.json" "$out/2.json" "$out/3.json" "$out/4.json" \
    > "$out/$grid.ndjson"
  bun scripts/bench/recovery-pairs.ts --check "$out/$grid.ndjson"
done
```

Use `bun scripts/bench/recovery-pairs.ts --check` with either archive
above to see all 28 phases. The [paired reader](../../scripts/bench/recovery-pairs.ts)
checks process totals, per-phase output, timestamps, launch order and
the hashes of the builds and instruments before taking medians.
