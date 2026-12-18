import { expect, test } from 'bun:test';
import {
  type Activity,
  atPrompt,
  commandResult,
  decodeActivity,
  dismissed,
  headline,
  type ProgramReport,
  program,
  QUIET,
  report,
  stateLabel,
} from '../lib/activity.ts';
import { parseEngineLine } from '../lib/screen.ts';
import {
  addTab,
  closeTab,
  dismissAll,
  jumpUnread,
  NO_TABS,
  newTab,
  ring,
  selectTab,
  type Tabs,
  updateTab,
  withActivity,
} from '../lib/tabs.ts';

const base: ProgramReport = {
  t: 'status',
  id: '',
  state: 'working',
  app: '',
  title: '',
  message: '',
  kind: null,
  percent: null,
};
const withReport = (records: Activity, props: Partial<ProgramReport>) =>
  report(records, { ...base, ...props });

test('program reports replace fields and inherit the nearest current program', () => {
  const root = withReport(QUIET, { app: 'runner' });
  const parent = withReport(root, { id: 'task', app: 'test', title: 'test suite' });
  const child = withReport(parent, {
    id: 'task/1/check',
    state: 'blocked',
    kind: 'permission',
    percent: 37,
  });
  const blocked = headline(child);
  if (!blocked) throw new Error('expected a blocked job');
  expect(stateLabel(blocked)).toBe('Approval 37%');
  expect(program(child, blocked)).toBe('test');
  const replaced = withReport(child, { id: 'task' });
  expect(replaced.get('task')?.title).toBe('');
  expect(program(replaced, blocked)).toBe('runner');
  expect(withReport(replaced, { id: 'task' })).toBe(replaced);
  const retained = withReport(replaced, { id: 'tasks' });
  const cleared = withReport(retained, { state: 'clear', id: 'task' });
  expect([...cleared.keys()]).toEqual(['', 'tasks']);
  expect(withReport(cleared, { state: 'clear' })).toBe(QUIET);
});

test('OSC progress and notices coexist with a named agent and never become shell input', () => {
  const working = withReport(QUIET, { app: 'helper' });
  const progress = report(working, { t: 'progress', state: 'working', percent: 10 });
  const stopped = report(progress, { t: 'progress', state: 'paused', percent: null });
  expect(headline(stopped)?.state).toBe('paused');
  const notice = report(stopped, { t: 'notice', title: 'Tests', body: 'read results' });
  const failed = withReport(notice, { id: 'job', state: 'error' });
  const nextPrompt = atPrompt(failed);
  expect([...nextPrompt.keys()]).toEqual(['@notice', 'job']);
  expect(dismissed(nextPrompt)).toBe(QUIET);
  expect(dismissed(working)).toBe(working);
  expect(report(progress, { t: 'progress', state: 'clear', percent: null }).get('')?.app).toBe(
    'helper',
  );
});

test('finite storage evicts the least recently reported task even when that is the root', () => {
  let records = withReport(QUIET, {});
  for (let index = 0; index < 255; index++) records = withReport(records, { id: String(index) });
  expect(records.size).toBe(256);
  records = withReport(records, { id: '0' });
  records = withReport(records, { id: 'next' });
  expect(records.has('')).toBe(false);
  expect(records.has('0')).toBe(true);
  records = withReport(records, { id: 'more' });
  expect(records.has('1')).toBe(false);
  expect(records.size).toBe(256);
});

test('untrusted activity text is bounded in bytes, scrubbed, and cannot address the wrong job', () => {
  for (const id of [
    '/a',
    'child/',
    'a//b',
    'ab c',
    '@notice',
    'hello*',
    'a'.repeat(33),
    'a/b/c/d/e/f/g/h/i',
    ['a'.repeat(32), 'b'.repeat(32), 'c'.repeat(32), 'd'.repeat(32)].join('/'),
  ]) {
    expect(decodeActivity({ ...base, id })).toBeNull();
  }
  for (const invalid of [
    { title: '界'.repeat(65) },
    { message: 'é'.repeat(1025) },
    { state: 'execute' },
    { id: 0 },
  ]) {
    expect(parseEngineLine(JSON.stringify({ ...base, ...invalid }))).toBeNull();
  }
  expect(
    decodeActivity({
      ...base,
      state: 'done',
      kind: 'auth',
      percent: 101,
      app: 'not valid!',
      message: 'a\u202Eb\u0007c\r\nd',
    }),
  ).toEqual({ ...base, state: 'done', message: 'a b c  d' });
  expect(decodeActivity({ ...base, state: 'blocked', kind: 'question', percent: 0 })).toMatchObject(
    { kind: 'question', percent: 0 },
  );
  expect(decodeActivity({ t: 'progress', state: 'strange' })).toBeNull();
  expect(decodeActivity({ t: 'notice', body: 1 })).toBeNull();
});

