# Latty

A terminal for macOS and Linux. Latte + tty. MIT.

It started as [Dashi](https://github.com/Netko-Labs/dashiOS)'s Terminal and will ship as it there.
Home: [latty.netko.dev](https://latty.netko.dev) (not up yet).

**Status:** it opens on macOS and runs your shell: tabs, the native menu, copy and paste. Linux is
written and not yet tried. The plan is [tasks/todo.md](tasks/todo.md).

## How it fits together

```mermaid
flowchart LR
  app["App<br/>React on mirin Metal"] <-->|"JSON lines, stdio"| engine["latty-engine<br/>Rust"]
  engine <-->|PTY| shell["zsh · bash · fish"]
  engine --- vt["libghostty-vt 1.1<br/>linked statically"]
```

The app never sees libghostty, only [the protocol](docs/protocol.md), so the engine under it can change.

## Build

Needs Bun and Rust. Zig is fetched, pinned, into `.deps/`. The app draws through
[mirin](https://github.com/Netko-Labs/mirin) with [Dashi](https://github.com/Netko-Labs/dashiOS)'s
components, both from checkouts beside this one (`../mirin` on `.mirin-branch`, `../dashiOS` on
`.dashi-branch`). `bun install` copies them: run it again after they change.

```sh
bun install
bun run libghostty    # once, about 2 min plus a 60 MB download
cargo build --release
(cd ../mirin/crates/mirin-metal && cargo build --release --bin mirin-metal-host)
bun start
bun run check
```

`bun start -- -e htop` runs a command in place of the shell. `LATTY_ENGINE` and `LATTY_METAL_HOST`
name other builds; `LATTY_INTEGRATION=0` starts shells without the shell integration.

## Keys

| | macOS, Dashi | Linux |
| --- | --- | --- |
| New tab, new window | ⌘T, ⌘N | Ctrl+Shift+T, Ctrl+Shift+N |
| Close tab, close window | ⌘W, ⇧⌘W | Ctrl+Shift+W, Ctrl+Shift+Q |
| Copy, paste, select all | ⌘C, ⌘V, ⌘A | Ctrl+Shift+C, V, A |
| Clear scrollback | ⌘K | Ctrl+Shift+K |
| Bigger, smaller, actual size | ⌘=, ⌘-, ⌘0 | Ctrl+=, Ctrl+-, Ctrl+0 |
| Previous, next prompt | ⌘↑, ⌘↓ | Ctrl+Shift+↑, Ctrl+Shift+↓ |
| Previous, next tab | ⇧⌘[, ⇧⌘] | Ctrl+PgUp, Ctrl+PgDn |
| Tab 1 to 8, last tab | ⌘1 to ⌘8, ⌘9 | Alt+1 to Alt+8, Alt+9 |

On Dashi ⌘ is ❖. The table is `app/lib/keymap.ts`.
