/** Higher-resolution CPU deltas and macOS memory accounting. Keep each
 * process separate in the archive. Peak values need not be simultaneous. */

import type { Series } from './metrics.ts';
import type { Usage } from './processes.ts';
import { numbers, object, positive } from './validate.ts';

export type Detail = {
  start: string;
  physical: number;
  peak: number;
  instructions: number;
  cycles: number;
};

export function counters(group: Usage[], text: string): Usage[] {
  const lines = text.trim().split('\n');
  if (lines.length !== group.length) throw new Error('Incomplete resource sample');
  return group.map((proc, i) => {
    const fields = lines[i]?.split(' ') ?? [];
    const start = fields.splice(1, 1)[0];
    const [pid, ns, rss, physical, peak, instructions, cycles] = fields.map(Number);
    if (
      fields.length !== 7 ||
      fields.some((n) => !/^\d+$/.test(n) || !Number.isSafeInteger(Number(n))) ||
      proc.pid !== pid ||
      !start ||
      !/^[1-9]\d*$/.test(start) ||
      instructions === undefined ||
      cycles === undefined ||
      ns === undefined ||
      !rss ||
      !physical ||
      !peak ||
      peak < physical
    )
      throw new Error(`Invalid counters for PID ${proc.pid} (${lines[i]})`);
    return {
      ...proc,
      cpu: ns / 1e6,
      rss: rss / 2 ** 20,
      detail: { start, instructions, cycles, physical: physical / 2 ** 20, peak: peak / 2 ** 20 },
    };
  });
}

export function resourceSample(group: Usage[], meter: string) {
  const child = Bun.spawnSync([meter, ...group.map((p) => String(p.pid))]);
  if (!child.success)
    throw new Error(`Cannot read terminal process counters. ${child.stderr.toString().trim()}`);
  return counters(group, child.stdout.toString());
}

export function memory(start: Usage[], end: Usage[]) {
  if (!start.some((item) => item.detail) && !end.some((item) => item.detail)) return {};
  const details = end.map(({ detail }, i) => {
    const old = start[i]?.detail;
    if (!detail || detail.start !== old?.start)
      throw new Error('Process was replaced during the measurement');
    if (
      detail.instructions < old.instructions ||
      detail.cycles < old.cycles ||
      detail.peak < old.peak
    )
      throw new Error('Process counters moved backwards');
    return {
      ...detail,
      instructions: detail.instructions - old.instructions,
      cycles: detail.cycles - old.cycles,
    };
  });
  return {
    instructionsByProcess: details.map((d) => d.instructions),
    cyclesByProcess: details.map((d) => d.cycles),
    rssByProcessMiB: end.map((p) => p.rss),
    footprintByProcessMiB: details.map((d) => d.physical),
    peakFootprintByProcessMiB: details.map((d) => d.peak),
  };
}

function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0);
}

export function resourceSeries(cases: Record<string, unknown>, processes: unknown[]): Series {
  const stats = Object.entries(cases).map(
    ([key, value]) => [key, object(object(value).stats)] as const,
  );
  if (!stats.some(([, row]) => 'footprintByProcessMiB' in row)) return {};
  const count = processes.length;
  if (!count || processes.some((p) => typeof p !== 'string' || !p.length))
    throw new Error('Missing processes');
  const series: Series = {};
  for (const [key, row] of stats) {
    const cpu = numbers(row.byProcess, count, true);
    const rss = numbers(row.rssByProcessMiB, count);
    const memory = numbers(row.footprintByProcessMiB, count);
    const peaks = numbers(row.peakFootprintByProcessMiB, count);
    const cycles = numbers(row.cyclesByProcess, count, true);
    const instructions = numbers(row.instructionsByProcess, count, true);
    if (key === 'steady' || key === 'warm' || key === 'load120') {
      // The ten-second streams let us compare CPU time with work done
      // even when the processor runs at different speeds across launches.
      series[`${key}MillionInstructionsPerSecond`] = [sum(instructions) / 1e7];
      series[`${key}MillionCyclesPerSecond`] = [sum(cycles) / 1e7];
      // The GUI is the Rust host in a Latty launch. Match its role in this
      // launch, since process order can change when PIDs wrap.
      const gui = processes.indexOf('gui');
      if (gui >= 0) {
        if (processes.lastIndexOf('gui') !== gui) throw new Error('Ambiguous GUI process');
        series[`${key}GuiCpuPerSecond`] = [positive(cpu[gui], true) / 10];
        series[`${key}GuiMillionInstructionsPerSecond`] = [positive(instructions[gui], true) / 1e7];
        series[`${key}GuiMillionCyclesPerSecond`] = [positive(cycles[gui], true) / 1e7];
        series[`${key}GuiMiB`] = [positive(rss[gui])];
        series[`${key}GuiFootprintMiB`] = [positive(memory[gui])];
      }
    }
    if (
      Math.abs(sum(cpu) - positive(row.cpuMs, true)) > 1e-6 ||
      Math.abs(sum(rss) - positive(row.rssMiB)) > 1e-6 ||
      memory.some((m, i) => m > (peaks[i] ?? 0))
    )
      throw new Error('Inconsistent process counters');
    series[`${key}FootprintMiB`] = [sum(memory)];
  }
  const end = cases.fast ? 'fast' : cases.rest ? 'rest' : 'tui';
  return { ...series, endFootprintMiB: series[`${end}FootprintMiB`] ?? [] };
}
