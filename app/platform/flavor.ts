import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Flavor } from './types.ts';

const DASHI_MENUS_SOCKET = 'dashi-menus.sock';

export function flavorOf(
  platform: string,
  env: Record<string, string | undefined>,
  exists: (path: string) => boolean = existsSync,
): Flavor {
  if (platform === 'darwin') return 'macos';
  const runtime = env.XDG_RUNTIME_DIR;
  return runtime && exists(join(runtime, DASHI_MENUS_SOCKET)) ? 'dashi' : 'linux';
}

let detected: Flavor | undefined;

export function flavor(): Flavor {
  detected ??= flavorOf(process.platform, process.env);
  return detected;
}
