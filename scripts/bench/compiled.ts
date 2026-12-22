/** After bun run build:app, run this in a desktop session with zsh.
 * No source entry, Bun on PATH, personal startup files or path overrides. */
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const shell = Bun.which('zsh', { PATH: '/usr/bin:/bin' });
if (!shell) throw new Error('Install zsh for the compiled app check');
const root = await realpath(await mkdtemp(join(tmpdir(), 'Latty check ')));
const bundle = join(root, 'Moved app');
const home = join(root, 'Clean home');
const folder = join(home, 'Working directory');
const env: Record<string, string> = {
  HOME: home,
  LANG: 'en_US.UTF-8',
  SHELL: shell,
  PATH: '/usr/bin:/bin',
  ZDOTDIR: home,
  LATTY_FOLDER: folder,
  MIRIN_METAL_CHECK: '1',
};
for (const key of ['TMPDIR', 'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR']) {
  const value = process.env[key];
  if (value) env[key] = value;
}

async function launch(file: string, ...args: string[]) {
  const start = performance.now();
  const child = Bun.spawn([join(bundle, 'latty'), ...args], {
    cwd: root,
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
    timeout: 15000,
  });
  if ((await child.exited) !== 0 || child.signalCode !== null || performance.now() - start >= 15000)
    throw new Error(`Compiled app failed to exit during ${file}`);
  const marker = Bun.file(join(home, file));
  if (!(await marker.exists())) throw new Error(`No ${file} reply from the relocated app`);
  const output = await marker.text();
  if (output !== `${folder}\n`) throw new Error(`Unexpected working directory in ${file}`);
}

try {
  await cp(join(import.meta.dir, '../../target/app'), bundle, { recursive: true });
  await mkdir(folder, { recursive: true });
  await writeFile(join(home, '.zshenv'), 'skip_global_compinit=1\n');
  await writeFile(
    join(home, '.zshrc'),
    '(( $+functions[_latty_precmd] )) && pwd > "$HOME/interactive"\nexit 0\n',
  );
  await launch('interactive');
  await launch('command', '-e', '/bin/sh', '-c', 'pwd > "$HOME/command"');
  console.log('Relocated Latty opened the interactive shell and the specified command');
} finally {
  await rm(root, { recursive: true, force: true });
}
