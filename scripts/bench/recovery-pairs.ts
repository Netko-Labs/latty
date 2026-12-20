/** Compare repeated 120 Hz bursts in two compiled builds. Preserve each
 * launch and compare the same phase of each window's lifetime. */
import { recoveryRows } from './recovery.ts';
import { archive, parseArchive } from './terminals/archive.ts';
import { requireMatch } from './terminals/cohort.ts';
import { median } from './terminals/metrics.ts';
import { object, positive } from './terminals/validate.ts';

const mode = 'recovery-pairs';

function sample(input: unknown) {
  const run = object(input);
  const build = object(run.build);
  if (build.compiled !== true || typeof run.version !== 'string' || build.version !== run.version)
    throw new Error('Expected compiled Latty');
  for (const hash of [
    build.executable,
    build.engine,
    build.host,
    run.probe,
    run.counterSource,
    run.observerSource,
  ]) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error('Missing binary or instrument digest');
  }
  const rows = recoveryRows(run);
  const gui = Array.isArray(run.processes) ? run.processes.indexOf('gui') : -1;
  const steps = Object.values(object(run.cases));
  const bytes = positive(object(object(steps[1]).data).bytes);
  const start = Date.parse(String(run.start));
  const finish = Date.parse(String(run.finish));
  if (!(start < finish)) throw new Error('Missing recovery timestamps');
  return {
    run,
    build,
    bytes,
    start,
    finish,
    rows: rows.map((row, i) => {
      const { byProcess, rssByProcessMiB, footprintByProcessMiB, elapsedMs } = object(
        object(steps[i]).stats,
      );
      if (
        !Array.isArray(byProcess) ||
        !Array.isArray(rssByProcessMiB) ||
        !Array.isArray(footprintByProcessMiB)
      )
        throw new Error('Missing host counters');
      const duration = row.burst && row.quietSeconds === 0 ? 10 : positive(elapsedMs) / 1000;
      return {
        ...row,
        hostMs: positive(byProcess[gui], true) / duration,
        hostRss: positive(rssByProcessMiB[gui]),
        hostFootprint: positive(footprintByProcessMiB[gui]),
      };
    }),
  };
}

export function recoveryPairs(input: unknown) {
  const report = object(input);
  const trials = report.trials;
  if (report.mode !== mode || !Array.isArray(trials) || trials.length !== 4)
    throw new Error('Expected four ordered recovery runs');
  const sessions = trials.map(sample);
  const [first, second, third, fourth] = sessions;
  if (!first || !second || !third || !fourth) throw new Error('Missing run');
  const order = sessions.map(({ run }) => run.program);
  if (order[0] !== 'aot' && order[0] !== 'base') throw new Error('Missing starting build');
  const next = order[0] === 'aot' ? 'base' : 'aot';
  requireMatch(order, [order[0], next, next, order[0]], 'launch order');
  requireMatch(first.build, fourth.build, 'first build');
  requireMatch(second.build, third.build, 'second build');
  let end = 0;
  for (const session of sessions) {
    if (session.start < end) throw new Error('Overlapping recovery sessions');
    end = session.finish;
    for (const key of [
      'system',
      'kernel',
      'arch',
      'cpu',
      'memoryBytes',
      'probe',
      'counterSource',
      'observerSource',
      'cols',
      'rows',
    ])
      requireMatch(session.run[key], first.run[key], key);
    requireMatch(session.bytes, first.bytes, 'burst bytes');
  }
  // Group by launch, never by burst. The eight loads share one process.
  const compare = (name: string) => {
    const runs = sessions.filter(({ run }) => run.program === name);
    return first.rows.map(({ burst, quietSeconds }, i) => {
      const value = (key: keyof (typeof runs)[number]['rows'][number]) =>
        median(runs.map((s) => positive(s.rows[i]?.[key], true)));
      return {
        burst,
        quietSeconds,
        cpu: value('cpuMsPerSecond'),
        hostCpu: value('hostMs'),
        rss: value('rssMiB'),
        hostRss: value('hostRss'),
        footprint: value('footprintMiB'),
        hostFootprint: value('hostFootprint'),
      };
    });
  };
  return { base: compare('base'), aot: compare('aot') };
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  if (args[0] === '--check' && args[1] && args.length === 2) {
    const result = recoveryPairs(parseArchive(await Bun.file(args[1]).text()));
    for (const [name, rows] of Object.entries(result)) {
      console.log(name, '· median of two windows · CPU in ms/s · memory in MiB');
      console.table(
        rows.map((row) =>
          Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v.toFixed(2))])),
        ),
      );
    }
  } else {
    if (args.length !== 4)
      throw new Error('Pass four JSON runs in launch order, or --check followed by an archive');
    const trials: unknown[] = await Promise.all(args.map((file) => Bun.file(file).json()));
    const data = { mode, trials };
    recoveryPairs(data);
    process.stdout.write(archive(data));
  }
}
