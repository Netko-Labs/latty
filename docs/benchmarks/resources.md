# CPU and memory at 120 Hz

## Measuring a release

See [the desktop setup](../terminals.md#reproduce) for prerequisites and window controls.
With `--steady`,
the probe follows the two 60 Hz phases with 1,200 full screens over ten
seconds at 120 Hz and five quiet seconds. All four phases run before the
window observer attaches. Use the separate marker test to assess how many
writes actually appeared. The usual `ps` measurements include CPU and RSS.

Add `--resources` to use high-resolution macOS process counters for every
terminal in a run. When a terminal refuses those counters, run the entire
comparison without that option. Avoid mixing different samplers within a
comparison. With the option enabled, RSS and the macOS physical footprint are
snapshots taken at each phase boundary. The archive also stores the peak
footprint since each process started. Their peaks can occur at different
times. CPU, instruction and cycle counts are differences over the phase.
The [counter helper](../../scripts/bench/terminals/usage.c) samples only
the selected processes and converts Mach ticks to nanoseconds.

Run `bun run build:app` first to include the `aot` target. The target uses
the compiled driver and its two siblings in `target/app`. Set `LATTY_AOT`
to test another folder. An earlier `base` may use `LATTY_BASE_APP` for a
source entry point or `LATTY_BASE_AOT` for a compiled executable. Each
compiled build uses the matching engine and host overrides when supplied.
To separate a runtime upgrade from the rest, set `LATTY_PRIOR_BUN` to an
earlier Bun executable and include `prior,base` with `LATTY_BASE_APP` set.
Both launch that entry point with the same reference engine and host.
