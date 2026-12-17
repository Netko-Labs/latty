# CLAUDE.md - Latty

A terminal for macOS and Linux, and Dashi's Terminal. Read `README.md` for how the pieces fit and
`tasks/todo.md` for what is next. Keep `CLAUDE.md` and `AGENTS.md` identical.

## Constraints

- **Nothing here needs Dashi.** Detect what Dashi offers at run time and fall back without it.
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
- `bun run check`: typecheck, Biome, rustfmt, clippy, tests
- To move to a new libghostty-vt: edit `libghostty.json` (version and checksums from its
  `SHA256SUMS`), `bun run libghostty`, `bun run bindings` (needs `bindgen`), then read the diff

## Git

Branch off `main`. Commits: `<emoji> <type>(<scope>): <subject>`.
