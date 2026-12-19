import { expect, test } from 'bun:test';
import { launchPaths, windowCommand } from '../launch.ts';

test('compiled windows use the folder of the executable, including spaces', () => {
  const exe = '/path with spaces/bin/latty';
  expect(launchPaths('/$bunfs/root', exe)).toEqual({
    integration: '/path with spaces/bin/integration',
    host: '/path with spaces/bin/mirin-metal-host',
    engines: ['/path with spaces/bin/latty-engine'],
  });
  expect(windowCommand(['--host', '/my host'], exe, null)).toEqual([exe, '--host', '/my host']);
});

test('development launches keep the original entry and release/debug lookup order', () => {
  expect(launchPaths('/work/latty')).toEqual({
    integration: '/work/latty/integration',
    host: '/work/mirin/crates/mirin-metal/target/release/mirin-metal-host',
    engines: ['/work/latty/target/release/latty-engine', '/work/latty/target/debug/latty-engine'],
  });
  expect(windowCommand([], '/bin/bun', '/work/latty/app/main.tsx')).toEqual([
    '/bin/bun',
    '/work/latty/app/main.tsx',
  ]);
});
