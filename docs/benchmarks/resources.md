# Latty at 120 Hz

[Rust host replay and live PTY](host-120.md) ·
[Explore four Latty builds and four other terminals](resources.html) ·
[How we measured](#what-each-number-counts) · [Reproduce](README.md#reproduce-the-desktop-runs)

For a **172 × 43** terminal receiving 120 full screens per second, the
compiled app used **429.0 ms of CPU per second**, down from 534.9 with the
original release on Bun 1.4. Resident memory fell from **262.4 to 163.8 MiB**
and macOS physical footprint from **242.5 to 218.6 MiB**. Those are
reductions of 19.8%, 37.6% and 9.8% respectively.

In a separate display test, we observed **680 of 720** updates on the
compiled build. That averages 113.3 distinct markers per scheduled second.
Their median delay was 14.79 ms. We saw none within one 8.33 ms
interval during this test. The app can accept a 120 Hz stream while showing
fewer distinct updates and taking more than one refresh to show them.

At **93 × 23**, the default window size, CPU dropped by 13.3% and RSS by
62.9 MiB at 120 Hz. At 60 Hz the median increased. The compiled build used
306.2 ms/s against 272.9 ms/s on the original. The four compiled launches
ranged from 214.4 to 332.8 ms/s despite similar instruction counts.

We repeated the small-window test in [eight alternating pairs](repeat-small-2026-12-19.ndjson)
with the same counters, original on 1.4 and compiled build. At 60 Hz the
medians were 304.2 and 292.6 ms/s. Each used less CPU in four pairs,
so the direction at 60 Hz is inconclusive. At 120 Hz the medians were
392.6 and 353.5 ms/s. Compiled Latty used less CPU in seven pairs and
less RSS and physical footprint in all eight. Its observed median delay
increased from 13.90 to 14.91 ms. To repeat this control, use the small
counter command with `--terminals=prior,aot --rounds=8` and a fresh path.

## Where the savings came from

**Original on 1.4** and **Original on 1.5** run identical application
sources, dependencies and native binaries. **Updated source** keeps Bun
1.5 and changes Latty, Mirin and Sumi together. **Compiled Latty** uses
the same new native binaries with the React driver built by
[`bun compile`](https://bun.com/blog/bun-v1.5). All four use production React.

Sustained CPU is in ms/s. Memory columns show MiB at the end of each
ten-second phase. Each row gives the median of four independent launches.

| Grid | Build | 120 Hz CPU | RSS | Footprint | 60 Hz CPU | RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.4 | 534.9 | 262.4 | 242.5 | 376.3 | 257.7 | 242.6 |
| 172 × 43 | Original on 1.5 | 511.9 | 227.0 | 238.8 | 354.0 | 222.0 | 236.5 |
| 172 × 43 | Updated source | 447.4 | 222.6 | 240.4 | 314.1 | 216.0 | 236.9 |
| 172 × 43 | Compiled Latty | 429.0 | 163.8 | 218.6 | 296.3 | 163.3 | 218.9 |
| 93 × 23 | Original on 1.4 | 402.5 | 217.5 | 192.0 | 272.9 | 216.5 | 191.9 |
| 93 × 23 | Original on 1.5 | 388.7 | 196.0 | 187.3 | 264.1 | 195.4 | 187.5 |
| 93 × 23 | Updated source | 363.3 | 194.8 | 187.0 | 260.7 | 193.5 | 187.2 |
| 93 × 23 | Compiled Latty | 348.9 | 154.5 | 166.3 | 306.2 | 151.1 | 166.7 |

On the wide grid at 120 Hz, changing only Bun saved 23.0 ms/s. The
engine, React and renderer changes saved another 64.5 ms/s. Compiling
the updated driver saved a further 18.4 ms/s and **58.8 MiB of RSS**.
On the same Bun version, the updated source alone changed physical
footprint by **+1.6 MiB**. Most memory savings came from changing how the
driver runs.

### Process costs at 120 Hz

Process medians can sum to a different value from the median total.
Instruction counts and the CPU range cover the whole application.

| Grid | Build | Bun CPU | Host CPU | Engine CPU | Billion instructions/s | Total CPU range |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.4 | 176.1 | 270.1 | 87.1 | 5.31 | 524.2–545.7 |
| 172 × 43 | Original on 1.5 | 141.2 | 280.5 | 89.5 | 4.94 | 506.7–515.4 |
| 172 × 43 | Updated source | 122.6 | 271.8 | 53.6 | 3.55 | 436.6–465.3 |
| 172 × 43 | Compiled Latty | 101.7 | 273.0 | 54.2 | 3.52 | 422.0–440.9 |
| 93 × 23 | Original on 1.4 | 114.7 | 230.8 | 57.1 | 1.86 | 363.6–427.1 |
| 93 × 23 | Original on 1.5 | 94.0 | 236.7 | 57.8 | 1.74 | 311.4–399.3 |
| 93 × 23 | Updated source | 94.7 | 233.5 | 35.0 | 1.38 | 302.1–386.1 |
| 93 × 23 | Compiled Latty | 71.8 | 241.2 | 35.9 | 1.33 | 337.6–356.0 |

On the wide grid the Bun driver's RSS fell from 148.8 to 51.2 MiB.
The VT engine roughly halved its instruction count. The native host,
including Sumi, executed fewer instructions but spent about the same CPU
time as the original. It still accounted for 203.2 MiB of footprint.
The [native replay](../performance.md#identical-native-commands)
isolates frame construction from presentation and scheduling.

### Before and after the stream

Idle covers two seconds near launch. Rest covers five quiet seconds after
the 120 Hz workload. CPU stays in ms/s, memory in MiB.

| Grid | Build | Idle CPU | RSS | Footprint | Rest CPU | RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.4 | 2.4 | 160.7 | 95.7 | 5.7 | 262.3 | 130.9 |
| 172 × 43 | Original on 1.5 | 2.5 | 155.1 | 90.1 | 4.7 | 226.9 | 124.6 |
| 172 × 43 | Updated source | 2.4 | 155.3 | 90.1 | 6.7 | 222.6 | 124.5 |
| 172 × 43 | Compiled Latty | 1.2 | 124.7 | 73.8 | 2.5 | 163.9 | 106.1 |
| 93 × 23 | Original on 1.4 | 4.4 | 157.3 | 67.8 | 5.9 | 217.5 | 83.4 |
| 93 × 23 | Original on 1.5 | 4.3 | 150.4 | 63.3 | 5.3 | 196.0 | 78.8 |
| 93 × 23 | Updated source | 3.4 | 151.2 | 63.4 | 3.7 | 194.8 | 79.3 |
| 93 × 23 | Compiled Latty | 1.0 | 123.5 | 46.8 | 1.8 | 154.5 | 58.5 |

With the wide window idle after the test, compiled Latty used 2.5 ms/s,
about 0.25% of one core. Its footprint dropped by 112.5 MiB when output
stopped, although RSS stayed near 164 MiB. Both readings remained above
the opening sample.

The [longer check](../performance.md#memory-after-repeated-output) kept
the same window open for eight 120 Hz bursts. After the final burst,
physical footprint fell from 214.1 to 134.9 MiB in five seconds and to
102.1 MiB after a minute. RSS stayed close to 165 MiB. The interactive
report shows both curves under **Memory after eight bursts at 120 Hz**.

## What reached the compositor

For the 120 Hz stream, the deadline columns are counts out of **all 720**
writes per build and grid. Delay gives the median / p95 in milliseconds
for IDs we saw. Longest gap counts consecutive unseen IDs in a single
launch. CPU/seen divides CPU milliseconds in the **same observed trials**
by the number of different IDs seen.

| Grid | Build | Seen | ≤8.33 ms | ≤16.67 ms | Delay | Longest gap | CPU/seen |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.4 | 679/720 | 3 | 385 | 16.51 / 18.92 | 1 | 4.84 |
| 172 × 43 | Original on 1.5 | 685/720 | 0 | 563 | 13.29 / 21.92 | 1 | 4.46 |
| 172 × 43 | Updated source | 679/720 | 2 | 392 | 16.43 / 22.25 | 1 | 4.14 |
| 172 × 43 | Compiled Latty | 680/720 | 0 | 436 | 14.79 / 21.40 | 1 | 3.72 |
| 93 × 23 | Original on 1.4 | 682/720 | 43 | 458 | 14.67 / 22.19 | 1 | 3.20 |
| 93 × 23 | Original on 1.5 | 677/720 | 50 | 470 | 14.80 / 25.25 | 1 | 3.12 |
| 93 × 23 | Updated source | 680/720 | 53 | 445 | 15.93 / 25.74 | 1 | 3.18 |
| 93 × 23 | Compiled Latty | 679/720 | 38 | 443 | 12.50 / 21.72 | 1 | 2.95 |

On the wide grid the original on Bun 1.5 delivered 563 IDs within two
refresh intervals and the compiled build delivered 436. The change in
coverage was smaller, from 685 to 680. The compiled app used less CPU per
seen update but did worse on that deadline. This result varied by launch.
The original on 1.4 delivered between 45 and 146 of 180 IDs within two
intervals. The compiled app delivered between 84 and 130.

### Typing, launch and 60 Hz updates

Ready is the median launch time. Other timings give median / p95 in ms.
Busy keys here coincided with bursts of background writes. See the [timing correction](../terminals.md#keys-and-frames).

| Grid | Build | Ready | Idle key | Busy key | 60 Hz seen | 60 Hz delay |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.4 | 389.0 | 11.74 / 21.88 | 12.68 / 19.31 | 480/480 | 16.14 / 24.12 |
| 172 × 43 | Original on 1.5 | 401.5 | 11.98 / 20.11 | 13.05 / 17.52 | 480/480 | 16.05 / 24.15 |
| 172 × 43 | Updated source | 376.5 | 12.01 / 21.78 | 13.05 / 19.34 | 480/480 | 15.27 / 24.09 |
| 172 × 43 | Compiled Latty | 340.5 | 12.37 / 20.85 | 12.81 / 20.22 | 480/480 | 16.09 / 24.54 |
| 93 × 23 | Original on 1.4 | 188.0 | 10.95 / 19.10 | 11.66 / 16.38 | 480/480 | 11.42 / 17.47 |
| 93 × 23 | Original on 1.5 | 209.5 | 11.43 / 19.77 | 11.27 / 16.21 | 480/480 | 12.77 / 19.00 |
| 93 × 23 | Updated source | 210.5 | 11.50 / 20.76 | 11.87 / 16.16 | 480/480 | 13.90 / 19.06 |
| 93 × 23 | Compiled Latty | 200.5 | 11.46 / 18.77 | 12.62 / 16.29 | 480/480 | 11.96 / 17.38 |

All four builds showed all 480 full-screen markers at 60 Hz on both
grids. Compiling improved the wide window’s startup. Typing in the smaller
window during output took about 1 ms longer than on the original Bun 1.4
build.

## Other terminals

The release versions were Ghostty 1.4.0, Alacritty 0.17.0, WezTerm
20240203-110809-5046fc22 and Rio 0.5.32. The same two Latty builds appear above. macOS denied
access to high-resolution counters for Ghostty’s process group during a
pilot. All six used `ps` with 10 ms CPU resolution. Compare CPU and RSS
within each group. Only the first study measures physical footprint.

Each row covers six launches. The two CPU columns are in ms/s, the adjacent
RSS columns in MiB. All marker counts, times and CPU/seen here use the
120 Hz input. Each build was sent 1,080 markers per size. The delay column
gives median / p95 in milliseconds.

| Grid | Build | 120 Hz CPU | RSS | 60 Hz CPU | RSS | 120 Hz seen | ≤8.33 ms | ≤16.67 ms | Delay | CPU/seen |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.5 | 512.0 | 227.7 | 364.5 | 220.5 | 1,021/1,080 | 0 | 418 | 17.88 / 30.35 | 4.87 |
| 172 × 43 | Compiled Latty | 439.5 | 162.9 | 310.5 | 162.2 | 1,016/1,080 | 11 | 439 | 16.95 / 29.57 | 4.09 |
| 172 × 43 | Ghostty | 397.0 | 185.6 | 259.0 | 185.5 | 973/1,080 | 0 | 201 | 18.93 / 23.76 | 2.96 |
| 172 × 43 | Alacritty | 130.0 | 153.4 | 197.5 | 153.2 | 825/1,080 | 35 | 785 | 12.98 / 16.51 | 1.64 |
| 172 × 43 | WezTerm | 368.5 | 314.0 | 325.5 | 306.9 | 354/1,080 | 0 | 42 | 22.42 / 30.46 | 8.98 |
| 172 × 43 | Rio | 346.0 | 122.8 | 263.5 | 122.6 | 1,058/1,080 | 0 | 0 | 30.83 / 35.83 | 3.37 |
| 93 × 23 | Original on 1.5 | 385.5 | 197.5 | 299.5 | 196.8 | 1,022/1,080 | 79 | 703 | 15.13 / 27.42 | 3.06 |
| 93 × 23 | Compiled Latty | 337.5 | 154.4 | 313.0 | 153.9 | 1,014/1,080 | 73 | 642 | 15.44 / 26.33 | 2.77 |
| 93 × 23 | Ghostty | 282.5 | 185.1 | 221.0 | 185.1 | 924/1,080 | 18 | 474 | 16.48 / 22.95 | 2.55 |
| 93 × 23 | Alacritty | 173.0 | 128.3 | 149.5 | 128.2 | 954/1,080 | 292 | 930 | 9.71 / 14.52 | 1.15 |
| 93 × 23 | WezTerm | 281.0 | 224.9 | 275.0 | 216.6 | 360/1,080 | 0 | 39 | 20.01 / 28.35 | 6.83 |
| 93 × 23 | Rio | 341.5 | 113.4 | 235.0 | 113.2 | 1,049/1,080 | 7 | 56 | 28.63 / 34.38 | 2.50 |

On the wide grid, compiled Latty used less CPU than the original on
Bun 1.5 in **all six rounds** at both input rates. All four other
terminals used less sustained CPU at 120 Hz. Alacritty showed 785 IDs
within two refresh intervals using 130 ms/s. Its coverage varied from
98 to 180 IDs per launch. Rio showed 1,058 IDs, with a median delay of
30.83 ms. Compiled Latty had 1,016 IDs and 16.95 ms.

The deadline comparison between the two Latty builds changed across
studies. In this group the compiled build showed 21 more wide markers
within 16.67 ms and 11 arrived within 8.33 ms. The independent run above
favoured the original on 1.5. Treat the counts as observations under
this workload. Neither run establishes a consistent latency win.

At 93 × 23 the compiled build again used less CPU at 120 Hz and more at
60 Hz than the original on 1.5. Its 60 Hz median was 313.0 against 299.5
ms/s. On both sizes, typing during output was within 1.3 ms of Alacritty
at the median. The table uses the same key, ready and 60 Hz definitions
as the Latty study.

| Grid | Build | Ready | Idle key | Busy key | 60 Hz seen | 60 Hz delay |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Original on 1.5 | 379.5 | 12.89 / 20.29 | 12.85 / 17.13 | 720/720 | 13.93 / 20.94 |
| 172 × 43 | Compiled Latty | 346.0 | 11.79 / 20.08 | 12.59 / 16.95 | 720/720 | 14.88 / 19.47 |
| 172 × 43 | Ghostty | 219.0 | 20.11 / 33.19 | 19.89 / 31.85 | 692/720 | 14.82 / 24.91 |
| 172 × 43 | Alacritty | 270.5 | 10.84 / 17.08 | 11.86 / 16.87 | 719/720 | 11.73 / 16.45 |
| 172 × 43 | WezTerm | 174.5 | 30.96 / 36.78 | 45.46 / 51.67 | 488/720 | 27.77 / 35.90 |
| 172 × 43 | Rio | 248.0 | 15.04 / 28.06 | 23.66 / 36.84 | 720/720 | 20.62 / 24.75 |
| 93 × 23 | Original on 1.5 | 167.0 | 12.35 / 20.53 | 12.35 / 16.56 | 718/720 | 11.58 / 19.29 |
| 93 × 23 | Compiled Latty | 136.0 | 11.94 / 20.04 | 12.18 / 16.92 | 719/720 | 11.61 / 18.34 |
| 93 × 23 | Ghostty | 221.5 | 19.70 / 32.89 | 19.37 / 26.33 | 708/720 | 12.63 / 18.58 |
| 93 × 23 | Alacritty | 249.5 | 10.78 / 18.33 | 10.96 / 18.71 | 720/720 | 8.32 / 15.28 |
| 93 × 23 | WezTerm | 168.0 | 32.20 / 37.58 | 40.66 / 44.99 | 519/720 | 27.11 / 36.21 |
| 93 × 23 | Rio | 242.0 | 14.04 / 20.33 | 22.52 / 28.56 | 720/720 | 16.99 / 26.14 |

## Raw launches

| Grid | High-resolution Latty counters | All terminals with `ps` |
| --- | --- | --- |
| 172 × 43 | [16 launches](cost-wide-2026-12-19.ndjson) | [36 launches](field-wide-2026-12-19.ndjson) |
| 93 × 23 | [16 launches](cost-small-2026-12-19.ndjson) | [36 launches](field-small-2026-12-19.ndjson) |

Each first line identifies the machine, workload and executable hashes.
The following lines contain one completed trial each. All 104 primary
launches passed on the first attempt. Across the four archives there
were 2,861 capture samples without a readable ID, including observer
startup. Those samples cannot count toward delivery. No marker was
recorded with another app in front. The pilot and the separate
small-window repeat are excluded from these totals.

## What each number counts

We used one Apple M3 Pro with 36 GiB, macOS 27.0.1 and a 120 Hz built-in
display. The probe verified **172 × 43** or **93 × 23** cells in each PTY.
Font metrics, padding and native window sizes can differ. A fresh launch
runs the same program in a temporary home. We rotated the order so every
build occupied each position once and followed each other one once
within rounds. There are four rounds per grid in the Latty study and six
in the comparison with other terminals.

**Process cost.** After 1.25 seconds to settle, we sampled a two-second
idle period. After parser tests and a ten-second warmup at 60 Hz, the
program wrote 600 screens at 60 Hz, then 1,200 at 120 Hz. Each stream
lasted ten seconds. It then stayed quiet for five seconds. Each full
screen was 16,815 bytes on the wide grid or 4,943 bytes on the small
grid. The window observer attached only after these samples.

The tables show medians of the process totals for each launch. CPU time in
milliseconds per scheduled second includes setup and drain, with 1,000 ms/s
equivalent to one busy core. Quiet periods use actual elapsed time.
Resident set size (RSS) can count the same shared pages in multiple processes.
The [macOS counter helper](../../scripts/bench/terminals/usage.c) also
reads physical footprint, an OS measure of a process's memory cost.
Both memory readings are snapshots at phase end. Individual lifetime peaks
can occur at different times, so we keep them separate in the archives.
Totals include the app and its descendants, excluding the program under
test. GPU time, WindowServer and observer CPU are outside the numbers.

**Frame delivery.** In a separate pass, a
[window observer](../terminals.md#keys-and-frames) read IDs from a single
foreground window. Each launch scheduled 120 full-screen markers at 60 Hz
and 180 at 120 Hz. A marker counts once at its first matching compositor
timestamp. Delays start at the write. We pool observed delays for the
median and nearest-rank p95. We count every scheduled ID in the deadline
percentages, including those that were never seen. The two deadlines are
exactly 1/120 s and 1/60 s. The observer, compositor and app can each miss
or combine updates. These timings exclude physical panel response.

**Keys.** Each trial measured 30 targeted key posts at rest and 30 with
60 Hz output. Each key had to produce a visible reply before the next.
Ready time runs from process launch to the first verified cursor reply at
the requested size. OS caches stay warm. The interactive report includes
these timings and the values from individual launches.

The [earlier interval experiments](pacing.md) explain the 1/120 s frame
schedule. We kept that cadence and three Metal drawables for this study.
The [replay](../performance.md#reading-and-drawing-a-screen-with-bun-15)
isolates work in the engine, transport and native renderer.

## Testing another build

Follow the [full reproduction steps](README.md#reproduce-the-desktop-runs).
Run `bun run build:app` for the `aot` target. `LATTY_AOT` can select a
different compiled executable. The host and engine default to its siblings.
Use `LATTY_ENGINE` and `LATTY_METAL_HOST` for explicit overrides.

The `base` target recognizes `LATTY_BASE_APP` for a source entry or
`LATTY_BASE_AOT` for a compiled driver. To compare runtimes, set
`LATTY_PRIOR_BUN` and `LATTY_BASE_APP` and include `prior,base`. Both use
the same reference source, `LATTY_BASE_ENGINE` and `LATTY_BASE_HOST`.
To repeat only the foreground CPU and memory phases, use `--steady --resources`.
This skips the parser and visual phases. End memory is measured after cooldown.
Use `--visual --steady` for the full workload and add `--resources` only
when it works for every program. The [chart generator](../../scripts/bench/terminals/resources.ts)
expects both groups in this study with their original runtime versions.
