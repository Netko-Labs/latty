import { $ } from 'bun';

/** Build a release binary and ask Cargo where it wrote it, including a custom target directory. */
export async function cargoBinary(cwd: string, binary: string): Promise<string> {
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
      return artifact.executable;
  }
  throw new Error(`No executable produced for ${binary}`);
}
