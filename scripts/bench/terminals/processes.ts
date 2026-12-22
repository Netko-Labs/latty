/** Sum CPU and RSS across the terminal's processes. Exclude the workload
 * and its descendants. The external runner and observer are outside this tree. */
import { realpathSync } from 'node:fs';
import { type Detail, memory, resourceSample } from './usage.ts';

export type Usage = {
  pid: number;
  ppid: number;
  cpu: number;
  rss: number;
  path: string;
  detail?: Detail;
};

export function parsePs(text: string): Usage[] {
  const rows: Usage[] = [];
  for (const row of text.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(?:(\d+):)?(\d+):([0-5]\d)\.(\d\d)\s+(\d+)\s+(.+)$/.exec(row);
    if (!m) continue;
    const mins = Number(m[3] ?? 0) * 60 + Number(m[4]);
    const cpu = ((mins * 60 + Number(m[5])) * 100 + Number(m[6])) * 10;
    rows.push({
      pid: Number(m[1]),
      ppid: Number(m[2]),
      cpu,
      rss: Number(m[7]) / 1024,
      path: m[8] ?? '',
    });
  }
  return rows;
}

export function members(all: Usage[], root: number, probe: number) {
  const owned = new Set([root]);
  let found = false;
  for (;;) {
    const was = owned.size;
    for (const proc of all) {
      if (!owned.has(proc.ppid)) continue;
      if (proc.pid === probe) found = true;
      else owned.add(proc.pid);
    }
    if (owned.size === was) break;
  }
  if (!found) throw new Error('Workload outside the expected terminal process tree');
  const selected = all.filter((item) => owned.has(item.pid));
  if (!selected.some((item) => item.pid === root))
    throw new Error('Terminal exited during sampling');
  return selected.sort((a, b) => a.pid - b.pid);
}

export function sample(root: number, probe: number, meter?: string): Usage[] {
  const ps = Bun.spawnSync(['/bin/ps', '-axww', '-o', 'pid=,ppid=,time=,rss=,comm=']);
  if (!ps.success) throw new Error('Cannot sample process usage');
  const group = members(parsePs(ps.stdout.toString()), root, probe);
  return meter ? resourceSample(group, meter) : group;
}

export function guiPid(group: Usage[], host: string | undefined, root: number): number {
  if (!host) return root;
  const candidate = group.find(
    (p) => p.ppid === root && realpathSync(p.path) === realpathSync(host),
  );
  if (!candidate) throw new Error('Could not identify Mirin host');
  return candidate.pid;
}

export function cost(start: Usage[], end: Usage[], elapsedMs: number) {
  if (start.length !== end.length || start.some((item, i) => end[i]?.pid !== item.pid))
    throw new Error('Terminal process group changed during the measurement');
  const cpu = end.map((proc, i) => proc.cpu - (start[i]?.cpu ?? 0));
  if (cpu.some((n) => n < 0)) throw new Error('Process CPU clock moved backwards');
  return {
    elapsedMs,
    cpuMs: cpu.reduce((a, b) => a + b, 0),
    rssMiB: end.reduce((a, p) => a + p.rss, 0),
    byProcess: cpu,
    ...memory(start, end),
  };
}
