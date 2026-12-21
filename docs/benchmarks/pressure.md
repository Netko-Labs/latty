# Pressure inside the engine

We alternated the two engine binaries across [six pairs](pressure-2026-12-18.ndjson). A real PTY repeatedly rewrote the
same line with ANSI styles and wide characters, so scrollback growth could not account for
memory growth. The program wrote 134,259,300 bytes per trial. While output was active the
driver asked which program was running on each screen frame, with at most one request in
flight. The control request uses the app channel directly. This measures engine availability
under pressure, independently of how quickly a window shows a key.

| Median of six runs | Earlier Latty | Latty |
| --- | ---: | ---: |
| Peak engine RSS | 38.95 MiB | 3.84 MiB |
| Control response, per-run p95 | 162.46 ms | 0.40 ms |
| Throughput | 162.4 MiB/s | 175.2 MiB/s |
| Completed control requests per run | 14 | 86 |

The count varies with throughput and how quickly requests finish, so each run contributes
one p95. Peak RSS here comes from the engine’s process resource usage. It excludes Bun, the
host and the PTY child. A separate test sent a 2 MiB bracketed paste followed by a key. The
program verified every byte, both bracket sequences and the final key while echoing the
payload back. The [engine protocol](../protocol.md#scheduling-and-flow-control) describes
which queues are bounded.

## Collecting split writes and pacing frames

We [repeated the six pairs](pressure-tail-2026-12-20.ndjson) with only the
change to collect split writes. The median of the per-run control p95s was
0.412 ms before and 0.407 ms after. Median throughput was 175.1 and 175.2 MiB/s,
and peak RSS was 3.92 and 3.99 MiB. The slowest single query took 2.45 and
4.90 ms respectively. The bracketed paste and final key arrived intact.

[Six more pairs](pressure-clock-2026-12-20.ndjson) compared the original
engine with both split-write collection and the new frame clock. The median
control p95 was 0.443 and 0.440 ms. Throughput was 161.8 and 172.5 MiB/s,
and peak RSS was 3.91 and 3.97 MiB. The slowest requests took 0.98 and
0.90 ms. The paste and final key passed again. Throughput varied between
sessions, so compare the two engines within each run.

## Repeat the test

Build the release probe and both engines using the [desktop setup](../terminals.md#reproduce).
The pressure test runs without a visible window. Set `BASE_ENGINE` to the path of
the earlier engine. The [test script](../../scripts/bench/pressure.ts) checks
the large paste and collects the control request timings.

```sh
bun scripts/bench/pressure.ts "$BASE_ENGINE" target/release/latty-engine 6 > /tmp/pressure.json
bun scripts/bench/terminals/archive.ts /tmp/pressure.json > /tmp/pressure.ndjson
```
