/** A deterministic full-screen process for the PTY. No shell, history or network. */
export function digits(y: number, column: number, pass: number, mixed: boolean): string {
  // The mixed pattern follows terminal_probe/workload.rs, with a
  // two-column character after each six-cell run of ordinary text.
  const n = mixed ? (y + 1) * 17 + column + 71 * pass : y * 28 + column + 73 * pass;
  return (n & 0xffff).toString(16).padStart(4, '0');
}

export function paint(pass: number, mixed = false): string {
  const parts = ['\x1b[2J'];
  for (let y = 0; y < 43; y++) {
    parts.push(`\x1b[${y + 1};1H`);
    for (let column = 0; column < (mixed ? 21 : 28); column++) {
      const value = digits(y, column, pass, mixed);
      if (mixed) {
        parts.push(`\x1b[0;3${((y + 1 + column) % 6) + 1}m│${value} 界`);
        continue;
      }
      parts.push(`\x1b[0;${column % 3 === 0 ? '1;' : ''}3${(column % 6) + 1}m│${value} `);
    }
    parts.push(mixed ? '\x1b[0m\x1b[K' : '\x1b[0m界┤');
  }
  return `${parts.join('')}\x1b[43;170H`;
}

if (import.meta.main)
  process.stdout.write(paint(Number(Bun.argv[2] ?? 0), Bun.argv.includes('--mixed')));
