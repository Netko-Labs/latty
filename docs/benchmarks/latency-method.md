# Reproducing Latty’s latency measurements

[Release comparisons](latency.md) · [Interactive deadlines](latency.html) · [Earlier protocol](latency-2026-12-20.md#measuring-the-pipeline)

## Measuring the pipeline

We ran the compiled Bun 1.5.0 driver and release Rust processes with a
real PTY on an M3 Pro, macOS 27.0.1 and a 2× 120 Hz display.
The [probe](../../crates/latty-engine/examples/terminal_probe/visual.rs)
scheduled fixed-rate redraws on absolute deadlines, using prebuilt
packets. The [observer](../../scripts/bench/terminals/observe.swift) recorded the
first compositor display time of each distinct marker on the same Mach
clock. This excludes physical keyboard latency, scanout and panel response.

Each visual launch posted 30 keys at rest, 30 during 60 Hz full-screen
updates and 30 during 120 Hz updates, in order. The observer required
a visible echo before scheduling the next key with a 47–87 ms delay.
Both loads used the same delay sequence. The probe then wrote 800
single-row and 800 full-screen updates at 60 Hz, followed by 1,200
full-screen updates at 120 Hz. Typing delay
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
  --resources --steady --visual-only --long-visual --busy-hz=both --out=/tmp/latty-pair.json
bun scripts/bench/terminals/metrics.ts /tmp/latty-pair.json
bun scripts/bench/terminals/latency.ts /tmp/latty-pair.json
bun scripts/bench/terminals/rank.ts /tmp/latty-pair.json within
```

The scripts also accept archived NDJSON. To isolate the host, use
four rounds with the updated driver and engine on both sides and the
two release hosts. For CPU repeats remove `--visual-only`, `--long-visual`
and `--busy-hz=both`. Reverse the starting order and use eight rounds.
Use `metrics.ts` for those CPU-only reports. The timing and ranking
scripts require a visual run.

For five terminals set `APPS` to the directory of app bundles. Omit the three
size variables, `--cols` and `--rows` for the default grid. To recover from
an interruption add `--resume` to the original command.

```sh
LATTY_BENCH_SIZE=1386x840 LATTY_RIO_WIDTH=1384 LATTY_RIO_HEIGHT=700 \
  bun scripts/bench/terminals.ts --apps="$APPS" --cols=172 --rows=43 \
  --terminals=aot,ghostty,alacritty,wezterm,rio --rounds=5 \
  --steady --visual-only --long-visual --busy-hz=both --out=/tmp/latty-field.json
bun scripts/bench/terminals/rank.ts /tmp/latty-field.json p50
bun scripts/bench/terminals/rank.ts /tmp/latty-field.json visible
bun scripts/bench/terminals/rank.ts /tmp/latty-field.json busy120
bun scripts/bench/terminals/deadlines.ts --check
```

The [chart generator](../../scripts/bench/terminals/deadlines.ts) checks
the compiled binaries, probes, grids, launch order and byte counts.
Running it without `--check` writes a complete HTML file to stdout.
The script accepts eight input paths, wide then default for the app,
host, field and display link comparisons in that order. Use
`--check --previous` to verify the [earlier chart](latency-2026-12-20.html).

## Executables

The first three identifiers after each build name are SHA-256 prefixes
of the executables. The last column gives the Git commit for the host
source. The archives include the full binary digests.

| Build | Compiled driver | PTY engine | Mirin host | Host commit |
| --- | --- | --- | --- | --- |
| Before | `f7acb2dc9d62` | `14445482c559` | `b8da76751be4` | `3640fe94` |
| Updated | `721b6e5c3663` | `70b667841ef1` | `75092afbfa7b` | `122f9819` |
| Host control | `721b6e5c3663` | `70b667841ef1` | `ca5eb0cec014` | `431fbb1b` |
| Display link control | `721b6e5c3663` | `70b667841ef1` | `3091fb851ac3` | `d9a50f21` |

The earlier bundle used the app code at Latty `0f0d5f8` with Mirin
`3640fe94`. The updated driver used the same app code at `582a064`
with Mirin's [updated wire encoder](https://github.com/Netko-Labs/mirin/pull/133).
Its Rust engine came from `8410bc5` and its host from
[Mirin `122f9819`](https://github.com/Netko-Labs/mirin/pull/136).
The control host used Mirin `431fbb1b`. As in the
[earlier builds](repeat-120.md), we used Dashi UI from
`release/0.10.0`, libghostty-vt 1.1.0 and Rust 1.99.0. Bun can
change the executable digest when only benchmark files differ.
Use the same probe and observer from Latty `0622d42` for all builds.

## Checking the excluded launches

The [offline check](../../scripts/bench/terminals/sensitivity.ts)
reads the same archive as the table plus the discarded attempts.
It matches the session, machine, grid, binary, round and terminal,
then selects the first recorded attempt for each affected place.
Only a repeated ID qualifies for the alternate calculation. It keeps
the earliest display time for each ID. The usual ordering, clock,
coverage and foreground checks still apply to that sequence.
This diagnostic never changes an archive or a score.

```sh
for grid in wide small; do
  bun scripts/bench/terminals/sensitivity.ts \
    docs/benchmarks/latency-terminal-$grid-2026-12-21.ndjson \
    docs/benchmarks/latency-unscored-2026-12-21.ndjson
done
```

Ghostty’s percentage visible within two periods changed from 14.78%
to 24.72% wide and from 57.60% to 37.12% at the default size. Latty's
percentage stayed at 17.92% and 42.27%. All four replacements used
the original work in full, including new writes after the repeated ID.

The deadline comparison includes exact ties. On a 24 MHz clock
400,000 ticks equal two 120 Hz periods. Multiplying the corresponding
floating point delay in ms by 60 can round up to 1000.0000000000001.
The table, chart and ranking now compare the delay directly to
1,000 / 60 ms. This includes one wide ID each for Ghostty and WezTerm
that the earlier formula missed.
