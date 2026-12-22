# Latty

## 1. Engine (done)

- [x] libghostty-vt 1.1.0, pinned by checksum, static, for 4 targets
- [x] Every read typed, and held to the headers by a test
- [x] zsh and bash driven end to end
- [x] CI written
- [x] CI green on all four runners

## 2. App

- [x] Move `packages/shell/apps/terminal` here, without `apps/kit` and `src/shared`
- [x] Platform layer (`app/platform`): the window, the clipboard and Dark Mode from mirin; ⌘ on
      macOS with its native menu, Ctrl+Shift on Linux
- [x] Exercise the app in [Linux ARM64 X11 and Wayland sessions](../docs/benchmarks/README.md#cross-platform-checks)
      with software rendering
- [ ] On Dashi: publish the menus on its menus socket (❖ keys are the shell's), then Dashi ships
      Latty as its Terminal; `dashi-term`, `apps/terminal` and `libghostty-vt.spec` go
- [ ] A look of its own, without `@dashi/ui`; a bundled monospace font with bold and italic
- [x] Default to production before loading React. Preserve an explicit development setting.
- [ ] The moved files' comments still speak of Dashi's design rules in places

## 3. Drawing

- [x] Use Mirin's native `<TextGrid>` (Netko-Labs/mirin#112) with a styled view fallback.
      See the [172 × 43 measurements](../docs/benchmarks/README.md#large-window-results).
- [x] Keep independent rows for typing and [group dense updates](../docs/performance.md#row-groups)
      in bands of up to eight rows.
- [x] Skip frame extraction for hidden tabs and refresh the grid on return
- [x] Capture a real PTY and compare driver, host and engine costs in [the replay](../docs/performance.md)
- [x] Measure the real app against [four other terminals](../docs/terminals.md), including
      visible acknowledgments, sustained output and resource use
- [x] Compare the [compiled driver and 120 Hz process costs](../docs/benchmarks/resources.md)
      using the same PTY inputs on both grids
- [x] Isolate [Rust host CPU time and 120 Hz delivery](../docs/benchmarks/host-120.md)
      and rank sustained runs by latency, visible updates, CPU or memory
- [x] Measure [dense redraws, cursor edits and styled rows](../docs/benchmarks/row-groups.md)
      with matched driver, engine and host comparisons

## 4. Features libghostty-vt already has the API for

- [x] Grapheme clustering (mode 2027), including family and flag emoji
- [x] Find in scrollback, mouse and focus reporting, Shift-drag selection
- [x] Copy last output using tracked command boundaries
- [x] Progress, unread activity and program requests across tabs
- [ ] Kitty graphics, links
- [ ] Splits, settings

## 5. Shipping

- [ ] Signed `.app` and Homebrew cask; RPM
- [ ] Full license texts in each package
- [ ] latty.netko.dev
