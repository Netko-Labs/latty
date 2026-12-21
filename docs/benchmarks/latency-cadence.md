# Typing while Latty redraws

[All release results](latency.md) · [Interactive deadlines](latency.html) · [Earlier timing breakdown](latency-stages.md)

A key can spend several milliseconds waiting to reach the test program
when the terminal is repainting. [Mirin #136](https://github.com/Netko-Labs/mirin/pull/136)
reduced this delay on a high-refresh Mac by letting Sumi leave the
native display link paused between on-time redraws during typing.

## Changing only the display link policy

We kept the compiled Latty driver and PTY engine fixed. The previous
host already had [Metal pacing](https://github.com/Netko-Labs/mirin/pull/134).
The new host changes how Sumi schedules a redraw on macOS 14 or newer
when the screen supports more than 60 Hz.

- If a window needs one redraw, Sumi can post it to the main queue
  without waking the display link. Repeated requests share the turn.
- A fast stream normally keeps the display link running. For 250 ms
  after a key press, a completed redraw can pause the link while
  retaining the original frame deadline. Only the timestamp of the
  last press is needed. No timer wakes an idle app.
- Explicit animation requests, a redraw arriving too early and work
  held for a power limit or outstanding Metal presentation still get
  a display tick. The high input rate path keeps presenting as before.

Four pairs on the [wide grid](latency-link-wide-2026-12-21.ndjson) and
four on the [default grid](latency-link-small-2026-12-21.ndjson)
alternated which host ran first. Each cell shows median / p95 ms for
120 key echoes, measured from synthetic key post to the first compositor
observation. The three conditions ran in the same window in each launch.

| Grid | Build | Idle | During 60 Hz | During 120 Hz |
| --- | --- | ---: | ---: | ---: |
| 172 × 43 | Previous | 10.58 / 15.86 | 20.54 / 28.84 | 31.34 / 44.73 |
| 172 × 43 | Updated | 10.97 / 20.11 | 16.46 / 27.61 | 23.78 / 35.68 |
| 93 × 23 | Previous | 10.50 / 18.37 | 18.64 / 26.97 | 27.37 / 36.95 |
| 93 × 23 | Updated | 10.77 / 17.74 | 15.20 / 23.62 | 24.21 / 35.80 |

The median fell in all eight pairs during 60 Hz output and six of
eight during 120 Hz output. The p95 fell in seven and six respectively.
At rest the median increased in six pairs. The wide p95 at rest rose
4.25 ms. These observations include each launch's first key.

The input half ends at program receipt. Echo begins there and ends
at the compositor. Below are independent medians in ms. Adding them
does not give the median of the whole path.

| Grid | Build | Idle to PTY | Idle echo | 60 to PTY | 60 echo | 120 to PTY | 120 echo |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Previous | 1.63 | 8.10 | 5.72 | 12.39 | 6.30 | 26.27 |
| 172 × 43 | Updated | 2.02 | 9.07 | 1.51 | 15.10 | 3.49 | 22.21 |
| 93 × 23 | Previous | 2.14 | 8.32 | 5.28 | 11.16 | 6.73 | 19.26 |
| 93 × 23 | Updated | 2.20 | 8.75 | 1.94 | 13.27 | 3.07 | 22.77 |

During 60 Hz output the wide program saw a key 4.21 ms sooner at
the median. The echo segment took 2.71 ms longer. At 120 Hz both
segments improved on the wide grid. The number of background writes
varies because the observer waits for each echo before sending the next
key. Of the 2,597 background writes at 60 Hz and 5,704 at 120 Hz, only
one interval exceeded twice the requested period.

## Redrawing without keys

Each release host received 4,800 full-screen writes per grid at 120 Hz.
The time to a visible update only counts observed IDs. Seen/s and the
share visible by 16.67 ms use all scheduled writes. CPU measures ms/s
in separate ten-second phases with capture off.

| Grid | Build | Observed | Seen/s | Median ms | p95 ms | By 16.67 ms | Host CPU | App CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Previous | 4,772 | 119.300 | 19.32 | 24.85 | 32.15% | 252.8 | 483.9 |
| 172 × 43 | Updated | 4,786 | 119.650 | 19.33 | 22.14 | 1.17% | 197.0 | 392.3 |
| 93 × 23 | Previous | 4,734 | 118.350 | 18.14 | 26.67 | 32.19% | 269.7 | 414.0 |
| 93 × 23 | Updated | 4,771 | 119.275 | 19.45 | 21.61 | 34.40% | 196.2 | 316.1 |

The updated host showed 51 more updates across the two grids. It
reduced the p95 in six pairs. The default median rose by 1.31 ms
and the wide share within two refresh periods fell to 1.17%.
The writer can run at a stable offset from the display for most of a
launch. See the [timing experiment](#varying-the-writer-timing) below.

App CPU fell in seven of eight 120 Hz pairs. Host instructions per
second changed by less than 1% at the median on both grids. At
60 Hz, app CPU on the wide grid changed from 296.1 to 260.7 ms/s
and on the default grid from 235.6 to 269.8 ms/s. The CPU benefit
varied by workload. A change in the processor's operating frequency
or the cores used can affect CPU time.

## Repeating the CPU measurement

We reversed the starting order and ran eight pairs on the [wide
grid](latency-cpu-link-wide-2026-12-21.ndjson) and eight at the
[default size](latency-cpu-link-small-2026-12-21.ndjson) with capture
off for the entire launch. The same two hosts received the same number
of bytes. CPU is in ms/s. The last three columns give host instructions
in millions/s, app RSS in MiB and physical footprint in MiB at 120 Hz.

| Grid | Build | App 60 | App 120 | Host 120 | Host M inst/s | RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Previous | 240.7 | 472.7 | 238.0 | 1103.3 | 165.3 | 212.8 |
| 172 × 43 | Updated | 240.8 | 464.9 | 231.1 | 1106.4 | 166.9 | 218.4 |
| 93 × 23 | Previous | 237.9 | 431.6 | 274.6 | 478.2 | 153.1 | 164.4 |
| 93 × 23 | Updated | 230.2 | 399.5 | 254.2 | 479.8 | 153.6 | 167.4 |

At 120 Hz, app CPU fell in five wide and six default pairs. The
median fell by 1.6% and 7.4%, a smaller change than in the first
comparison. At 60 Hz the wide median barely changed. The updated
build had a higher physical footprint in 15 of 16 pairs. This test
isolates the display link change. The [full-app figures](latency.md#repeating-the-cpu-measurements)
compare the original and updated stacks.

## Counting native callbacks

We added timing hooks in temporary builds for three more pairs on
each grid. The [wide](latency-cadence-wide-2026-12-21.ndjson) and
[default](latency-cadence-small-2026-12-21.ndjson) summaries count actual
display link callbacks, including callbacks that found no work. Draws
have a recorded window invalidation and Metal submission. The last
column counts the draws started by a local turn on the main queue.
Both kinds run on the UI thread. Arrows go from previous to updated.

| Grid | Work | Requests | Callbacks | Draws | From main queue |
| --- | --- | ---: | ---: | ---: | ---: |
| 172 × 43 | Keys at rest | 90 | 97 → 0 | 93 → 93 | 90 → 93 |
| 172 × 43 | Keys at 60 Hz | 90 | 634 → 1 | 567 → 548 | 547 → 547 |
| 172 × 43 | Keys at 120 Hz | 90 | 1,036 → 67 | 1,020 → 1,016 | 431 → 966 |
| 172 × 43 | Single row | 2,400 | 2,486 → 22 | 2,400 → 2,400 | 2,346 → 2,400 |
| 172 × 43 | Screen at 60 Hz | 2,400 | 2,511 → 48 | 2,408 → 2,413 | 2,351 → 2,409 |
| 172 × 43 | Screen at 120 Hz | 3,600 | 3,606 → 3,351 | 3,552 → 3,545 | 986 → 3,300 |
| 93 × 23 | Keys at rest | 90 | 99 → 0 | 93 → 93 | 88 → 93 |
| 93 × 23 | Keys at 60 Hz | 90 | 637 → 0 | 570 → 543 | 539 → 543 |
| 93 × 23 | Keys at 120 Hz | 90 | 1,042 → 81 | 1,021 → 1,005 | 281 → 943 |
| 93 × 23 | Single row | 2,400 | 2,528 → 31 | 2,400 → 2,400 | 2,299 → 2,400 |
| 93 × 23 | Screen at 60 Hz | 2,400 | 2,532 → 32 | 2,406 → 2,401 | 2,336 → 2,401 |
| 93 × 23 | Screen at 120 Hz | 3,600 | 3,603 → 3,567 | 3,556 → 3,550 | 2,557 → 3,120 |

The measurement window starts with a key post or a test write. It
ends 45 ms after the last receipt or write. The requests column counts only
the test keys or numbered writes. Draws can include background
updates, cursor changes and partial frames. The 60 Hz row tests
still drew all 4,800 updates with 53 native callbacks instead of 5,014.
The fast full-screen test with no keys kept the display link active.

For the 120 Hz full-screen tests, we matched the first driver frame
carrying each observed ID to the engine, host and compositor. We
excluded ambiguous matches such as overlapping patches before a
draw. Times below are medians in ms over matched writes. There
were 3,600 scheduled writes per host and grid.

| Grid | Host | Matched | PTY engine | Bun and React | Rust host | After submission | Entire path |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Previous | 3,461 | 1.08 | 0.69 | 5.73 | 11.38 | 18.93 |
| 172 × 43 | Updated | 3,495 | 1.37 | 0.82 | 1.28 | 16.03 | 20.04 |
| 93 × 23 | Previous | 3,514 | 0.98 | 0.65 | 1.45 | 12.73 | 16.68 |
| 93 × 23 | Updated | 3,478 | 0.30 | 0.48 | 1.07 | 13.37 | 15.93 |

The host interval starts at the driver patch and ends at Metal
submission. The final interval ends at ScreenCaptureKit's display time.
In the wide trace the host interval fell from 5.73 to 1.28 ms while the
post-submission interval rose from 11.38 to 16.03 ms. Saving CPU-side
time can move a wait downstream. Instrumentation also changes timing.
Use the uninstrumented comparisons above to judge release builds.

## Why the first key is different

Three instrumented launches on the wide grid recorded [270 keys](latency-key-path-2026-12-21.ndjson).
First covers one key per launch, later covers the remaining 87 at rest
and the two busy columns cover 90 keys each. VT is the engine's
terminal processing step.

| Median ms | First | Later | During 60 Hz | During 120 Hz |
| --- | ---: | ---: | ---: | ---: |
| Post call for key down | 9.685 | 0.063 | 0.023 | 0.017 |
| Post to Sumi key handler | 35.391 | 1.523 | 1.039 | 2.974 |
| Handler to decoded key | 0.092 | 0.172 | 0.151 | 0.129 |
| Decoded key to host output thread | 0.709 | 0.078 | 0.075 | 0.064 |
| Output thread to Bun | 0.106 | 0.142 | 0.162 | 0.111 |
| Driver receives key to command | 0.097 | 0.068 | 0.112 | 0.086 |
| Command to engine inbox | 0.039 | 0.050 | 0.051 | 0.040 |
| Engine inbox to VT | 0.045 | 0.063 | 0.069 | 0.053 |
| VT to program | 0.054 | 0.079 | 0.079 | 0.060 |
| Decoded key to program | 1.028 | 0.506 | 0.588 | 0.445 |
| Program to compositor | 18.930 | 8.442 | 15.100 | 22.044 |
| Key post to compositor | 55.565 | 10.901 | 16.866 | 23.847 |

The first call that posts a synthetic key took 9.69 ms at the median.
The clock from starting that call to entering Sumi's key handler
includes event posting and system delivery. Posting and delivery can
overlap. The trace cannot tell us how fast a physical keyboard would
wake an app. We kept the first key in every release comparison.

## Varying the writer timing

In a [first experiment on the wide grid](latency-paused-wide-2026-12-21.ndjson)
and [at the default size](latency-paused-small-2026-12-21.ndjson), Sumi
also paused after every on-time redraw during fast output without
typing. Typing became faster under both loads in every pair. At the
default size the host showed 38 fewer full-screen updates out of
4,800 at 120 Hz. The median rose from 14.08 to 16.06 ms.

To see how sensitive this was to timing, we ran a [separate probe](latency-phase-pilots-2026-12-21.ndjson).
We sent only the 1,200 full-screen updates. Every 120 writes we
added one tenth of a refresh period to all remaining deadlines. This
changes nine intervals by 0.83 ms. The rest stay one refresh apart.
Each row below has its own control. Cells show median / p95 ms with
missing IDs excluded.

| When the display link stays active | Grid | Pairs | Previous | Experiment |
| --- | --- | ---: | ---: | ---: |
| Only when a tick is required | 172 × 43 | 6 | 16.42 / 21.14 | 17.87 / 23.62 |
| Only when a tick is required | 93 × 23 | 6 | 14.97 / 23.89 | 15.19 / 24.27 |
| Continuous fast output between typing bursts | 172 × 43 | 6 | 16.51 / 21.45 | 17.03 / 21.22 |
| After yielding to a late presentation | 172 × 43 | 4 | 16.05 / 20.75 | 17.28 / 21.52 |
| After a late presentation sample | 172 × 43 | 4 | 16.26 / 20.43 | 17.20 / 21.80 |

The gap narrowed on the default grid. On the wide grid, pausing every
time increased the p95 in all six pairs. Keeping the link active for a
fast stream recovered most of that difference. The pilot used 240 ms
after a key, the release uses 250 ms. This isolated test sent no keys.

## Why we left the engine clock alone in this round

We tested three ways to start a reply earlier after a visible,
nonrepeating key. Each kept the original 120 Hz slots and required
at least 2 ms since both the last draw and its slot. A hint expired
after one refresh. These [short pilots](latency-echo-pilots-2026-12-21.ndjson)
used the same host on both sides of each pair. They are excluded from
the main comparison.

- **simple** considered a reply only when no PTY output was pending.
  Both builds used the host that paused after every on-time draw.
- **stream** also required three consecutive fast gaps. This and the
  next policy used the release host.
- **fresh** accepted an already pending update if another read
  followed the key. We reversed the starting order in a second set
  of six pairs on each grid.

These are median / p95 ms from key post to visible echo during 120 Hz
output. Wins count pairs with lower delay in the experiment.

| Policy | Grid | Pairs | Previous | Experiment | Median wins | p95 wins |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| simple | 172 × 43 | 6 | 27.14 / 36.01 | 24.14 / 35.52 | 5 | 5 |
| simple | 93 × 23 | 6 | 24.70 / 34.04 | 24.76 / 32.14 | 2 | 3 |
| stream | 172 × 43 | 6 | 24.23 / 35.91 | 23.91 / 28.51 | 4 | 5 |
| stream | 93 × 23 | 6 | 26.75 / 35.76 | 24.34 / 35.23 | 4 | 4 |
| fresh | 172 × 43 | 12 | 24.85 / 33.39 | 24.07 / 36.10 | 6 | 3 |
| fresh | 93 × 23 | 12 | 24.99 / 33.63 | 24.29 / 33.61 | 8 | 7 |

In [instrumented repeats](latency-echo-timing-2026-12-21.ndjson), stream
started 32 of 180 replies early. Fresh advanced 159 of 180, saving
about 1.9 ms per key before frame extraction. Neither triggered for
keys at rest or during 60 Hz output. The observed 60 Hz differences
are a useful check on launch variability. Fresh had a higher wide
p95 in nine of twelve pairs at 120 Hz. We left all three out.

## Reproduce the display link comparison

Use the [desktop instructions](latency-method.md#repeat-a-comparison) with
the updated driver and engine on both sides. Use four rounds and
`--busy-hz=both` with Latty's probe at `0622d42`. The previous
host was built at Mirin `d9a50f21`, SHA-256 prefix `3091fb851ac3`.
The updated host was built at `122f9819`, prefix `75092afbfa7b`.
Only the release measurements feed the chart. The timing hooks in
these diagnostic builds are absent from the release executables.
