# AGENTS.md - Latty

A terminal for macOS and Linux, and Dashi's Terminal. Read `README.md` for how the pieces fit and
`tasks/todo.md` for what is next. `CLAUDE.md` only imports this file.

## Constraints

- **Nothing here needs a Dashi session.** Detect what Dashi offers at run time (`app/platform`,
  `flavor()`) and fall back without it. The components are `@dashios/ui`'s, a library with no Dashi
  runtime in it, until Latty has a look of its own.
- **The app asks its platform through `app/platform/index.ts` only**: the window, the clipboard, the
  menus, the keys. Keys are `app/lib/keymap.ts`'s, one table per platform; on Linux a key with Ctrl
  alone is always the program's.
- **The app knows the protocol, never libghostty.** `docs/protocol.md` changes with
  `crates/latty-engine/src/protocol.rs`.
- **libghostty-vt is read through `src/ghostty.rs` only.** Its getters take a `void*`: a wrong type
  compiles, passes and draws blanks. Add a kind to the `reads!` table instead of calling `*_get`;
  a test compares the table with the headers.
- **MIT, permissive dependencies only.** No GPL code, read or ported (kitty is GPL-3.0). Its
  protocols are fine.
- No `unwrap()` outside tests; every `unsafe` has a `SAFETY:` comment.
- 300 lines a file, except `ffi_generated.rs`.

## Commands

- `bun run libghostty [--target ARCH-OS]`: build the pinned library into `.deps/`
- `bun run bench-data`: fetch the raw benchmark trials into `docs/benchmarks/`; the report tests read
  them. Never commit an `.ndjson`: put new trials in a new release (`docs/benchmarks/README.md`)
- `bun start`: the app, from this checkout (needs `cargo build --release` and `bun run host`)
- `bun run check`: typecheck, Biome, rustfmt, clippy, tests
- `bun run host`: build Mirin's native host into `.deps/` from the commit in `mirin.json`
- To move to a new Mirin: set `@mirinjs/metal` (dependency and override) and `@mirinjs/metal-ui` in
  `package.json`, `mirin.json`'s commit to one with that Metal version, then `bun install` and
  `bun run host`. Try an unpublished host with `LATTY_METAL_HOST`
- To move to a new libghostty-vt: edit `libghostty.json` (version and checksums from its
  `SHA256SUMS`), `bun run libghostty`, `bun run bindings` (needs `bindgen`), then read the diff

## Git

Branch off `main`. Commits: `<emoji> <type>(<scope>): <subject>`.
