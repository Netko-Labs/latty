import type { DesktopServices } from '@mirinjs/metal';
import type { Clipboard } from './types.ts';

export function hostClipboard(desktop: DesktopServices | undefined): Clipboard {
  return {
    canWrite: desktop !== undefined,
    async writeText(text) {
      if (!desktop) return false;
      return desktop.writeText(text).then(
        () => true,
        () => false,
      );
    },
    async readText() {
      if (!desktop) return null;
      return desktop.readText().catch(() => null);
    },
  };
}
