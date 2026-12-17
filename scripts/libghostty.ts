#!/usr/bin/env bun
// Builds the pinned libghostty-vt (libghostty.json) into .deps/, for this
// machine or for `--target ARCH-OS`. Everything downloaded is checked first.
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import pins from '../libghostty.json';

const ARCHES = { x64: 'x86_64', arm64: 'aarch64' } as const;
const SYSTEMS = { linux: 'linux', darwin: 'macos' } as const;
const ZIG_TARGETS = {
  'x86_64-linux': 'x86_64-linux-gnu',
  'aarch64-linux': 'aarch64-linux-gnu',
  'x86_64-macos': 'x86_64-macos',
  'aarch64-macos': 'aarch64-macos',
} as const;

type Target = keyof typeof ZIG_TARGETS;

const DEPS = join(import.meta.dir, '../.deps');
const RELEASES = `https://release.files.ghostty.org/libghostty-vt/${pins.version}`;

function isTarget(name: string): name is Target {
  return Object.hasOwn(ZIG_TARGETS, name);
}

function parseTarget(name: string): Target {
  if (isTarget(name)) return name;
  throw new Error(`No build for ${name}. Targets: ${Object.keys(ZIG_TARGETS).join(', ')}`);
}

function hostTarget(): Target {
  const arch = Object.entries(ARCHES).find(([name]) => name === process.arch)?.[1];
  const system = Object.entries(SYSTEMS).find(([name]) => name === process.platform)?.[1];
  return parseTarget(`${arch ?? process.arch}-${system ?? process.platform}`);
}

async function sha256(path: string): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
  return hash.digest('hex');
}

/** Downloads, checks and unpacks `url` once, and gives the folder named `folder` inside it. */
async function unpacked(url: string, checksum: string, folder: string): Promise<string> {
  const home = join(DEPS, 'src', checksum.slice(0, 16));
  const done = join(home, folder);
  if (await Bun.file(join(home, '.complete')).exists()) return done;
  console.log(`Fetching ${url}`);
  await rm(home, { recursive: true, force: true });
  await mkdir(home, { recursive: true });
  const archive = join(home, 'archive');
  await $`curl --fail --silent --show-error --location --output ${archive} ${url}`;
  const actual = await sha256(archive);
  if (actual !== checksum) throw new Error(`${url}: expected SHA-256 ${checksum}, got ${actual}`);
  await $`tar -xf ${archive} -C ${home}`;
  await rm(archive);
  await Bun.write(join(home, '.complete'), '');
  return done;
}

async function fetchZig(): Promise<string> {
  const host = hostTarget();
  const name = `zig-${host}-${pins.zig.version}`;
  const url = `https://ziglang.org/download/${pins.zig.version}/${name}.tar.xz`;
  return join(await unpacked(url, pins.zig[host], name), 'zig');
}

async function build(target: Target): Promise<void> {
  const prefix = join(DEPS, 'libghostty-vt', target);
  const stamp = join(prefix, 'VERSION');
  if ((await Bun.file(stamp).exists()) && (await Bun.file(stamp).text()) === pins.version) {
    console.log(`libghostty-vt ${pins.version} for ${target} is built`);
    return;
  }
  const name = `libghostty-vt-${pins.version}`;
  const source = await unpacked(`${RELEASES}/${name}.tar.gz`, pins.source, name);
  const packages = await unpacked(`${RELEASES}/${name}-deps.tar.gz`, pins.deps, `${name}-deps`);
  const zig = await fetchZig();
  const staging = join(DEPS, 'staging', target);
  await rm(staging, { recursive: true, force: true });
  console.log(`Building libghostty-vt ${pins.version} for ${target}`);
  // A cache of its own, as PACKAGING-LIBGHOSTTY.md asks: --system crashes on a shared one.
  await $`${zig} build --system ${packages} -Doptimize=ReleaseFast -Dcpu=baseline -Dtarget=${ZIG_TARGETS[target]} --prefix ${staging}`
    .cwd(source)
    .env({ ...process.env, ZIG_GLOBAL_CACHE_DIR: join(DEPS, 'zig-cache') });
  await Bun.write(join(staging, 'VERSION'), pins.version);
  await rm(prefix, { recursive: true, force: true });
  await mkdir(join(DEPS, 'libghostty-vt'), { recursive: true });
  await rename(staging, prefix);
}

const at = Bun.argv.indexOf('--target');
await build(at === -1 ? hostTarget() : parseTarget(Bun.argv[at + 1] ?? ''));
