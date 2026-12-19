/** Launch one isolated process. No saved workspaces, personal shell or installed plugins. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dir, '../../..');
export const PROBE = join(ROOT, 'target/release/examples/terminal_probe');
export const PROGRAMS = [
  'latty',
  'base',
  'ghostty',
  'alacritty',
  'wezterm',
  'rio',
  'aot',
  'prior',
] as const;
export type Program = (typeof PROGRAMS)[number];

export function program(name: string): Program {
  const id = PROGRAMS.find((p) => p === name);
  if (!id) throw new Error(`Unknown terminal ${name}`);
  return id;
}

// Position balance for every N rounds. Reverse the design in a second block
// for odd N. With two builds this is AB, BA, AB, BA.
export function order(names: Program[], index: number): Program[] {
  const count = names.length;
  const ids = names.map((_, i) => {
    const shift = i % 2 ? (i + 1) / 2 : count - i / 2;
    return names[(index + shift) % count] as Program;
  });
  return count % 2 && Math.floor(index / count) % 2 ? ids.reverse() : ids;
}

function version(app: string, name: Program): string {
  const config = join(app, 'Contents/Info.plist');
  if (!existsSync(config)) throw new Error(`Missing application ${app}`);
  if (name === 'wezterm') {
    const version = Bun.spawnSync([join(app, 'Contents/MacOS/wezterm'), '--version']);
    if (version.success)
      return version.stdout
        .toString()
        .trim()
        .replace(/^wezterm /, '');
  }
  return Bun.spawnSync(['/usr/bin/plutil', '-extract', 'CFBundleShortVersionString', 'raw', config])
    .stdout.toString()
    .trim();
}

// Latty uses its real 760 × 480 window unless overridden. Rio
// takes logical pixels even for the default grid. Keep these dimensions in
// the run header and check the actual cell counts from inside the PTY.
export function pixelSize(input: string) {
  const m = /^(\d+)x(\d+)$/.exec(input);
  const width = Number(m?.[1]),
    height = Number(m?.[2]);
  if (![width, height].every((n) => Number.isSafeInteger(n) && n >= 200 && n <= 8192))
    throw new Error('Expected logical window size such as 1400x840');
  return { width, height };
}

export function binary(name: Program, apps: string) {
  const fallback = (file: string) => resolve(ROOT, file);
  const size = () =>
    process.env.LATTY_BENCH_SIZE ? pixelSize(process.env.LATTY_BENCH_SIZE) : undefined;
  const baseApp = name === 'base' ? process.env.LATTY_BASE_AOT : undefined;
  if (name === 'aot' || baseApp) {
    const exe = resolve(baseApp ?? process.env.LATTY_AOT ?? fallback('target/app/latty'));
    const host = resolve(
      (baseApp ? process.env.LATTY_BASE_HOST : process.env.LATTY_METAL_HOST) ??
        join(dirname(exe), 'mirin-metal-host'),
    );
    const engine = resolve(
      (baseApp ? process.env.LATTY_BASE_ENGINE : process.env.LATTY_ENGINE) ??
        join(dirname(exe), 'latty-engine'),
    );
    if (![exe, host, engine].every((path) => existsSync(path)))
      throw new Error('Run bun run build:app first');
    return {
      name,
      bounds: size(),
      exe,
      version: 'Latty (compiled)',
      latty: { host, engine, entry: null },
    };
  }
  if (name === 'latty' || name === 'base' || name === 'prior') {
    const before = name !== 'latty';
    // Keep the earlier app, host and engine identical when measuring a
    // runtime upgrade. Only the executable and its version should differ.
    const runtime = name === 'prior' ? process.env.LATTY_PRIOR_BUN : process.execPath;
    if (!runtime) throw new Error('Set LATTY_PRIOR_BUN to the earlier Bun executable');
    const exe = resolve(runtime);
    let bunVersion: string = Bun.version;
    if (name === 'prior') {
      const version = Bun.spawnSync([exe, '--version']);
      bunVersion = version.stdout.toString().trim();
      if (!version.success || !/^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(bunVersion))
        throw new Error('Could not identify the earlier Bun runtime');
    }
    const engine = before
      ? process.env.LATTY_BASE_ENGINE
      : (process.env.LATTY_ENGINE ?? fallback('target/release/latty-engine'));
    if (!engine) throw new Error('Set LATTY_BASE_ENGINE to compare an earlier engine');
    const host =
      (before ? process.env.LATTY_BASE_HOST : null) ??
      process.env.LATTY_METAL_HOST ??
      fallback('../mirin/crates/mirin-metal/target/release/mirin-metal-host');
    const entry =
      before && process.env.LATTY_BASE_APP
        ? resolve(process.env.LATTY_BASE_APP)
        : fallback('app/main.tsx');
    for (const path of [engine, host, entry]) {
      if (!existsSync(path)) throw new Error(`Build or specify ${path}`);
    }
    return {
      name,
      bounds: size(),
      exe,
      version: `Latty (Bun ${bunVersion})`,
      latty: { entry, engine: resolve(engine), host: resolve(host) },
    };
  }
  const [bundle, exec] = {
    ghostty: ['Ghostty', 'ghostty'],
    alacritty: ['Alacritty', 'alacritty'],
    wezterm: ['WezTerm', 'wezterm-gui'],
    rio: ['rio', 'rio'],
  }[name] as [string, string];
  const app = join(apps, `${bundle}.app`);
  const bounds =
    name === 'rio'
      ? pixelSize(`${process.env.LATTY_RIO_WIDTH ?? 752}x${process.env.LATTY_RIO_HEIGHT ?? 400}`)
      : undefined;
  return {
    name,
    bounds,
    exe: join(app, 'Contents/MacOS', exec),
    version: version(app, name),
    latty: null,
  };
}

export type Binary = ReturnType<typeof binary>;

export function launch(target: Binary, dir: string, cols: number, rows: number) {
  const { exe, latty, name } = target;
  const config = join(dir, '.config');
  mkdirSync(join(config, 'rio'), { recursive: true });
  const env: Record<string, string> = {
    HOME: dir,
    LANG: 'en_US.UTF-8',
    SHELL: '/bin/sh',
    NODE_ENV: 'production',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: join(dir, '.cache'),
    XDG_DATA_HOME: join(dir, '.local/share'),
    LATTY_INTEGRATION: '0',
  };
  const args = [exe];
  if (latty) {
    env.LATTY_ENGINE = latty.engine;
    env.LATTY_METAL_HOST = latty.host;
    if (target.bounds) {
      // The host reads MIRIN_METAL_SIZE at launch. Replace the wrapper
      // in place so process accounting and the GUI owner stay identical.
      const wrapper = join(dir, 'size-host');
      writeFileSync(
        wrapper,
        '#!/bin/sh\nexport MIRIN_METAL_SIZE="$LATTY_BENCH_SIZE"\nexec "$LATTY_BENCH_HOST" "$@"\n',
        { mode: 0o700 },
      );
      env.LATTY_METAL_HOST = wrapper;
      env.LATTY_BENCH_HOST = latty.host;
      env.LATTY_BENCH_SIZE = `${target.bounds.width}x${target.bounds.height}`;
    }
    if (latty.entry) args.push(latty.entry);
    args.push('-e');
  } else if (name === 'ghostty') {
    args.push(
      '--config-default-files=false',
      '--window-save-state=never',
      '--shell-integration=none',
      '--auto-update=off',
      '--quit-after-last-window-closed=true',
      `--window-width=${cols}`,
      `--window-height=${rows}`,
      '--font-size=13',
      '--font-family=Menlo',
      '-e',
    );
  } else if (name === 'alacritty') {
    const file = join(config, 'alacritty.toml');
    writeFileSync(
      file,
      '[window]\ndimensions={columns=' +
        cols +
        ',lines=' +
        rows +
        '}\n[font]\nsize=13\nnormal={family="Menlo"}\n',
    );
    args.push('--config-file', file, '-e');
  } else if (name === 'wezterm') {
    const file = join(config, 'wezterm.lua');
    writeFileSync(
      file,
      'local wezterm=require("wezterm")\nreturn {initial_cols=' +
        cols +
        ',initial_rows=' +
        rows +
        ',font_size=13,font=wezterm.font("Menlo"),check_for_updates=false,exit_behavior="Close",enable_tab_bar=false}\n',
    );
    args.push('--config-file', file, 'start', '--no-auto-connect', '--always-new-process', '--');
  } else {
    // Rio uses logical pixels. The driver rejects a mismatched grid, including after a resize.
    if (!target.bounds) throw new Error('Missing Rio dimensions');
    const { width, height } = target.bounds;
    writeFileSync(
      join(config, 'rio/config.toml'),
      `[window]\nwidth=${width}\nheight=${height}\n[fonts]\nsize=13\nfamily="Menlo"\n`,
    );
    args.push('-e');
  }
  args.push(PROBE, dir);
  return { args, env };
}
