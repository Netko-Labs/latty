# Latty

A terminal for macOS and Linux. Latte + tty. MIT.

It started as [Dashi](https://github.com/Netko-Labs/dashiOS)'s Terminal and will ship as it there.
Home: [latty.netko.dev](https://latty.netko.dev) (not up yet).

Latty runs a shell in each tab. It can search scrollback, copy the last command’s output
and take you to an agent waiting in another tab. We tested a native macOS window with a real PTY
and ran the Linux ARM64 app under X11 and nested Wayland with software rendering.
Hardware-accelerated Linux still needs a desktop pass. See [the roadmap](tasks/todo.md).

## How it fits together

```mermaid
flowchart LR
  app["App<br/>React on mirin Metal"] <-->|"JSON lines, stdio"| engine["latty-engine<br/>Rust"]
  engine <-->|PTY| shell["zsh · bash · fish"]
  engine --- vt["libghostty-vt 1.1<br/>linked statically"]
```

The app never sees libghostty, only [the protocol](docs/protocol.md), so the engine under it can change.

Each session owns a small [Mirin store](https://github.com/Netko-Labs/mirin/blob/main/docs/metal/store.html). Cursor, geometry and
line updates are independent. Hidden tabs keep the shell and activity live while
suspending screen frames. On hosts with `textGrid`, rows that repeatedly change together
share a grid of up to eight lines. Independent edits keep their own grids. Older hosts
get individual styled views. See the [replay instructions](docs/performance.md) and
[interactive study](https://github.com/Netko-Labs/mirin/blob/main/docs/metal/latty.html) in Mirin.

The [latency report](docs/benchmarks/latency.md) follows a keystroke through the
PTY, React and Sumi to the compositor. [Compare deadlines](docs/benchmarks/latency.html)
for the whole app, the Rust host, the display link and five terminals.
The [reproduction guide](docs/benchmarks/latency-method.md) covers typing at rest,
typing during 60 and 120 Hz redraws and measuring CPU without display capture.
The [earlier terminal comparison](docs/terminals.html) measures typing, sustained output, redraws,
CPU time and memory across Latty, Ghostty, Alacritty, Rio and WezTerm. See the
[method and raw measurements](docs/terminals.md) to reproduce the run. The
[120 Hz comparison](docs/benchmarks/resources.html) separates the Bun upgrade, rendering
changes and compiled driver on both terminal sizes. The [Rust host study](docs/benchmarks/row-groups.md)
compares a direct replay, a live PTY and the cost of grouping rows. The
[cursor tests](docs/benchmarks/cursor-workloads.md) change the host alone.
[Explore the ten-second traces](docs/benchmarks/host-120.html) to see which
updates appeared, how far apart they were and how long the writes took to appear.

## Build

You need Bun 1.5.0 and rustup, which picks up the pinned Rust version by itself. Zig is fetched,
pinned, into `.deps/`. The app draws through
[mirin](https://github.com/Netko-Labs/mirin) with [Dashi](https://github.com/Netko-Labs/dashiOS)'s
components, both from npm. Mirin's native host is not on npm: `bun run host` builds it from the
commit in `mirin.json`, which has to match the Metal version in `package.json`. Building the host
on Linux needs [Mirin's system packages](https://github.com/Netko-Labs/mirin/blob/main/packages/docs/content/docs/quickstart.mdx).
On macOS it needs Xcode with its Metal Toolchain.

```sh
bun install
bun run libghostty    # once, about 2 min plus a 60 MB download
bun run bench-data    # once, 45 MB: the raw trials the report tests read (needs gh, signed in)
cargo build --release
bun run host          # once per Mirin version, about a minute
bun start
bun run check
```

`bun start -- -e htop` runs a command in place of the shell. `LATTY_ENGINE` and `LATTY_METAL_HOST`
name other builds; `LATTY_INTEGRATION=0` starts shells without the shell integration.

### Compiled app

After `bun install` and the libghostty build, run `bun run build:app`. This builds
the two release binaries and uses [`bun compile`](https://bun.com/blog/bun-v1.5)
to compile the React driver ahead of time. Start `target/app/latty` or `target/app/latty -e htop`.
Keep the three executables and the `integration` directory together. You can move
the folder. The same host and engine overrides work in both builds.

Use `bun start` for editing the source. Rebuild the compiled folder after changes.
With zsh installed, run `bun scripts/bench/compiled.ts` in a desktop session to check
the moved app, its shell integration and the command supplied with `-e`.

## Using the terminal

**Find** searches the screen and history. Enter or ↑ moves to an older match, ↓ to a newer
one. Escape closes the search. **Copy last output** uses shell integration marks and leaves
a manual selection alone. If the program asks for the mouse, Shift-drag still selects text.

**Activity** shows running shell commands, bells, progress, messages and program requests.
A failed command or a successful one lasting at least five seconds leaves a result.
Choose a row to visit its tab. You answer a request in the original program. **Mark read**
clears unread markers and finished notices while leaving pending requests visible.
The [engine protocol](docs/protocol.md) describes
OSC 7501, 9;4, 9 and 777 support.

Try [the example program](scripts/demo/activity.ts) inside a Latty shell. From this checkout,
run `bun scripts/demo/activity.ts` and open another tab. Go to **Activity** when the review
question arrives, select the original tab, then type `y` and press Return there. The build
is simulated. It requires no agent account or network access.

## Keys

| | macOS, Dashi | Linux |
| --- | --- | --- |
| New tab, new window | ⌘T, ⌘N | Ctrl+Shift+T, Ctrl+Shift+N |
| Close tab, close window | ⌘W, ⇧⌘W | Ctrl+Shift+W, Ctrl+Shift+Q |
| Copy, paste, select all | ⌘C, ⌘V, ⌘A | Ctrl+Shift+C, V, A |
| Find | ⌘F | Ctrl+Shift+F |
| Activity | ⇧⌘I | Ctrl+Shift+I |
| Jump to latest unread | ⇧⌘U | Ctrl+Shift+U |
| Copy last output | ⇧⌘C | Ctrl+Shift+O |
| Clear scrollback | ⌘K | Ctrl+Shift+K |
| Bigger, smaller, actual size | ⌘=, ⌘-, ⌘0 | Ctrl+=, Ctrl+-, Ctrl+0 |
| Previous, next prompt | ⌘↑, ⌘↓ | Ctrl+Shift+↑, Ctrl+Shift+↓ |
| Previous, next tab | ⇧⌘[, ⇧⌘] | Ctrl+PgUp, Ctrl+PgDn |
| Tab 1 to 8, last tab | ⌘1 to ⌘8, ⌘9 | Alt+1 to Alt+8, Alt+9 |

On Dashi ⌘ is ❖. The table is `app/lib/keymap.ts`.
