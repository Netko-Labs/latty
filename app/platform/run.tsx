import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { hostTextAntialiasing, setAppearanceSource, TextSelectionLook } from '@dashi/ui';
import { render, spawnNativeHost } from '@mirinjs/metal';
import type { ReactElement } from 'react';
import { hostClipboard } from './clipboard.ts';
import { closeRequests } from './close.ts';
import { flavor } from './flavor.ts';
import { GridSupport, gridSupport } from './grid.tsx';
import { hostAppearance } from './lib/appearance.ts';
import { MenuHostContext } from './menus.ts';
import type { AppOptions, AppWindow } from './types.ts';

const SIBLING_MIRIN = join(import.meta.dir, '../../../mirin/crates/mirin-metal/target');

/** `--host PATH`, else a path among the arguments, else `LATTY_METAL_HOST`, else the sibling mirin build. */
export function hostBinary(
  argv: readonly string[] = Bun.argv.slice(2),
  env: Record<string, string | undefined> = process.env,
): string {
  const flag = argv.indexOf('--host');
  const named = flag >= 0 ? argv[flag + 1] : argv.find((arg) => arg.includes('/'));
  return named ?? env.LATTY_METAL_HOST ?? join(SIBLING_MIRIN, 'release/mirin-metal-host');
}

export function runApp(
  options: AppOptions,
  content: (window: AppWindow) => ReactElement,
): AppWindow {
  if (!existsSync(options.host)) {
    console.error(`${options.title}: no Metal host at ${options.host}; set LATTY_METAL_HOST`);
    process.exit(1);
  }
  const host = spawnNativeHost(options.host, {
    title: options.title,
    appId: options.id,
    width: options.size.width,
    height: options.size.height,
    minWidth: options.minSize.width,
    minHeight: options.minSize.height,
    titleBar: process.env.MIRIN_METAL_TITLEBAR === 'standard' ? 'standard' : 'unified',
    textAntialiasing: hostTextAntialiasing(),
    env: { MIRIN_METAL_APP_NAME: options.title },
    askToClose: true,
  });
  setAppearanceSource(hostAppearance(host));
  let open = true;
  const finish = (code: number): void => {
    if (!open) return;
    open = false;
    root.unmount();
    process.exit(code);
  };
  const quit = (code = 0): void => {
    host.close();
    finish(code);
  };
  const askToClose = (): void => closeRequests.request(() => quit());
  const window: AppWindow = {
    host,
    clipboard: hostClipboard(host.desktop),
    quit,
    setTitle: (title) => host.setTitle(title),
  };
  const menus = {
    appName: options.title,
    flavor: flavor(),
    desktop: host.desktop,
    quit() {
      closeRequests.quitting();
      askToClose();
    },
  };
  const support = gridSupport(host);
  const root = render(
    <TextSelectionLook>
      <GridSupport support={support}>
        <MenuHostContext.Provider value={menus}>{content(window)}</MenuHostContext.Provider>
      </GridSupport>
    </TextSelectionLook>,
    host,
  );
  host.onClose(() => finish(0));
  host.onEvent((event) => {
    if (event.type === 'close-request') askToClose();
  });
  // The Metal host is a process of its own and would otherwise stay on screen.
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => quit());
  return window;
}
