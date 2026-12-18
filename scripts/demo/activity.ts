/**
 * Run in a Latty tab. This is a simulated build. It never runs a command,
 * contacts a service, reads a file or applies the changes it describes.
 */
const report = (fields: string, message: string) => {
  // Program-controlled text goes in the encoded field, outside the OSC grammar.
  const encoded = Buffer.from(message).toString('base64');
  process.stdout.write(`\x1b]7501;${fields}:msg=${encoded}\x07`);
};

const clear = () => process.stdout.write('\x1b]7501;state=clear\x07');
process.once('SIGINT', () => {
  clear();
  process.exit(130);
});

console.log('Latty demo · switch to another tab, then open Activity.');
report('state=working:app=example', 'Checking the example build');
for (const percent of [10, 40, 80, 100]) {
  report(`id=tests:state=working:progress=${percent}`, 'Running the test suite');
  console.log(`tests  ${percent}%`);
  await Bun.sleep(900);
}
report('id=tests:state=done', 'All tests passed');
report('id=review:state=blocked:kind=question', 'Show the build summary?');
console.log('Show the build summary? [y/N]');
for await (const answer of console) {
  if (answer.trim().toLowerCase() === 'y') console.log('24 tests passed · 0 failed');
  break;
}
clear();
report('state=done:app=example', 'Review complete');
console.log('Done. Use Mark read in Activity to dismiss the result.');

export {};
