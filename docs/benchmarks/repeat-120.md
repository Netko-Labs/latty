# Reproducing the 120 Hz study

[Measurements](row-groups.md) · [Build hashes](row-groups.md#builds-and-method) · [Timing maps](host-120.html)

Use Mirin `79a0fa17` and Latty `5d4534d` for the starting driver. The
starting engine came from `c42c8e2`. Its production source and
lockfile are identical at `5d4534d`.
For the whole app, row grouping, replay, memory and five-terminal
comparisons use Mirin `b2882219` with Latty `bc95398`. The separate
[live Rust test](live-rust.md) uses Mirin `3640fe94` instead.
Run the benchmark scripts from the later Latty checkout that contains
these notes after you have built and saved the executables.

## Build and run

Follow the [desktop setup](../terminals.md#reproduce). Keep the binaries
from each build in separate folders. Set `BEFORE_APP` to the earlier
compiled Latty folder, `BEFORE_HOST` to the starting Mirin executable
and `BEFORE_ENGINE` to the starting engine. Use absolute paths. Set
`APPS` to the parent of the four comparison app bundles.
Use the Dashi checkout specified in [the branch file](../../.dashi-branch)
(`release/0.10.0`, with `packages/dashi-ui` at Git tree `f0bcfe96d837`).
Bun copies this local dependency on install. Prepare the matching
sibling sources separately if you use other revisions for development.
Compile each driver at the exact revision in the build table. Adding
benchmark files to the source tree changed the Bun 1.5.0 build ID even
with identical production sources. In clean snapshots on this Mac the
starting driver's SHA-256 began with `d84526ee5b3e` and the grouped
one with `455ab9629f76`.

In each build checkout run

```sh
set -e
bun install --frozen-lockfile
bun run libghostty
bun run build:app
```

Save each `target/app` folder before changing revisions. From the
checkout with these notes, set `AFTER_APP` to the grouped release
folder. For the commands in the other notes, `target/app` refers to
that folder. Use these commands for the main six comparisons.

```sh
set -e
cargo build --locked --release --example terminal_probe
export NODE_ENV=production
export LATTY_AOT="$AFTER_APP/latty" LATTY_BASE_AOT="$BEFORE_APP/latty"
export LATTY_ENGINE="$AFTER_APP/latty-engine"
export LATTY_METAL_HOST="$AFTER_APP/mirin-metal-host"
out=$(mktemp -d)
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
  for run in app rows
  do
    if [ "$run" = app ]
    then
      export LATTY_BASE_HOST="$BEFORE_HOST" LATTY_BASE_ENGINE="$BEFORE_ENGINE"
    else
      export LATTY_BASE_HOST="$LATTY_METAL_HOST" LATTY_BASE_ENGINE="$LATTY_ENGINE"
    fi
    bun scripts/bench/terminals.ts --visual-only --steady --resources --long-visual \
      --terminals=base,aot --rounds=4 --cols="$cols" --rows="$rows" \
      --out="$out/$run-$grid.json"
  done
  bun scripts/bench/terminals.ts --visual-only --steady --long-visual --apps="$APPS" \
    --terminals=aot,ghostty,alacritty,wezterm,rio --rounds=5 --cols="$cols" --rows="$rows" \
    --out="$out/terminal-$grid.json"
  for run in app rows terminal
  do
    file="$out/$run-$grid"
    bun scripts/bench/terminals/archive.ts "$file.json" > "$file.ndjson"
    bun scripts/bench/terminals/rank.ts "$file.ndjson"
  done
done
bun scripts/bench/terminals/host-study.ts --check
```

The last command verifies the map against twelve archives, including
the two layout comparisons and the two host swaps. For four comparisons
use the [four-file invocation](host-120.md#repeat-the-comparisons).
Run `bun scripts/bench/terminals/metrics.ts "$out/rows-wide.ndjson"` for
the process counters. Use the [standalone replay](replay-120.md#replay-the-files)
for recorded patches or the [live host test](live-rust.md#repeat-the-test)
for the same driver and PTY engine with two different Rust hosts.

## Linux checks

We built Mirin `b2882219` and Latty `bc95398` under Debian 12 on ARM64
with Rust 1.99.1 and Bun 1.5.0. The compiled app launched under X11
(Xvfb and Openbox) and under Dashi's Wayland compositor with software
rendering. With Noto Sans CJK installed, the previous host at
`674e3b9f` and the new one produced equal scene digests for all
240 standard scenes, 256 moving-cursor scenes and 256 decorated scenes
on each platform. The 24 Linux renderer checks and ten native X11 tests
passed. The host passed 579 library tests in each feature configuration
(default and `--no-default-features`) and 19 binary tests with defaults.
Ten opt-in library checks were skipped in each main run. We ran all five
grid timing fixtures separately. These are correctness checks. The
CPU, memory, rate and delay comparisons above use macOS.

The host at `3640fe94` also passed 580 library tests and 19 binary
tests on glibc Linux with and without default features. The new
regression test verifies that the timer is still available there.
