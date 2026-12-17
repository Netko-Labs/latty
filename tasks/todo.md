# Latty

## 1. Engine (done)

- [x] libghostty-vt 1.1.0, pinned by checksum, static, for 4 targets
- [x] Every read typed, and held to the headers by a test
- [x] zsh and bash driven end to end
- [x] CI written
- [ ] CI green on all four runners (needs the repository pushed)

## 2. App

- [ ] Move `packages/shell/apps/terminal` here, without `apps/kit` and `src/shared`
- [ ] Platform layer: ⌘ on macOS, Ctrl+Shift on Linux, ❖ on Dashi; menus, clipboard, notifications
- [ ] Own theme, and a bundled monospace font with bold and italic
- [ ] Bake in `NODE_ENV=production`: React's development build grew Bun to 7 GB in a minute
- [ ] Dashi ships Latty as its Terminal; `dashi-term` and `libghostty-vt.spec` go

## 3. Drawing

- [x] A native cell grid in mirin: `<TextGrid>` (Netko-Labs/mirin#112). Draw one `<View>` holding one
      `<TextGrid>` per row, so a changed row repaints alone; 172×43 cells at 60 Hz is a third of a core
- [ ] Draw the terminal's rows with it

## 4. Features libghostty-vt already has the API for

- [ ] Grapheme clustering (mode 2027): family and flag emoji split today
- [ ] Find, mouse reporting, Kitty graphics, links
- [ ] Splits, settings

## 5. Shipping

- [ ] Signed `.app` and Homebrew cask; RPM
- [ ] Full license texts in each package
- [ ] latty.netko.dev
