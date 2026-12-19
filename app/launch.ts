/** Resolve files from the checkout or the compiled app's own directory.
 * A standalone executable still has a virtual Bun.argv[1]. It is never
 * a real script to pass to a new window. */
import { dirname, join } from 'node:path';

export function launchPaths(root: string, executable?: string) {
  const dir = executable ? dirname(executable) : root;
  return {
    integration: join(dir, 'integration'),
    engines: executable
      ? [join(dir, 'latty-engine')]
      : [join(dir, 'target/release/latty-engine'), join(dir, 'target/debug/latty-engine')],
    host: join(
      dir,
      executable
        ? 'mirin-metal-host'
        : '../mirin/crates/mirin-metal/target/release/mirin-metal-host',
    ),
  };
}

export const paths = launchPaths(
  join(import.meta.dir, '..'),
  Bun.isStandaloneExecutable ? process.execPath : undefined,
);

export function windowCommand(
  own: readonly string[],
  executable = process.execPath,
  entry: string | null = Bun.isStandaloneExecutable ? null : (Bun.argv[1] ?? null),
) {
  return entry ? [executable, entry, ...own] : [executable, ...own];
}
