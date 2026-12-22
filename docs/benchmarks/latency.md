# Latty latency on a 120 Hz Mac

[Explore each round](latency.html) · [Trace the display link](latency-cadence.md) · [Earlier results](latency-2026-12-20.md)

Median typing delay fell in all twelve pairs at both redraw rates.
During 120 Hz output the median time from key post to visible echo
fell **from 40.83 to 23.91 ms** on the wide grid and **from 39.32 to
26.05 ms** at the default size. Typing at rest changed little. In the
[CPU repeats](#repeating-the-cpu-measurements), sustained 120 Hz output
used 3.7% more CPU wide and 5.9% more at the default size.

## Where the time went

- The [PTY engine](../../crates/latty-engine/src/pace.rs) waits up to
  200 µs for the tail of a large split write and lets a visible update
  arrive early against a fixed 120 Hz clock. The [original experiments](latency-stages.md#which-change-did-what)
  show what each change did.
- [Sumi checks the Metal queue before drawing](https://github.com/Netko-Labs/mirin/pull/134).
  When the queue falls behind, the host can combine pending changes. The
  [earlier trace](latency-stages.md#where-the-time-went) found its
  largest saving between Metal submission and the compositor.
- [The display link change](latency-cadence.md) lets an on-time redraw
  run without a redundant native tick during typing. The app can
  handle keys sooner. The display still paces animations and the host
  keeps the existing deadlines.
- [The wire encoder](https://github.com/Netko-Labs/mirin/pull/133)
  skips a second serialization pass on text containing the word `null`.
  These workloads did not contain it. We assign none of this gain to
  that particular optimization.

### Typing and 60 Hz output

The [wide grid](latency-app-wide-2026-12-21.ndjson) and the
[default grid](latency-app-small-2026-12-21.ndjson) each have six
pairs of fresh launches. Each build received 180 targeted keys per
condition per grid. The table shows median / p95 ms to first compositor
observation. The final two columns cover 4,800 scheduled writing
operations each at 60 Hz without typing.

| Grid | Build | Idle key | Key at 60 | Key at 120 | One row | Full screen |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 11.11 / 19.95 | 20.28 / 28.63 | 40.83 / 45.01 | 12.14 / 16.93 | 13.61 / 20.95 |
| 172 × 43 | Updated | 10.72 / 16.89 | 16.11 / 24.43 | 23.91 / 33.40 | 12.56 / 17.88 | 14.44 / 18.19 |
| 93 × 23 | Before | 10.68 / 18.88 | 19.72 / 28.12 | 39.32 / 44.53 | 11.74 / 17.68 | 11.93 / 19.24 |
| 93 × 23 | Updated | 10.67 / 22.04 | 15.65 / 23.34 | 26.05 / 35.66 | 10.07 / 17.30 | 12.77 / 18.66 |

The p95 for typing fell in all twelve pairs at 120 Hz and eleven
pairs at 60 Hz. The idle median improved in six pairs. The first key
after launch is included. Synthetic event creation and delivery affect
this first sample. See the [separate input trace](latency-cadence.md#why-the-first-key-is-different).

The following times are medians in ms. To PTY ends when the target
program reads the key. Echo covers the remaining time until the
observer first sees its response. Independent medians need not add
to the median of the whole path.

| Grid | Build | Idle to PTY | Idle echo | 60 to PTY | 60 echo | 120 to PTY | 120 echo |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 2.00 | 9.39 | 5.83 | 11.98 | 6.05 | 35.24 |
| 172 × 43 | Updated | 1.89 | 8.55 | 1.45 | 14.94 | 3.46 | 21.51 |
| 93 × 23 | Before | 1.87 | 8.45 | 6.61 | 11.61 | 6.44 | 33.98 |
| 93 × 23 | Updated | 2.03 | 8.80 | 1.91 | 13.65 | 3.82 | 21.86 |

During 120 Hz output on the wide grid, the program received a key
2.59 ms sooner and the echo segment fell by 13.73 ms. At 60 Hz the
program received it 4.38 ms sooner but the echo segment rose 2.96 ms.
These cover the whole app. Use the [host comparison](#changing-only-the-rust-host)
to isolate the renderer.

The background producer wrote 3,896 times at 60 Hz and 8,920 times at
120 Hz across these 24 launches. Median spacing was 16.54–16.61 ms
and 8.32–8.33 ms across groups. One gap exceeded two target intervals.
We checked actual write times because a [previous probe](latency-stages.md#why-we-repeated-the-comparisons)
had allowed bursts while waiting for a key.

All row updates appeared. The 60 Hz full-screen median rose on both
grids and improved in only three pairs. The p95 fell in eight. The
observer missed one full-screen ID on each grid before the changes,
then three on the wide grid and five at the default size.

## Full-screen output at 120 Hz

Each build received 7,200 writes per grid, at a target interval of
8.33 ms. Seen/s counts distinct markers per scheduled second.
A full block contains all 120 IDs in one scheduled second. Gaps
measure time in ms between observations, including skipped updates.

| Grid | Build | Observed | Seen/s | Median ms | p95 ms | By 16.67 ms | Full blocks | p95 gap | p99 gap |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 7,118 | 118.633 | 26.30 | 32.93 | 0.67% | 31/60 | 9.30 | 16.08 |
| 172 × 43 | Updated | 7,149 | 119.150 | 17.30 | 22.56 | 42.75% | 39/60 | 9.30 | 10.28 |
| 93 × 23 | Before | 7,107 | 118.450 | 16.71 | 29.43 | 48.76% | 23/60 | 10.44 | 16.14 |
| 93 × 23 | Updated | 7,137 | 118.950 | 15.88 | 23.45 | 63.28% | 27/60 | 10.54 | 13.12 |

The median and p95 improved in all six wide pairs. The median fell
by 9.00 ms and the p95 by 10.37 ms over the pooled wide events.
At the default size each improved in three of six pairs. The median
of the six paired changes at that size was **+1.68 ms** despite a
lower pooled median. Before the change the launch medians ranged from
8.59 to 28.98 ms. Afterwards they ranged from 15.21 to 20.57 ms.

The observer saw 61 more markers across 14,400 scheduled updates.
Just one updated write appeared within 8.33 ms. The share visible
within two refresh periods ranged from 0.42% to 91.00% across wide
launches. A steady offset from the display can move almost a whole
launch across that deadline. Select a round in the [chart](latency.html)
or read the [write timing experiment](latency-cadence.md#varying-the-writer-timing).

All four groups had median write spacing of 8.33 ms. Five writes by
the wide producer took over one period to complete, all with the
updated app. We kept them in the comparison.

## CPU and memory

CPU is in ms/s. Host instructions are millions per second at 120 Hz.
The last two columns are app memory in MiB after 120 Hz output.

| Grid | Build | Host 60 | App 60 | Host 120 | App 120 | Host M inst/s | App RSS | Footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 137.6 | 273.6 | 194.5 | 381.8 | 1105.9 | 164.8 | 212.3 |
| 172 × 43 | Updated | 151.4 | 304.8 | 210.2 | 413.8 | 1102.1 | 165.9 | 215.4 |
| 93 × 23 | Before | 184.3 | 292.9 | 199.6 | 325.1 | 480.9 | 151.8 | 164.3 |
| 93 × 23 | Updated | 140.4 | 225.7 | 225.1 | 359.9 | 478.8 | 153.1 | 164.8 |

App CPU at 120 Hz rose 8.4% in the wide comparison and 10.7% at the
default size. The increase occurred in all six wide pairs and three
default pairs. Total app instructions per second changed by less than
1% at the median on both grids. The CPU times also reflect differences
in frequency and scheduling. Resident memory rose by about 1 MiB.

### Repeating the CPU measurements

We reversed the starting order on both grids and ran eight pairs per
comparison without turning capture on at any point. App changes all
three executables ([wide](latency-cpu-full-wide-2026-12-21.ndjson),
[default](latency-cpu-full-small-2026-12-21.ndjson)). Host changes
only the renderer ([wide](latency-cpu-renderer-wide-2026-12-21.ndjson),
[default](latency-cpu-renderer-small-2026-12-21.ndjson)). Idle shows
app CPU as a fraction of one core during the five seconds at rest.

| Grid | Change | Build | App 60 | App 120 | Host 120 | Host M inst/s | RSS | Footprint | Idle |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | App | Before | 309.0 | 356.5 | 179.1 | 1049.7 | 165.7 | 212.6 | 0.24% |
| 172 × 43 | App | Updated | 306.4 | 369.6 | 189.2 | 1103.2 | 165.7 | 213.8 | 0.15% |
| 93 × 23 | App | Before | 267.6 | 317.0 | 197.6 | 452.9 | 153.0 | 164.5 | 0.18% |
| 93 × 23 | App | Updated | 252.6 | 335.7 | 210.2 | 481.0 | 153.9 | 168.8 | 0.08% |
| 172 × 43 | Host | Before | 266.4 | 401.0 | 201.2 | 1108.8 | 165.6 | 212.5 | 0.23% |
| 172 × 43 | Host | Updated | 256.6 | 428.8 | 217.5 | 1104.8 | 166.3 | 214.2 | 0.20% |
| 93 × 23 | Host | Before | 198.0 | 387.1 | 248.4 | 481.2 | 152.9 | 164.3 | 0.21% |
| 93 × 23 | Host | Updated | 189.7 | 459.0 | 296.0 | 478.3 | 152.6 | 164.9 | 0.10% |

The updated app used 3.7% more CPU at 120 Hz on the wide grid and
5.9% more at the default size. Those increases equal 1.31 and 1.87
percentage points of one core. App CPU rose in 14 of 16 pairs.
At 60 Hz it fell in 11 of 16 pairs. Host instructions per second
at 120 Hz rose in all 16 full-app pairs. All builds received the
same number of bytes. With capture off we cannot tell how many
of those packets each build displayed.

Changing only the host lowered 60 Hz app CPU in 15 of 16 pairs.
At 120 Hz it raised CPU in 13 of 16. Paired 120 Hz changes ranged
from −61.9 to +77.0 ms/s wide and from −1.1 to +136.6 ms/s at the
default size. Host instructions fell by less than 1% at the median
on each grid. Core placement and power use were not recorded.
The [display link repeat](latency-cadence.md#repeating-the-cpu-measurement)
uses the intermediate host as its control.

## Changing only the Rust host

We ran four pairs per grid using the same updated Latty engine and
driver with a host from before either scheduling change and the new
host. The [wide](latency-host-wide-2026-12-21.ndjson) and
[default](latency-host-small-2026-12-21.ndjson) sessions each sent
4,800 full-screen writes at 120 Hz to each build.

| Grid | Build | Observed | Seen/s | Median ms | p95 ms | By 16.67 ms | Host CPU | App CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Before | 4,796 | 119.900 | 21.94 | 33.07 | 0.77% | 206.1 | 406.8 |
| 172 × 43 | Updated | 4,776 | 119.400 | 19.40 | 21.97 | 7.96% | 205.2 | 406.6 |
| 93 × 23 | Before | 4,799 | 119.975 | 21.29 | 29.44 | 25.31% | 230.3 | 367.5 |
| 93 × 23 | Updated | 4,765 | 119.125 | 18.70 | 22.01 | 23.29% | 236.0 | 378.6 |

For typing, each cell gives median / p95 ms for 120 keys.

| Grid | Build | Idle | During 60 Hz | During 120 Hz |
| --- | --- | ---: | ---: | ---: |
| 172 × 43 | Before | 11.15 / 18.18 | 22.96 / 28.82 | 39.24 / 44.82 |
| 172 × 43 | Updated | 11.22 / 19.77 | 16.52 / 27.50 | 23.78 / 29.74 |
| 93 × 23 | Before | 10.81 / 19.86 | 19.10 / 27.13 | 41.41 / 52.17 |
| 93 × 23 | Updated | 11.03 / 19.58 | 15.36 / 21.01 | 23.80 / 28.91 |

At 120 Hz the new host brought the median echo below 24 ms on both
grids. Both median and p95 fell in seven of eight pairs. On the wide
grid the median to the program fell from 5.77 to 3.42 ms and the echo
segment from 34.90 to 19.36 ms. At the default size these went from
8.23 to 3.29 ms and from 34.24 to 21.91 ms. The full-app comparisons
and this isolation test point to the host as the largest contributor
under heavy load. Median idle key delay rose slightly on both grids.

The median and p95 for full-screen output at 120 Hz both improved in
six of eight pairs. The observer missed 59 updates out of 9,600 after
the host change, up from five with the control. That is 54 fewer
distinct markers while the full-app study went in the other direction.
The two comparisons used different controls and separate launches.
Both builds stayed above 119 observed IDs/s on each grid.

The [display link comparison](latency-cadence.md#changing-only-the-display-link-policy)
uses a newer control with Metal pacing already in place. It isolates
the change to optional display callbacks. Each experiment has a new
set of launches. The individual gains cannot be added together.

## Five terminals

The [wide](latency-terminal-wide-2026-12-21.ndjson) and
[default](latency-terminal-small-2026-12-21.ndjson) sessions used
Ghostty 1.4.0, Alacritty 0.17.0, WezTerm 20240203-110809-5046fc22,
Rio 0.5.32 and the updated compiled Latty. Five rounds rotated the
order so each program started first once. Each received 6,000
full-screen writes at 120 Hz and 150 keys in each condition per grid.

The table sorts each grid by median full-screen delay. Key columns are
median times in ms. CPU and RSS measure the 120 Hz work with capture
off. The chart shows p95 typing delays and individual launches.

| Grid | Terminal | Seen/s | Median ms | p95 ms | By 16.67 ms | Idle key | Key at 60 | Key at 120 | CPU | RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Alacritty | 109.720 | 11.78 | 15.41 | 87.30% | 10.60 | 11.05 | 15.84 | 221.0 | 107.7 |
| 172 × 43 | WezTerm | 38.680 | 18.48 | 27.38 | 9.02% | 32.31 | 31.85 | 31.90 | 371.0 | 289.7 |
| 172 × 43 | Ghostty | 111.780 | 18.55 | 23.44 | 14.78% | 19.08 | 23.56 | 25.17 | 368.0 | 133.7 |
| 172 × 43 | Latty | 119.520 | 19.97 | 26.59 | 17.92% | 10.94 | 16.50 | 26.62 | 411.0 | 166.5 |
| 172 × 43 | Rio | 119.660 | 29.60 | 34.21 | 0.00% | 14.93 | 21.06 | 31.30 | 295.0 | 106.6 |
| 93 × 23 | Alacritty | 109.560 | 11.93 | 15.17 | 91.13% | 10.44 | 10.45 | 15.89 | 173.0 | 104.0 |
| 93 × 23 | Ghostty | 102.880 | 16.04 | 23.36 | 57.60% | 16.33 | 21.18 | 24.65 | 348.0 | 131.0 |
| 93 × 23 | WezTerm | 39.900 | 19.39 | 25.43 | 6.55% | 32.81 | 28.35 | 24.98 | 275.0 | 207.0 |
| 93 × 23 | Rio | 114.940 | 19.39 | 24.96 | 10.55% | 14.10 | 15.66 | 24.55 | 395.0 | 105.0 |
| 93 × 23 | Latty | 119.560 | 19.58 | 21.72 | 42.27% | 10.59 | 15.72 | 24.83 | 290.0 | 152.6 |

- **Delivery.** Latty showed 5,976 of 6,000 IDs on the wide grid,
  seven behind Rio, and 5,978 at the default size, first of five.
  Alacritty showed 5,486 and 5,478. WezTerm showed 1,934 and 1,995.
- **Redraw delay.** Latty ranked fourth on the wide grid and fifth at
  the default size by median delay, third and second by p95, and
  second and third by the fraction seen within two refresh periods.
  At the default size the median differed from Rio and WezTerm by
  less than 0.2 ms. The median over the six updated app launches
  earlier on this page was 15.88 ms. The five here gave 19.58 ms.
  Small gaps between programs are well within the variation we saw.
- **Typing.** Latty ranked second at rest on both grids. During
  60 Hz output it placed second wide and third at the default size.
  At 120 Hz it placed third and fourth. Just 0.43 ms separated second
  and fifth at the default size. Alacritty had the shortest median
  key delay under all three loads on both grids.
- **Remaining delay.** At 120 Hz the wide Latty program received the
  key after 2.81 ms and the echo took 23.55 ms. At the default size
  those segments were 3.36 and 22.76 ms. Alacritty measured 1.10
  and 14.86 ms wide, then 1.19 and 14.85 ms at the default size.
  The larger gap follows the program reading the key. It includes
  writing the reply, drawing it and waiting for presentation.

These are ranks within these five launches per program per grid.
Different redraw rates, CPU use and counts of missed markers matter
when interpreting the latency of the visible subset.

### Excluded measurements

We recorded 57 launches for the 50 places in the field comparison.
Seven [unscored Ghostty attempts](latency-unscored-2026-12-21.ndjson)
showed an earlier ID again after a newer one during idle typing.
We cannot distinguish a replay in the terminal from one in the
capture path here. The observer rejected four wide and three default
launches. We repeated only the affected places with the same probe,
binaries and settings. We retained all 56 launches in the three
separate Latty comparisons.

As a [sensitivity check](latency-method.md#checking-the-excluded-launches),
we used the first attempt in each of those four places and counted
each ID's first appearance. Latty kept its ranking for every typing
condition, redraw median and p95, observed rate, CPU and RSS. Its rank
for the fraction visible by 16.67 ms changed from second to third on
the wide grid and third to second at the default size. The main
table and chart use only launches with strictly increasing IDs.

## Repeat a comparison

We tested on an M3 Pro running macOS 27.0.1 on a 120 Hz display.
The probe measured synthetic key posts and PTY writes to the first
matching marker in the compositor. Physical keyboard, panel and scanout
delays are outside this measurement. We pooled latency across observed
events, used all scheduled IDs for delivery and took the median of
launches for CPU and memory. Each build had the same number of keys.

Read the [method, exact commands and executables](latency-method.md)
for each comparison. Follow the [display link instructions](latency-cadence.md#reproduce-the-display-link-comparison)
to test the new scheduling rule in isolation.
