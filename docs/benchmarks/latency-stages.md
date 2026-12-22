# Latty from the PTY to the compositor

[Release results](latency-2026-12-20.md) · [Explore the deadlines](latency-2026-12-20.html)

At 120 Hz each refresh takes 8.33 ms. The largest saving in the wide
trace came **after Metal submission**. The median wait there fell by 8.30 ms.
This page separates timing inside instrumented builds from experiments
that change one release executable at a time.

## Where the time went

The two instrumented pairs on the wide grid answer a different question
from the release measurements. Each build received 2,400 full-screen
writes at 120 Hz. We matched 2,328 before and 2,321 after across the
PTY, Bun, Rust and the window observer. These probes add work and can
change which refresh catches a frame. Use them to locate waits. Use the
release runs to compare the apps.

| Stage | Before median | Updated median | Before p95 | Updated p95 |
| --- | ---: | ---: | ---: | ---: |
| Write start to engine send | 0.74 | 0.91 | 2.38 | 2.46 |
| Engine send to driver patch, including React | 0.84 | 0.81 | 1.57 | 1.69 |
| Driver patch to Metal submission | 8.78 | 6.43 | 10.20 | 8.24 |
| Submission to first compositor observation | 19.14 | 10.84 | 20.17 | 18.88 |
| Entire matched path | 30.49 | 19.45 | 32.03 | 28.18 |

Values are milliseconds per matched update. Percentiles for a row
describe that stage in isolation. Adding row medians would lose the
correlation between stages.

Inside the host, the median wait to acquire a drawable fell from 6.37
to 0.03 ms. Waiting for the frame callback took 5.02 ms, up from 0.02.
That moved most of the wait ahead of drawing, where the host could
still accept a newer update. The largest change was after submission.
The median wait there fell by about one refresh. The compositor time
includes scheduling and queueing. It cannot tell us how much time the
GPU spent executing commands.

Metal supplied a second timestamp on the drawable. From the write to
that timestamp the median was 43.52 ms before and 32.94 ms after
(p95 44.37 and 41.37 ms). All 2,328 matched frames before and 2,320
of 2,321 after had a positive timestamp. The median separation between
the two endpoints was 12.69 and 12.79 ms. We did not measure light from
the panel. Only the window observer works across all
five apps.

The traces used the same instrumented driver on both sides. The engine
and host changed together. We matched
marker IDs at the writer, driver and compositor. Within a launch, the
stage timestamps had to line up on the Mach clock. We used the last
engine frame ready before the driver read, required the first PTY
read to follow the write, and allowed at most 3 ms between send and
driver read and 4 ms between patch and host read. We skipped ambiguous
draws with multiple host updates before the callback. Metal submission
had to precede the first observation of the matching ID. This timing
match can miss outliers and cannot prove causality for every frame.
The [stage summary](latency-stages-2026-12-20.ndjson) includes the
intermediate intervals and sample counts for all five workloads.

## When a key reaches the program

Two more wide launches of the updated app used separate timing
probes at the input handler, in the host output thread, at both sides
of the Bun driver, at both sides of the engine inbox and in the PTY.
We matched [all 120 keys](latency-keys-2026-12-21.ndjson) to their
first visible echoes. The table gives median / p95 milliseconds for
60 keys in each condition. The first key in each launch stays in.

| Segment | At rest | During 60 Hz output |
| --- | ---: | ---: |
| Event post to decoded native key | 1.171 / 4.464 | 6.076 / 8.618 |
| Decoded key to output thread | 0.181 / 0.550 | 0.157 / 0.236 |
| Host output thread to Bun | 0.158 / 0.339 | 0.133 / 0.370 |
| Driver receives event to sending a command | 0.074 / 0.146 | 0.099 / 0.168 |
| Driver command to engine input | 0.050 / 0.090 | 0.043 / 0.073 |
| Engine input to terminal handling | 0.058 / 0.119 | 0.052 / 0.085 |
| Terminal handling to PTY receipt | 0.074 / 0.117 | 0.065 / 0.123 |
| PTY receipt to first observation | 8.976 / 14.915 | 11.372 / 18.843 |
| Whole path | 11.326 / 17.690 | 19.140 / 27.737 |

From the decoded key to PTY receipt we measured 0.641 ms at rest and
0.588 ms during output in the median. Most of the additional time
during output fell before the decoded key and after PTY receipt.
The first stage includes macOS event posting, delivery and work on
the UI thread. These are synthetic events. The timing hooks add
work, so use the release runs to compare actual builds.

## Which change did what?

The wide-grid experiments below held the other executables fixed
within each pair. Each stage used its own control. Adding their
individual improvements would give a misleading estimate for the app.

### Collecting split writes

A large PTY read often ends before the last few bytes of a screen
rewrite arrive. Latty gives the first batch up to 200 µs to collect
that tail. This shares the regular deadline. A short read, a complete
batch or a command ends the wait, and small keystroke echoes do not
open it.

In [two pairs](latency-tail-2026-12-20.ndjson) with the earlier host,
the median and p95 at 60 Hz fell from 14.34 / 20.73 ms to 11.75 / 18.01 ms.
Both builds showed all 1,600 writes. At 120 Hz, missed IDs fell from
64 to 15 of 2,400 but median delay rose from 29.93 to 31.66 ms. Feeding
more complete frames into a backed-up host can leave a frame waiting
behind earlier submissions.

### Staying on the 120 Hz schedule

Small wakeup delays used to move the next deadline. The
[frame clock](../../crates/latty-engine/src/pace.rs) can now accept
an early update and still charge it to the original slot. Hidden
output and app commands alone keep the full interval.

