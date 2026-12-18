/** A deterministic full-screen process for the PTY. No shell, history or network. */
export function paint(pass: number): string {
  const parts = ['\x1b[2J'];
  for (let y = 0; y < 43; y++) {
    parts.push(`\x1b[${y + 1};1H`);
    for (let column = 0; column < 28; column++) {
      const value = (y * 28 + column + 73 * pass).toString(16).padStart(4, '0');
      parts.push(`\x1b[0;${column % 3 === 0 ? '1;' : ''}3${(column % 6) + 1}m│${value} `);
    }
    parts.push('\x1b[0m界┤');
  }
  return `${parts.join('')}\x1b[43;170H`;
}

if (import.meta.main) process.stdout.write(paint(Number(Bun.argv[2] ?? 0)));
