/** Real PTY → engine → React → Metal host, with deterministic simulated input.
 * NODE_ENV=production bun scripts/bench/smoke.tsx /path/to/mirin-metal-host */
import { type NativeTransport, render, spawnNativeHost } from '@mirinjs/metal';
import { engineBinary } from '../../app/lib/engine.ts';
import { TerminalWindow } from '../../app/lib/views/view.tsx';
import { flavor, GridSupport, gridSupport, MenuHostContext } from '../../app/platform/index.ts';

const binary = Bun.argv[2];
const engine = engineBinary();
if (!binary || !engine) throw new Error('Build both the Metal host and latty-engine first');
const fixture = [
  '\x1b]133;A\x07$ \x1b]133;B\x07test\r\n\x1b]133;C;cmdline_url=test\x07',
  'first match\r\nsecond match 界 👩‍💻\r\n\x1b]133;D;0\x07',
  '\x1b]7501;state=working:progress=45:app=runner\x07',
  '\x1b]7501;id=worker:state=blocked:kind=permission:msg=QXBwbHk/\x07',
  '\x1b]9;4;1;52\x07',
].join('');
const host = spawnNativeHost(binary, {
  title: 'Latty · integration test',
  width: 760,
  height: 480,
  titleBar: 'unified',
  env: {
    MIRIN_METAL_CHECK: '1',
    MIRIN_METAL_TRACE_SCENE: '1',
    MIRIN_METAL_TRACE_SCENE_GLYPHS: '1',
  },
});
const exited = Promise.withResolvers<void>();
host.onExit(() => exited.resolve());
const seen: string[] = [];
const transport: NativeTransport = {
  onClose: (listener) => host.onClose(listener),
  onEvent: (listener) => host.onEvent(listener),
  simulate: (command) => host.simulate(command),
  close: () => host.close(),
  send(line) {
    seen.push(line);
    host.send(line);
  },
};
let failed = false;
let settled = Promise.withResolvers<string>();
host.onEvent((event) => {
  if (event.type === 'resync') failed = true;
  if (event.type === 'settled') {
    if (!event.quiet || !event.scene) settled.reject(new Error('Window did not settle'));
    else settled.resolve(event.scene);
  }
});
let copied = '';
let pointer = false;
host.onEvent((event) => {
  if (event.type === 'pointer' && event.phase === 'down' && event.nodeId === id('grid'))
    pointer = true;
});
const root = render(
  <MenuHostContext.Provider
    value={{
      appName: 'Latty',
      flavor: flavor(),
      desktop: undefined,
      quit() {
        throw new Error('unexpected quit');
      },
    }}
  >
    <GridSupport support={gridSupport(transport)}>
      <TerminalWindow
        binary={engine}
        clipboard={{
          canWrite: true,
          readText: async () => '',
          writeText: async (value) => {
            copied = value;
            return true;
          },
        }}
        firstCommand={[
          process.execPath,
          '-e',
          `process.stdin.setRawMode(true);
        process.stdin.on("data", (data) => { if (data.toString() === "q") process.stdout.write("key arrived"); });
        process.stdout.write(${JSON.stringify(fixture)});
        setTimeout(()=>process.exit(0),15000)`,
        ]}
        newWindow={() => {
          throw new Error('unexpected window');
        }}
        onExit={() => {
          failed = true;
        }}
        setTitle={(title) => host.setTitle(title)}
      />
    </GridSupport>
  </MenuHostContext.Provider>,
  transport,
);
function id(name: string) {
  const key = root.nodeId(`terminal-${name}`);
  if (!key) throw new Error(`No ${name} control`);
  return key;
}

const scenes: Record<string, string> = {};
async function until(name: string, ready: () => boolean) {
  const deadline = performance.now() + 4000;
  while (performance.now() < deadline) {
    if (failed) throw new Error(`Host refused a commit during ${name}`);
    const before = seen.length;
    settled = Promise.withResolvers();
    host.simulate({ kind: 'settle' });
    const digest = await settled.promise;
    if (before === seen.length && ready()) {
      scenes[name] = digest;
      return;
    }
    await Bun.sleep(12);
  }
  throw new Error(`No ${name} after ${seen.length} commits`);
}

function click(name: string) {
  host.simulate({ kind: 'click', id: id(name) });
}
const contains = (text: string) => seen.some((line) => line.includes(text));
const timeout = setTimeout(() => {
  host.close();
  throw new Error('Integration check timed out');
}, 14000);
try {
  await until(
    'grid',
    () => contains('"type":"textgrid"') && contains('Approval') && contains('界'),
  );
  const viewport = id('viewport');
  const start = seen.length;
  click('activity');
  await until(
    'activity',
    () => !!root.nodeId('terminal-activity-tab-1') && contains('Apply?') && contains('52%'),
  );
  click('activity-tab-1');
  await until('back', () => !root.nodeId('terminal-activity-panel'));
  if (
    id('viewport') !== viewport ||
    seen.slice(start).some((line) => line.includes('"type":"textgrid"'))
  )
    throw new Error('Changing activity focus replaced terminal rows');
  host.simulate({ kind: 'key', keystroke: flavor() === 'linux' ? 'ctrl-shift-o' : 'cmd-shift-c' });
  await until('output', () => copied.includes('first match') && copied.includes('second match'));
  if (copied.includes('$ test')) throw new Error('Copied the prompt with its output');
  click('find');
  await until('search', () => !!root.nodeId('terminal-find-query'));
  host.simulate({ kind: 'settext', id: id('find-query'), text: 'match' });
  await until('first', () => contains('1 of 2'));
  click('find-older');
  await until('second', () => contains('2 of 2'));
  click('find-close');
  await until('closed', () => !root.nodeId('terminal-find-bar'));
  if (id('viewport') !== viewport)
    throw new Error('Replacing the keyboard target remounted the viewport');
  host.simulate({ kind: 'key', keystroke: 'q' });
  await until('typed', () => contains('key arrived'));
  const prior = seen.length;
  host.simulate({
    kind: 'drag',
    id: id('grid'),
    fromX: 0.001,
    fromY: 0.001,
    toX: 0.23,
    toY: 0.001,
  });
  await until(
    'pointer',
    () => pointer && seen.slice(prior).some((line) => line.includes('"type":"textgrid"')),
  );
  copied = '';
  host.simulate({ kind: 'key', keystroke: flavor() === 'linux' ? 'ctrl-shift-c' : 'cmd-c' });
  await until('selection', () => copied.includes('$ test'));
  if (scenes.grid === scenes.activity || scenes.first === scenes.second)
    throw new Error('Unchanged scene');
  console.log(JSON.stringify({ commits: seen.length, scenes }));
} finally {
  clearTimeout(timeout);
  root.unmount();
  host.close();
  await exited.promise;
}
