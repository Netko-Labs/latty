/** Build a local release folder containing the driver and both native programs. */
import { copyFile, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { hostPath } from '@mirinjs/metal-host';
import { $ } from 'bun';
import { cargoBinary } from './cargo.ts';

const root = join(import.meta.dir, '..');
const dest = join(root, 'target/app');

const engine = await cargoBinary(root, 'latty-engine');
const renderer = hostPath();
await mkdir(dest, { recursive: true });
const staging = await mkdtemp(join(dest, '.build-'));
try {
  const driver = join(staging, 'latty');
  await $`${process.execPath} compile --production --outfile ${driver} app/main.tsx`.cwd(root);
  await copyFile(engine, join(staging, 'latty-engine'));
  await copyFile(renderer, join(staging, 'mirin-metal-host'));
  await cp(join(root, 'integration'), join(dest, 'integration'), { recursive: true });
  // Replace the files rather than writing through a running executable.
  for (const name of ['latty-engine', 'mirin-metal-host', 'latty']) {
    await rename(join(staging, name), join(dest, name));
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
console.log(`Run ${join(dest, 'latty')}`);
