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
- [ ] Try it on Linux: nothing in `app/` has run there
- [ ] On Dashi: publish the menus on its menus socket (❖ keys are the shell's), then Dashi ships
      Latty as its Terminal; `dashi-term`, `apps/terminal` and `libghostty-vt.spec` go
- [ ] A look of its own, without `@dashi/ui`; a bundled monospace font with bold and italic
- [x] Default to production before loading React. Preserve an explicit development setting.
- [ ] The moved files' comments still speak of Dashi's design rules in places

## 3. Drawing

- [x] A native cell grid in mirin: `<TextGrid>` (Netko-Labs/mirin#112). Draw one `<View>` holding one
      `<TextGrid>` per row, so a changed row repaints alone; 172×43 cells at 60 Hz is a third of a core
- [x] Use one grid per terminal row when supported, with the styled view fallback
- [x] Skip frame extraction for hidden tabs and refresh the grid on return
- [x] Capture a real PTY and compare driver, host and engine costs in [the replay](../docs/performance.md)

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
