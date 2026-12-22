import type { AppearanceSource } from '@dashios/ui';
import type { NativeTransport } from '@mirinjs/metal';

/** Dark Mode as the window's platform says it. */
export function hostAppearance(host: Pick<NativeTransport, 'onEvent'>): AppearanceSource {
  let dark = false;
  const listeners = new Set<() => void>();
  host.onEvent((event) => {
    if (event.type !== 'appearance') return;
    const next = event.appearance === 'dark';
    if (next === dark) return;
    dark = next;
    for (const listener of listeners) listener();
  });
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isDark: () => dark,
  };
}
