# Do fewer Metal drawables cut the delay?

We built two versions of Mirin `b2882219` in the same temporary source tree.
The first executable (`4b18c2da2aba`) kept Sumi's limit of three
drawables per layer. The second (`9c0256ab2c1e`) set the limit to
two on macOS. This is the only change between those two builds. Both use the grouped
Latty driver and the [same PTY timer](frame-deadlines.md#recovering-a-late-wake).

Apple's [drawable count reference](https://developer.apple.com/documentation/quartzcore/cametallayer/maximumdrawablecount)
allows both sizes. With a smaller pool, the host can have fewer
textures in use at once. It may also wait longer inside
[`nextDrawable`](https://developer.apple.com/documentation/quartzcore/cametallayer/nextdrawable%28%29).
We measured delay and CPU separately to check this tradeoff.

## A fixed pool

Each window size has eight matched pairs with 9,600 scheduled writes
per host during the 120 Hz capture. We alternated launch order each
round and repeated with the opposite starting order. Each latency value
uses all the observed writes or keys in that set of eight launches.
A missed ID counts against the delivery rate and two-interval deadline.
Typing under load ran during a separate 60 Hz redraw.

| First host | 172 × 43 | 93 × 23 |
| --- | --- | --- |
| Three drawables | [Wide](drawable-count-wide-2026-12-20.ndjson) | [Default](drawable-count-small-2026-12-20.ndjson) |
| Two drawables | [Wide](drawable-count-reversed-wide-2026-12-20.ndjson) | [Default](drawable-count-reversed-small-2026-12-20.ndjson) |

CPU is in ms/s with one busy core equal to 1,000 ms/s. The numbers in
the headings are the requested redraw rates. Memory is in MiB at the
end of the 120 Hz stream. Costs are medians across the launches in
each group. We measured them with capture off.

| Cells | Limit | Seen of 9,600 | Seen/s | Within 16.67 ms | Median ms | p95 ms | Busy key ms | Busy p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Three | 9,497 | 118.713 | 22.7% | 28.86 | 35.72 | 11.84 | 15.99 |
| 172 × 43 | Two | 9,469 | 118.363 | 43.9% | 17.01 | 24.86 | 14.39 | 19.45 |
| 93 × 23 | Three | 9,531 | 119.138 | 15.5% | 20.56 | 28.63 | 11.67 | 16.52 |
| 93 × 23 | Two | 9,543 | 119.288 | 17.5% | 19.57 | 26.10 | 12.32 | 19.36 |

| Cells | Limit | Host 60 | Host 120 | App 60 | App 120 | Host footprint | App footprint | App RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Three | 150.2 | 197.3 | 286.5 | 390.4 | 198.6 | 211.7 | 165.6 |
| 172 × 43 | Two | 155.3 | 203.3 | 298.1 | 403.6 | 180.7 | 193.5 | 166.0 |
| 93 × 23 | Three | 170.5 | 232.7 | 267.6 | 378.4 | 153.2 | 164.1 | 154.3 |
| 93 × 23 | Two | 181.7 | 240.2 | 282.8 | 385.0 | 147.6 | 158.7 | 152.8 |

With two drawables, physical footprint fell in all 16 pairs. The
wide host saved 17.9 MiB and the smaller one 5.6 MiB. Wide p95 delay
improved in seven pairs, from 35.72 to 24.86 ms overall. The difference
in observed updates was 28 fewer on the wide grid and 12 more on the
small grid out of 9,600 per build. These are small differences compared
with the variation in delivery between launches.

But median Rust CPU rose 3.1% on the wide grid and 3.2% on the smaller
grid at 120 Hz. At 60 Hz it rose in 14 of 16 pairs. Median key delay
under load increased in 13 pairs and went up about 2.55 ms on the wide grid.
We ruled out using two drawables for all Mac windows.

## Switching only during continuous redraws

We tried one more version in the same temporary tree (`0072e44ff28c`).
It starts with three drawables and counts actual window draws. After
12 intervals in 120 ms or less, it asks for two. A group of 12 intervals
spanning at least 160 ms restores three. A gap that takes the sample
over 250 ms resets the counter, as does a synchronous Core Animation
transaction. There is no idle poll or timer.

We ran four more pairs per size with a fresh control for each pair.
The [wide](adaptive-wide-2026-12-20.ndjson) and
[default](adaptive-small-2026-12-20.ndjson) tests each contain 4,800
scheduled writes per build.

| Cells | Limit | Seen of 4,800 | Seen/s | Within 16.67 ms | Median ms | p95 ms | Busy key ms | Busy p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Three | 4,755 | 118.875 | 7.5% | 30.16 | 35.86 | 12.01 | 16.17 |
| 172 × 43 | Adaptive | 4,705 | 117.625 | 17.8% | 21.78 | 29.15 | 11.44 | 15.53 |
| 93 × 23 | Three | 4,787 | 119.675 | 21.7% | 20.19 | 26.28 | 12.90 | 16.62 |
| 93 × 23 | Adaptive | 4,776 | 119.400 | 61.9% | 16.23 | 25.23 | 11.99 | 16.70 |

| Cells | Limit | Host 60 | Host 120 | App 60 | App 120 | Host footprint | App footprint | App RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 172 × 43 | Three | 152.7 | 194.5 | 285.0 | 384.6 | 198.7 | 211.4 | 165.0 |
| 172 × 43 | Adaptive | 160.0 | 219.6 | 299.6 | 436.4 | 180.6 | 193.0 | 165.3 |
| 93 × 23 | Three | 163.9 | 227.5 | 255.4 | 359.4 | 153.2 | 164.7 | 153.2 |
| 93 × 23 | Adaptive | 160.7 | 242.8 | 255.8 | 391.5 | 147.8 | 158.9 | 152.8 |

Adaptive switching lowered the median delay on both grids. Physical
footprint fell again, and busy keys were faster in the pooled sample.
But Rust CPU at 120 Hz rose 12.9% on the wide grid and 6.7% on the
default grid. The observer counted fewer updates in six pairs and
the same number in the other two. We kept the existing three drawables
for the [release measurements](row-groups.md). The experiments show
a way to reduce physical memory and delay at the cost of more CPU or
a slower response to typing. Neither change is in the release host.

## Repeat the test

Follow the [desktop setup](row-groups.md#builds-and-method). For the
fixed pair build two release hosts from Mirin `b2882219`. In one,
set the macOS call to `setMaximumDrawableCount` in
`forks/sumi/crates/sumi-apple/src/metal_renderer.rs` to 2. For the
adaptive version keep the three-drawable initializer and update the
limit only on a transition. Count intervals just before
`layer.nextDrawable()` using the policy above. Keep one counter
per window.

Run the [four-pair command](row-groups.md#repeat-the-tests) with
`LATTY_BASE_AOT` equal to `LATTY_AOT`, `LATTY_BASE_ENGINE` equal
to `LATTY_ENGINE` and `LATTY_BASE_HOST` pointing to the three-drawable
build. Set `LATTY_METAL_HOST` to the experimental host. Use
`--terminals=aot,base` to reverse the first round. Use a separate file
each time. Both grids need a new window per launch.
