/** The first tab in smoke.tsx. The test signals us once the second tab is in front. */
import { existsSync } from 'node:fs';

const token = Bun.argv[2];
if (!token) throw new Error('Expected a path from the test driver');
const fixture = [
  '\x1b]133;A\x07$ \x1b]133;B\x07test\r\n\x1b]133;C;cmdline_url=test\x07',
  'first match\r\nsecond match 界 👩‍💻\r\n\x1b]133;D;0\x07',
  '\x1b]7501;state=working:progress=45:app=runner\x07',
  '\x1b]7501;id=worker:state=blocked:kind=permission:msg=QXBwbHk/\x07',
  '\x1b]9;4;1;52\x07',
].join('');

process.stdin.setRawMode(true);
process.stdin.on('data', (data) => {
  if (data.toString() === 'q') process.stdout.write('key arrived');
  if (data.toString() === 'y') process.stdout.write('answer arrived');
});
setTimeout(() => process.exit(0), 30000);
process.stdout.write(fixture);

while (!existsSync(token)) await Bun.sleep(15);
process.stdout.write(
  '\r\nhidden update\r\n\x1b]7501;id=worker:state=blocked:kind=question:msg=UmV0cnk/\x07',
);
