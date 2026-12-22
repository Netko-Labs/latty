import { dirname, join } from 'node:path';

export async function digest(path: string) {
  const sha = new Bun.CryptoHasher('sha256');
  for await (const chunk of Bun.file(path).stream()) sha.update(chunk);
  return sha.digest('hex');
}

// The Bun entry imports the application and two local packages from disk.
// Recheck the copies Bun resolves before accepting a partial benchmark.
export async function driver(entry: string) {
  const app = dirname(entry);
  const metal = dirname(Bun.resolveSync('@mirinjs/metal', app));
  const ui = dirname(Bun.resolveSync('@dashios/ui', app));
  const sha = new Bun.CryptoHasher('sha256');
  for (const [dir, pattern] of [
    [app, '*.{ts,tsx}'],
    [app, '{lib,platform}/**/*.{ts,tsx}'],
    [metal, '**/*.{ts,tsx}'],
    [ui, '**/*.{ts,tsx}'],
  ] as const) {
    const files = [...new Bun.Glob(pattern).scanSync(dir)].sort();
    for (const file of files)
      sha
        .update(file)
        .update('\0')
        .update(await digest(join(dir, file)));
    sha.update('\0');
  }
  const version = async (pkg: string, from: string) =>
    (await Bun.file(Bun.resolveSync(`${pkg}/package.json`, from)).json()).version;
  return {
    sources: sha.digest('hex'),
    react: await version('react', app),
    reconciler: await version('react-reconciler', metal),
  };
}