test('ordinary quick commands stay quiet while failures and slower completions are discoverable', () => {
  expect(commandResult(QUIET, 0, 4999)).toBe(QUIET);
  expect(headline(commandResult(QUIET, 1, 1))?.state).toBe('error');
  expect(headline(commandResult(QUIET, 0, 7000))?.message).toBe('7s elapsed');
});

test('jump to the latest unread request and clean up cleared or closed tabs', () => {
  const post = (tabs: Tabs, id: number, state: ProgramReport['state']) =>
    updateTab(tabs, id, (tab) => withActivity(tabs, tab, withReport(tab.activity, { state })));
  let tabs = addTab(addTab(addTab(NO_TABS, newTab(1)), newTab(2)), newTab(3));
  tabs = post(tabs, 1, 'blocked');
  tabs = post(tabs, 2, 'done');
  tabs = post(tabs, 3, 'error');
  expect(jumpUnread(tabs).active).toBe(2);
  expect(jumpUnread(jumpUnread(tabs)).active).toBe(1);
  expect(jumpUnread(post(tabs, 2, 'clear')).active).toBe(1);
  expect(jumpUnread(closeTab(tabs, 2)).active).toBe(1);
  expect(jumpUnread(post(post(tabs, 2, 'working'), 1, 'clear')).active).toBe(3);
  const read = dismissAll(tabs);
  expect(dismissAll(read)).toBe(read);
  expect(jumpUnread(read)).toBe(read);
  expect(jumpUnread(ring(read, 1)).active).toBe(1);
  expect(read.list[0]?.activity.get('')?.state).toBe('blocked');
});

test('a repeated bell or notice identifies a new event even with the same message', () => {
  const tabs = addTab(addTab(addTab(NO_TABS, newTab(1)), newTab(2)), newTab(3));
  const rang = ring(ring(ring(tabs, 1), 2), 1);
  expect(jumpUnread(rang).active).toBe(1);
  const notice = { t: 'notice', title: 'CI', body: 'Ready' } as const;
  const post = (state: Tabs) =>
    updateTab(state, 1, (tab) => withActivity(state, tab, report(tab.activity, notice)));
  const read = selectTab(jumpUnread(post(tabs)), 3);
  expect(jumpUnread(read)).toBe(read);
  expect(jumpUnread(post(read)).active).toBe(1);
});

test('a heartbeat for an acknowledged request stays read when other jobs report', () => {
  let tabs = addTab(addTab(NO_TABS, newTab(1)), newTab(2));
  const post = (event: Partial<ProgramReport>) => {
    tabs = updateTab(tabs, 1, (tab) => withActivity(tabs, tab, withReport(tab.activity, event)));
  };
  const request = { id: 'build', state: 'blocked', kind: 'question', message: 'Retry?' } as const;
  post(request);
  tabs = dismissAll(tabs);
  post({ id: 'tests', percent: 33 });
  post(request);
  expect(jumpUnread(tabs)).toBe(tabs);
  expect(Array.from(tabs.list[0]?.activity.keys() ?? [])).toEqual(['tests', 'build']);
  post({ ...request, message: 'Check failed. Retry?' });
  expect(jumpUnread(tabs).active).toBe(1);
});

test('consecutive commands with the same exit status can each raise attention', () => {
  const fail = (tabs: Tabs) =>
    updateTab(tabs, 1, (tab) => withActivity(tabs, tab, commandResult(tab.activity, 1, 20)));
  const tabs = fail(addTab(addTab(NO_TABS, newTab(1)), newTab(2)));
  const seen = selectTab(jumpUnread(tabs), 2);
  expect(jumpUnread(seen)).toBe(seen);
  expect(jumpUnread(fail(seen)).active).toBe(1);
});

test('clearing one request preserves the age of every other unseen request and bell', () => {
  const tabs = addTab(addTab(addTab(NO_TABS, newTab(1)), newTab(2)), newTab(3));
  const post = (state: Tabs, id: number, job: string, value: 'blocked' | 'working' | 'clear') =>
    updateTab(state, id, (tab) =>
      withActivity(state, tab, withReport(tab.activity, { id: job, state: value })),
    );
  const first = post(tabs, 1, 'first', 'blocked');
  for (const initial of [first, ring(tabs, 1)]) {
    const second = post(initial, 2, 'second', 'blocked');
    const third = post(second, 1, 'third/leaf', 'blocked');
    expect(jumpUnread(third).active).toBe(1);
    const cleared = post(third, 1, 'third', 'clear');
    expect(jumpUnread(cleared).active).toBe(2);
    expect(jumpUnread(jumpUnread(cleared)).active).toBe(1);
  }
  const read = dismissAll(first);
  const next = post(read, 1, 'another', 'blocked');
  const resolved = post(next, 1, 'another', 'working');
  expect(jumpUnread(resolved)).toBe(resolved);
});
