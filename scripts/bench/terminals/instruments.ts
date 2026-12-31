import { arch } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './programs.ts';

export const counterSource = join(import.meta.dir, 'usage.c');
export const observerSource = join(import.meta.dir, 'observe.swift');
/** Compiled into the observer to post events. */
export const posterSources = ['pointer.swift', 'input.swift', 'stream.swift'].map((name) =>
  join(import.meta.dir, name),
);

export function buildMeter() {
  const meter = join(ROOT, 'target/release/latty-process-usage');
  const built = Bun.spawnSync(
    ['/usr/bin/xcrun', 'clang', '-O2', '-Wall', '-Wextra', '-Werror', counterSource, '-o', meter],
    { stderr: 'inherit' },
  );
  if (!built.success) throw new Error('Cannot build the macOS resource sampler');
  return meter;
}

export function buildObserver() {
  const observer = join(ROOT, 'target/release/latty-window-observer');
  const built = Bun.spawnSync(
    [
      '/usr/bin/xcrun',
      'swiftc',
      '-O',
      '-parse-as-library',
      '-target',
      `${arch() === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`,
      observerSource,
      ...posterSources,
      '-o',
      observer,
    ],
    { stdout: 'inherit', stderr: 'inherit' },
  );
  if (!built.success) throw new Error('Cannot build the window observer');
  return observer;
}
