import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { INPUTS, inputPlan } from './input-timing.ts';
import { scheduledFrames } from './markers.ts';
import { cost, guiPid, sample } from './processes.ts';
import { type Binary, launch, ROOT } from './programs.ts';
import { STREAM_FRAMES, streamPlan } from './stream-timing.ts';

const parser = ['idle', 'queries', 'plain', 'logs', 'tui'];

// Eight ten-second bursts with a five-second pause after each. Keep
// measuring for another 55 seconds with no new terminal output.
export function recoveryPhases() {
  return [
    'idle',
    ...Array.from({ length: 8 }, () => ['load120', 'rest']).flat(),
    ...Array<string>(11).fill('rest'),
  ].map((phase, index) => `${index}-${phase}`);
}

export type Options = {
  mode: string;
  observer?: string;
  meter?: string;
  cols: number;
  rows: number;
};

function checkChild(child: Bun.Subprocess, name: string) {
  if (child.exitCode !== null || child.signalCode !== null)
    throw new Error(`${name} exited before reporting results`);
}

async function cleanup(child?: Bun.Subprocess) {
  if (!child) return;
  await Promise.race([child.exited, Bun.sleep(2200)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    await Promise.race([child.exited, Bun.sleep(1500)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await child.exited;
  }
}

export async function trial(target: Binary, settings: Options) {
  const dir = mkdtempSync(join(tmpdir(), 'latty-test-'));
  const path = (name: string) => join(dir, name);
  const appLog = Bun.file(path('terminal.log'));
  const touch = (name: string) => writeFileSync(path(name), '');
  const recovery = settings.mode === 'recovery';
  const both = settings.mode.includes('busy-both');
  const visual = ['keys', 'busy', ...(both ? ['busy120'] : []), 'rows', 'screen', 'fast'];
  const input = inputPlan(settings.mode);
  const stream = streamPlan(settings.mode);
  const posted = input ?? stream;
  const phases = recovery
    ? recoveryPhases()
    : (posted ?? [
        ...(settings.mode.includes('parser') ? parser : []),
        ...(settings.mode.includes('steady')
          ? ['warm', 'steady', ...(settings.mode.includes('load120') ? ['load120', 'rest'] : [])]
          : []),
        ...(settings.mode.includes('visual') ? visual : []),
      ]);
  let observer: Bun.Subprocess | undefined;
  let app: Bun.Subprocess | undefined;
  const waitFor = async (name: string, limit = 18000) => {
    const until = performance.now() + limit;
    while (!existsSync(path(name))) {
      const problem = path('failure.json');
      if (existsSync(problem))
        throw new Error(`PTY probe stopped. ${(await Bun.file(problem).text()).slice(0, 200)}`);
      if (app) checkChild(app, 'Terminal');
      if (observer) checkChild(observer, 'Window observer');
      if (performance.now() >= until) throw new Error(`Timed out waiting for ${name}`);
      await Bun.sleep(5);
    }
  };
  try {
    writeFileSync(path('mode'), settings.mode);
    writeFileSync(path('grid'), `${settings.cols}x${settings.rows}`);
    const { args, env } = launch(target, dir, settings.cols, settings.rows);
    const started = Date.now();
    app = Bun.spawn(args, { env, cwd: ROOT, stdin: 'ignore', stdout: 'ignore', stderr: appLog });
    await waitFor('ready.json');
    const {
      cols,
      rows,
      count,
      frames,
      pid,
      wall,
      phases: announced,
    } = await Bun.file(path('ready.json')).json();
    if (cols !== settings.cols || rows !== settings.rows)
      throw new Error(`Grid was ${cols}×${rows}, expected ${settings.cols}×${settings.rows}`);
    const quick = settings.mode.includes('quick');
    if (
      !Number.isSafeInteger(pid) ||
      pid <= 1 ||
      !Number.isSafeInteger(wall) ||
      wall < started ||
      wall > Date.now() + 20 ||
      count !== (stream ? 0 : input ? INPUTS : quick ? 6 : 30) ||
      frames !== (stream ? STREAM_FRAMES : input ? 0 : scheduledFrames(settings.mode)) ||
      JSON.stringify(phases) !== JSON.stringify(announced)
    )
      throw new Error('Invalid workload configuration');
    const readyMs = wall - started;
    const root = app.pid;
    const group = () => sample(root, pid, settings.meter);
    // During startup the GUI can still be mapping its resources. Only
    // process identity is needed to give the correct window focus.
    const gui = guiPid(sample(root, pid), target.latty?.host, app.pid);
    if (settings.observer) {
      const focus = Bun.spawnSync([settings.observer, String(gui), '--activate'], {
        stderr: 'inherit',
      });
      if (!focus.success) throw new Error('Cannot activate the benchmark window');
    }
    // Let the initial window, focus animations and font setup finish.
    await Bun.sleep(quick ? 500 : 1250);
    const initial = group();
    if (guiPid(initial, target.latty?.host, app.pid) !== gui)
      throw new Error('GUI changed after launch');
    const processes = initial.map((p) =>
      p.pid === gui
        ? 'gui'
        : p.pid === app?.pid
          ? 'driver'
          : target.latty
            ? 'engine'
            : basename(p.path),
    );
    const cases: Record<string, unknown> = {};
    for (const name of phases) {
      if (name === 'keys' || (posted && !observer)) {
        if (!settings.observer) throw new Error('Missing macOS window observer');
        const args = [settings.observer, String(gui), String(count), dir, String(frames)];
        if (both) args.push('--both');
        if (posted) args.push(stream ? '--stream' : '--input', posted.join(','));
        observer = Bun.spawn(args, {
          stdin: 'ignore',
          stdout: 'ignore',
          stderr: 'inherit',
        });
        await waitFor('observing');
        await Bun.sleep(170);
      }
      const before = group();
      if (
        before.length !== initial.length ||
        before.some(
          (p, i) => p.pid !== initial[i]?.pid || p.detail?.start !== initial[i]?.detail?.start,
        )
      )
        throw new Error('Terminal process group changed between phases');
      const then = performance.now();
      touch(`${name}.go`);
      await waitFor(`${name}.json`, 25000);
      // Include the end of the render pipeline after each bulk write.
      if (['plain', 'logs', 'tui'].includes(name)) await Bun.sleep(260);
      const elapsed = performance.now() - then;
      const end = group();
      if (settings.observer && (recovery || ['warm', 'steady', 'load120', 'rest'].includes(name))) {
        const foreground = Bun.spawnSync([settings.observer, String(gui), '--check-active'], {
          stderr: 'inherit',
        });
        if (!foreground.success) throw new Error('Sustained output needs the foreground window');
      }
      const stats = cost(before, end, elapsed);
      const data: unknown = await Bun.file(path(`${name}.json`)).json();
      cases[name] = { stats, data };
    }
    await waitFor('done.json');
    let display: unknown;
    if (observer) {
      touch('finish');
      await cleanup(observer);
      if (observer.exitCode !== 0) throw new Error('Window observation failed');
      display = await Bun.file(path('display.json')).json();
    }
    touch('close.go');
    await cleanup(app);
    if (app.exitCode !== 0) throw new Error('Terminal did not exit cleanly');
    return {
      program: target.name,
      version: target.version,
      cols,
      rows,
      count,
      frames,
      readyMs,
      processes,
      cases,
      display,
    };
  } catch (error) {
    if (await appLog.exists()) {
      const tail = (await appLog.slice(-800).text()).trim();
      if (tail) console.error(tail);
    }
    throw error;
  } finally {
    // Stop any input first. Only these processes and this scratch home belong to us.
    if (observer) {
      touch('finish');
      await cleanup(observer);
    }
    if (app) {
      touch('close.go');
      await cleanup(app);
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
