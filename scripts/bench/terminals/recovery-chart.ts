/** Fixed archival supplement. User-supplied comparisons omit this section. */
import { recoveryRows } from '../recovery.ts';
import { object } from './validate.ts';

export function recoveryChart(prior: unknown, compiled: unknown) {
  const old = object(prior);
  const next = object(compiled);
  if (old.program !== 'prior' || next.program !== 'aot' || old.cols !== 172 || old.rows !== 43)
    throw new Error('Expected wide original and compiled recovery runs');
  for (const field of [
    'system',
    'kernel',
    'arch',
    'cpu',
    'memoryBytes',
    'cols',
    'rows',
    'probe',
    'counterSource',
    'observerSource',
  ])
    if (!old[field] || old[field] !== next[field]) throw new Error(`Mismatched recovery ${field}`);
  const series = [recoveryRows(prior), recoveryRows(compiled)];
  const last = series.map((rows) => {
    const final = rows.at(-1);
    if (final?.quietSeconds !== 60) throw new Error('Missing one-minute sample');
    return final;
  });
  const charts = (['rssMiB', 'footprintMiB'] as const).map((key) => {
    const title = key === 'rssMiB' ? 'Resident memory' : 'Physical footprint';
    const limit =
      Math.ceil(Math.max(...series.flatMap((rows) => rows.map((row) => row[key]))) / 50) * 50;
    const lines = series.map((rows, i) => {
      const points = rows.map((row) => {
        const time = row.burst === 0 ? 0 : (row.burst - 1) * 15 + 10 + row.quietSeconds;
        return `${time * 2},${(100 - (100 * row[key]) / limit).toFixed(2)}`;
      });
      const color = i ? 'active' : 'late';
      return `<polyline fill="none" stroke="var(--${color})" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" points="${points.join(' ')}"/>`;
    });
    const [before, after] = last.map((r) => r[key].toFixed(1));
    const label = `${title} on a scale from 0 to ${limit} MiB. After one minute of quiet the original used ${before} MiB and the compiled build used ${after} MiB.`;
    return `<section aria-label="${title}"><div class="flex"><b>${title}</b><small>${limit} MiB</small></div><svg role="img" aria-label="${label}" viewBox="0 0 350 100" preserveAspectRatio="none"><rect x="230" width="120" height="100" fill="var(--wash)"/><path d="M0 50H350M230 0V100" stroke="var(--edge)" fill="none"/>${lines.join('')}</svg><div class="flex"><small>0 MiB</small><small>60 s quiet</small></div><p>After a minute, the original used ${before} MiB and compiled Latty used ${after} MiB.</p></section>`;
  });
  return `<details id="recovery"><summary>Memory after eight bursts at 120 Hz</summary>
<p>We kept one 172 × 43 window open per build in a separate test. Each burst lasted ten seconds, followed by five seconds of quiet. Shading marks the final minute without output. Each line joins 28 samples.</p>
<div class="legend"><span><i style="--mark:var(--late)"></i>Original · 1.4</span><span><i style="--mark:var(--active)"></i>Compiled Latty</span></div>
<div class="recovery">${charts.join('')}</div></details>`;
}