[Three pairs](latency-clock-2026-12-20.ndjson) used the updated host
and a driver held fixed. Both engines collected split writes. At
120 Hz, the new clock reduced missed IDs from 54 to 12 of 3,600.
The p95 fell from 24.90 to 21.02 ms. Median delay fell in two of
three pairs, but the pooled median rose from 17.11 to 19.10 ms.
The 16.67 ms share fell from 35.6% to 32.4%. We kept the change
for the more consistent delivery. At 60 Hz the full-screen median
fell from 13.39 to 11.48 ms and the one-row median rose from 10.17
to 12.02 ms. See the [pressure test](pressure.md) for a separate
check on control messages, flow control and pasting into a busy PTY.

### Serializing terminal text

The driver used to re-encode an entire patch if text anywhere in
it contained the word `null`. Mirin now identifies a JSON null
value separately from ordinary text. On a six-band 172 × 43 frame
containing that word in every band, serialization took about 34 µs
instead of 407 µs. The screen writer here does not use that text.
This microbenchmark does not explain the change in redraw latency.

## Checking CPU time again

CPU varied considerably between launches. We repeated four comparisons
without the capture or key phases. Each row is the median of eight
launches. Host and app CPU are ms/s, host instructions are millions/s
and both memory columns are MiB. Except for the 60 Hz CPU column,
all measurements are from the 120 Hz phase.

| Comparison | Build | App 60 | App 120 | Host 120 | Host instructions | App RSS | App footprint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wide app | Before | 288.8 | 367.3 | 183.9 | 1,054.2 | 166.2 | 211.0 |
| Wide app | Updated | 282.2 | 384.9 | 193.1 | 1,103.2 | 165.2 | 211.5 |
| Default app | Before | 289.4 | 292.5 | 182.4 | 453.9 | 152.9 | 164.3 |
| Default app | Updated | 280.8 | 315.9 | 201.5 | 477.6 | 153.3 | 164.1 |
| Wide host | Before | 298.2 | 377.5 | 191.4 | 1,108.2 | 165.7 | 212.4 |
| Wide host | Updated | 297.2 | 383.9 | 195.0 | 1,104.4 | 165.2 | 213.2 |
| Default host | Before | 276.3 | 397.9 | 258.8 | 477.8 | 153.7 | 163.8 |
| Default host | Updated | 285.3 | 401.9 | 260.4 | 477.1 | 153.0 | 164.0 |

In the [wide app repeat](latency-cpu-app-wide-2026-12-20.ndjson),
the updated build used more CPU at 120 Hz in all eight pairs. Median
app CPU rose 4.8%. Host instructions also rose in every pair. At
60 Hz each app used less CPU in four pairs. We paid for lower latency
under sustained 120 Hz load. With capture off we cannot attribute the
extra work to a particular number of additional visible frames.

In the [default app repeat](latency-cpu-app-small-2026-12-21.ndjson),
app CPU at 120 Hz rose 8.0%, from 292.5 to 315.9 ms/s.
The updated app used less CPU in 1 of eight pairs.
Host CPU rose 10.4% and host instructions rose 5.2%.

We ran the [default host repeat](latency-cpu-small-2026-12-20.ndjson)
after the earlier four pairs gave 344.6 and 437.2 ms/s for the app.
The large increase did not repeat. At 120 Hz each host used less CPU
in four of the eight new pairs, and paired app changes ranged from
−70.7 to +71.9 ms/s. The median host instruction counts differed
by less than 0.2%. We did not measure core placement or energy use.

The [wide host repeat](latency-cpu-host-wide-2026-12-21.ndjson)
also varied less than the initial four pairs. App CPU at 120 Hz
rose in seven of eight pairs, with medians of 377.5 and 383.9 ms/s.
Host CPU rose 1.8% and the host executed 0.3% fewer instructions
per second. The 120 Hz latency saving does not guarantee lower CPU.

## Why we repeated the comparisons

The original probe used `poll` on `/dev/tty` to wait for the next
key or the next background redraw, whichever came first. On this Mac
it returned `POLLNVAL` immediately. The probe treated the positive
return count as a readable descriptor. Its blocking read then waited
for a key while several repaint deadlines passed. The program caught up
in bursts. Dividing total writes by elapsed time concealed those gaps.

We opened a private PTY and sent six keys, the first at 110 ms and
the rest 84 ms apart. Before the first key we counted one screen
write with the old probe and seven with the corrected probe. Over
that phase the measured median interval changed from 0.54 to 16.48 ms.
The longest gap changed from 114.42 to 22.78 ms.

Six more launches injected keys straight into a private PTY master.
With 36 keys per condition, the corrected probe received a byte in
0.059 ms at rest and 0.067 ms during background output in the median.
The p95 was 0.114 and 0.103 ms. This check bypasses macOS event
delivery and all three app processes.

The [new wait](../../crates/latty-engine/examples/terminal_probe/tty.rs)
uses `pselect` with the time remaining until the absolute deadline.
A macOS test opens a private controlling PTY and checks that quiet
input leaves time for the next repaint. The probe records a timestamp
for every background write. The [per-launch report](../../scripts/bench/terminals/latency.ts)
includes those intervals and their deviations from 16.67 ms. It
reports `null` for earlier captures that only recorded the count.

The main tables and chart use new runs with the corrected probe. We
kept the first app comparisons on the [wide](latency-app-wide-bursts-2026-12-20.ndjson)
and [default](latency-app-small-bursts-2026-12-20.ndjson) grids, plus
the first [wide](latency-host-wide-bursts-2026-12-20.ndjson) and
[default](latency-host-small-bursts-2026-12-20.ndjson) host comparisons.
Their busy keys measured bursty output. Their independent redraw
and CPU phases did not use the faulty wait to pace writes.
The instrumented frame trace and the two engine experiments predate
the correction. We use their full-screen streams for diagnosis. The
separate trace of key delivery used the corrected probe.
