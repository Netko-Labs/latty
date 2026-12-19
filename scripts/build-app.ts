/** Build a local release folder containing the driver and both native programs. */
import { copyFile, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';

const root = join(import.meta.dir, '..');
const dest = join(root, 'target/app');
const host = join(root, '../mirin/crates/mirin-metal');

async function release(cwd: string, binary: string) {
  // Ask Cargo where it wrote this exact build, including a custom target directory.
  const output =
    await $`cargo build --release --locked --bin ${binary} --message-format=json-render-diagnostics`
      .cwd(cwd)
      .quiet()
      .nothrow();
  process.stderr.write(output.stderr);
  if (output.exitCode !== 0) throw new Error(`Cannot build ${binary}`);
  for (const line of output.stdout.toString().trim().split('\n')) {
    const artifact = JSON.parse(line);
    if (
      artifact?.reason === 'compiler-artifact' &&
      artifact.target?.name === binary &&
      typeof artifact.executable === 'string'
    )
      return artifact.executable as string;
  }
  throw new Error(`No executable produced for ${binary}`);
}

const engine = await release(root, 'latty-engine');
const renderer = await release(host, 'mirin-metal-host');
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
