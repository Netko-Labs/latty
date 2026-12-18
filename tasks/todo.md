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
- [ ] Bake in `NODE_ENV=production` (`bun start` sets it): React's development build grew Bun to
      7 GB in a minute
- [ ] The moved files' comments still speak of Dashi's design rules in places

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
