#!/usr/bin/env bun
// Puts the raw benchmark trials (bench-data.json) in docs/benchmarks/, where the
// reports, their tests and the docs read them. git ignores them there: 141 MB.
import { mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';
import pin from '../bench-data.json';

const ROOT = join(import.meta.dir, '..');
const CACHE = join(ROOT, '.deps/bench-data');
const archive = join(CACHE, `${pin.sha256}.tar.gz`);

async function sha256(path: string): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) hash.update(chunk);
  return hash.digest('hex');
}

if (!(await Bun.file(archive).exists())) {
  console.log(`Fetching ${pin.archive} from ${pin.release}`);
  await mkdir(CACHE, { recursive: true });
  const partial = join(CACHE, 'partial');
  const url = `https://github.com/Netko-Labs/latty/releases/download/${pin.release}/${pin.archive}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  await Bun.write(partial, response);
  const actual = await sha256(partial);
  if (actual !== pin.sha256)
    throw new Error(`${pin.archive}: expected SHA-256 ${pin.sha256}, got ${actual}`);
  await rename(partial, archive);
}
await $`tar -xzf ${archive} -C ${ROOT}`;
console.log('Raw trials are in docs/benchmarks/');
