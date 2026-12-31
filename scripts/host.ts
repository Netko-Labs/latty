#!/usr/bin/env bun
// Builds Mirin's native host from the pinned commit (mirin.json) into .deps/.
// npm carries the React side alone, so both have to come from the same Mirin.
import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { $ } from 'bun';
import pin from '../mirin.json';
import { dependencies } from '../package.json';
import { cargoBinary } from './cargo.ts';

const DEPS = join(import.meta.dir, '../.deps');
const SOURCE = join(DEPS, 'src/mirin');
export const HOST = join(DEPS, 'metal-host/mirin-metal-host');
const METAL = dependencies['@mirinjs/metal'];
/** What the built host came from. A new Metal version checks the pin again. */
const BUILD = `${pin.commit} ${METAL}`;

async function fetchSource(): Promise<void> {
  if (!/^[0-9a-f]{40}$/.test(pin.commit)) throw new Error('mirin.json needs a full commit hash');
  await mkdir(SOURCE, { recursive: true });
  const git = (...args: string[]) => $`git ${args}`.cwd(SOURCE).quiet();
  await git('init');
  console.log(`Fetching Mirin ${pin.commit.slice(0, 8)}`);
  await git('fetch', '--depth=1', pin.repository, pin.commit);
  await git('checkout', '--force', '--detach', pin.commit);
}

/** The host's path, built first unless the pinned commit's is already there. */
export async function buildHost(): Promise<string> {
  const stamp = join(dirname(HOST), 'BUILD');
  const built = await Bun.file(stamp)
    .text()
    .catch(() => '');
  if (built === BUILD && (await Bun.file(HOST).exists())) {
    console.log(`Mirin's host at ${pin.commit.slice(0, 8)} is built`);
    return HOST;
  }
  await fetchSource();
  const { version } = await Bun.file(join(SOURCE, 'packages/metal/package.json')).json();
  if (version !== METAL)
    throw new Error(`mirin.json is at Metal ${version}, package.json at ${METAL}`);
  const binary = await cargoBinary(join(SOURCE, 'crates/mirin-metal'), 'mirin-metal-host');
  await mkdir(dirname(HOST), { recursive: true });
  await rm(stamp, { force: true });
  // Replace the file rather than writing through a running host.
  await copyFile(binary, `${HOST}.new`);
  await rename(`${HOST}.new`, HOST);
  await Bun.write(stamp, BUILD);
  return HOST;
}

if (import.meta.main) console.log(await buildHost());
