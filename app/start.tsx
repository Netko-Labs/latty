/** `bun app/main.tsx [--host PATH] [-e COMMAND...]`: after `-e`, what the first tab runs in place of the shell. */
import { windowCommand } from './launch.ts';
import { engineBinary, splitCommand } from './lib/engine.ts';
import { TERMINAL_LEAST, TERMINAL_SIZE, TerminalWindow } from './lib/views/view.tsx';
import { hostBinary, runApp } from './platform/index.ts';

const FOLDER_VAR = 'LATTY_FOLDER';

const binary = engineBinary();
if (!binary) console.error('latty: latty-engine is not built (cargo build --release)');
const firstFolder = process.env[FOLDER_VAR] || null;
delete process.env[FOLDER_VAR];
const { own, command } = splitCommand(Bun.argv.slice(2));

/** A window is a process; the next one starts its first shell in `folder`, never with this one's command. */
function newWindow(folder: string | null): void {
  const env = { ...process.env, ...(folder ? { [FOLDER_VAR]: folder } : {}) };
  const child = Bun.spawn(windowCommand(own), {
    stdio: ['ignore', 'ignore', 'inherit'],
    cwd: process.env.HOME,
    env,
  });
  child.unref();
}

runApp(
  {
    id: 'dev.netko.latty',
    title: 'Latty',
    size: TERMINAL_SIZE,
    minSize: TERMINAL_LEAST,
    host: hostBinary(own),
  },
  (window) => (
    <TerminalWindow
      binary={binary}
      onExit={() => window.quit()}
      newWindow={newWindow}
      setTitle={window.setTitle}
      clipboard={window.clipboard}
      firstFolder={firstFolder}
      firstCommand={command}
    />
  ),
);
