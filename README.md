# Latty

A terminal for macOS and Linux. Latte + tty. MIT.

It started as [Dashi](https://github.com/Netko-Labs/dashiOS)'s Terminal and will ship as it there.
Home: [latty.netko.dev](https://latty.netko.dev) (not up yet).

**Status:** the engine runs on macOS and Linux, arm64 and x86_64. The app still lives in dashiOS
and moves here next ([tasks/todo.md](tasks/todo.md)).

## How it fits together

```mermaid
flowchart LR
  app["App<br/>React on mirin Metal"] <-->|"JSON lines, stdio"| engine["latty-engine<br/>Rust"]
  engine <-->|PTY| shell["zsh · bash · fish"]
  engine --- vt["libghostty-vt 1.1<br/>linked statically"]
```

The app never sees libghostty, only [the protocol](docs/protocol.md), so the engine under it can change.

## Build

Needs Bun and Rust. Zig is fetched, pinned, into `.deps/`.

```sh
bun install
bun run libghostty    # once, about 2 min plus a 60 MB download
cargo build --release
bun run check
```
