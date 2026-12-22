/** Count frame traffic for the same paced program in the active tab and behind it.
 *  bun scripts/bench/visibility.ts [updates] */
import { engineBinary } from '../../app/lib/engine.ts';
import { LineBuffer } from '../../app/lib/lines.ts';
import { applyFrame, EMPTY_SCREEN, parseEngineLine } from '../../app/lib/screen.ts';
import { paint } from './paint.ts';

if (Bun.argv[2] === '--paint') {
  process.stdin.setRawMode(true);
  let pass = 0;
  process.stdout.write('\x1b]0;ready\x07');
  process.stdin.on('data', () => {
    pass++;
    process.stdout.write(`${paint(pass)}\x1b]9;4;1;${pass % 101}\x07\x1b]0;tick${pass}\x07`);
  });
} else {
  const updates = Number(Bun.argv[2] ?? 60);
  if (!Number.isSafeInteger(updates) || updates < 1) throw new Error('Expected a positive count');
  const visible = await run(true, updates);
  const hidden = await run(false, updates);
  if (!visible.frames || hidden.frames || visible.digest !== hidden.digest)
    throw new Error('Hidden frame traffic or a stale restored screen');
  console.log(JSON.stringify({ updates, visible, hidden }, null, 2));
}

async function run(visible: boolean, updates: number) {
  const engine = engineBinary();
  if (!engine) throw new Error('Build the release engine first');
  const child = Bun.spawn(
    [
      engine,
      '--row-templates',
      '--cols',
      '172',
      '--rows',
      '43',
      '--',
      process.execPath,
      import.meta.path,
      '--paint',
    ],
    { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' },
  );
  const watchdog = setTimeout(() => child.kill(), 10000 + updates * 200);
  const lines = new LineBuffer();
  async function* messages() {
    for await (const chunk of child.stdout) {
      for (const line of lines.push(chunk)) {
        const message = parseEngineLine(line);
        if (!message) throw new Error('Unrecognised engine message');
        yield { message, bytes: Buffer.byteLength(line) + 1 };
      }
    }
  }
  const replies = messages();
  let frames = 0;
  let bytes = 0;
  let progress = 0;
  let screen = EMPTY_SCREEN;
  let full = false;
  const send = (line: string) => {
    child.stdin.write(`${line}\n`);
    return child.stdin.flush();
  };
  async function until(target: string) {
    for (;;) {
      const reply = await replies.next();
      if (reply.done) throw new Error(`Engine closed waiting for ${target}`);
      const { message, bytes: length } = reply.value;
      if (message.t === 'frame') {
        full = message.frame.full;
        screen = applyFrame(screen, message.frame);
        frames++;
        bytes += length;
      }
      if (message.t === 'progress') progress++;
      if (message.t === 'title' ? message.title === target : message.t === target) return;
    }
  }
  // A reply on the command pipe follows any frame in the tick which sent the title.
  async function drain() {
    await send('{"t":"running"}');
    await until('running');
  }
  try {
    await until('ready');
    await send(JSON.stringify({ t: 'visibility', visible }));
    await drain();
    frames = 0;
    bytes = 0;
    for (let i = 1; i <= updates; i++) {
      await send('{"t":"key","key":"x","text":"x"}');
      await until(`tick${i}`);
      await drain();
    }
    const counted = { frames, bytes, progress };
    if (progress !== updates) throw new Error('Expected progress for every update');
    if (!visible) {
      await send('{"t":"visibility","visible":true}');
      await until('frame');
      if (!full || frames !== 1) throw new Error('Expected one full refresh on return');
    }
    if (screen.rows !== 43 || !screen.lines.every((row) => row.some((span) => span.s === '界')))
      throw new Error('Incomplete grid');
    const digest = new Bun.CryptoHasher('sha256').update(JSON.stringify(screen)).digest('hex');
    return { ...counted, restoreBytes: bytes - counted.bytes, digest };
  } finally {
    clearTimeout(watchdog);
    await child.stdin.end();
    await child.exited;
  }
}
