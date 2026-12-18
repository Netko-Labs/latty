/** Application reports belong to one terminal. They are plain text. They can
 * neither grant permission nor ask the app to send a command back. */
export interface ProgramReport {
  t: 'status';
  id: string;
  app: string;
  title: string;
  message: string;
  state: 'idle' | 'working' | 'blocked' | 'done' | 'error' | 'clear';
  kind: 'permission' | 'question' | 'auth' | null;
  percent: number | null;
}

export type ActivityEvent =
  | ProgramReport
  | { t: 'progress'; state: 'working' | 'paused' | 'error' | 'clear'; percent: number | null }
  | { t: 'notice'; title: string; body: string };

export interface Entry {
  id: string;
  app: string;
  title: string;
  message: string;
  state: Exclude<ProgramReport['state'], 'clear'> | 'paused' | 'notice';
  kind: ProgramReport['kind'];
  percent: number | null;
}

export type Activity = ReadonlyMap<string, Entry>;
export const QUIET: Activity = new Map();
const MAX_RECORDS = 256;
const SEGMENT = /^[A-Za-z0-9_.+-]{1,32}$/;
const VALID_ID = /^[A-Za-z0-9_.+-]{1,32}(?:\/[A-Za-z0-9_.+-]{1,32}){0,7}$/;

/** Remove controls and text direction overrides before display in the chrome. */
export function plain(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
}

function percent(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
    ? value
    : null;
}

export function decodeActivity(value: Record<string, unknown>): ActivityEvent | null {
  const { t, id, title, message, kind, state, app, body } = value;
  if (t === 'notice') {
    return typeof title === 'string' &&
      typeof body === 'string' &&
      title.length <= 256 &&
      body.length <= 1024
      ? { t, title: plain(title), body: plain(body) }
      : null;
  }
  if (t === 'progress') {
    return state === 'clear' || state === 'working' || state === 'paused' || state === 'error'
      ? { t, state, percent: percent(value.percent) }
      : null;
  }
  if (
    t !== 'status' ||
    typeof id !== 'string' ||
    id.length > 128 ||
    (id !== '' && !VALID_ID.test(id)) ||
    (state !== 'idle' &&
      state !== 'working' &&
      state !== 'blocked' &&
      state !== 'done' &&
      state !== 'error' &&
      state !== 'clear') ||
    typeof title !== 'string' ||
    Buffer.byteLength(title) > 192 ||
    typeof message !== 'string' ||
    Buffer.byteLength(message) > 2048
  )
    return null;

  return {
    t,
    id,
    state,
    app: typeof app === 'string' && SEGMENT.test(app) ? app : '',
    title: plain(title),
    message: plain(message),
    kind:
      state === 'blocked' && (kind === 'permission' || kind === 'question' || kind === 'auth')
        ? kind
        : null,
    percent: state === 'working' || state === 'blocked' ? percent(value.percent) : null,
  };
}

function without(records: Activity, drop: (item: Entry) => boolean): Activity {
  let copy: Map<string, Entry> | undefined;
  for (const [id, item] of records) {
    if (drop(item)) {
      copy ??= new Map(records);
      copy.delete(id);
    }
  }
  return copy?.size === 0 ? QUIET : (copy ?? records);
}

const EMPTY = { title: '', message: '', app: '', percent: null, kind: null };

/** Internal ids use @, which cannot appear in an OSC 7501 path. */
export function report(records: Activity, event: ActivityEvent): Activity {
  if (event.t === 'notice') {
    return put(records, {
      ...EMPTY,
      id: '@notice',
      title: event.title,
      message: event.body,
      state: 'notice',
    });
  }
  if (event.t === 'progress') {
    if (event.state === 'clear') return without(records, (entry) => entry.id === '@progress');
    return put(records, { ...EMPTY, id: '@progress', state: event.state, percent: event.percent });
  }
  const { id, state } = event;
  if (state === 'clear')
    return without(
      records,
      (entry) =>
        !entry.id.startsWith('@') && (!id || entry.id === id || entry.id.startsWith(`${id}/`)),
    );
  return put(records, { ...event, state });
}

function put(records: Activity, next: Entry): Activity {
  const previous = records.get(next.id);
  let entry = next;
  // Shell exits and notices are distinct events. Repeating a job's current
  // status only refreshes recency, even if other jobs reported in between.
  if (
    next.state !== 'notice' &&
    next.id !== '@shell' &&
    previous &&
    previous.state === next.state &&
    previous.kind === next.kind &&
    previous.app === next.app &&
    previous.title === next.title &&
    previous.message === next.message &&
    previous.percent === next.percent
  ) {
    let latest: Entry | undefined;
    for (const item of records.values()) latest = item;
    if (latest === previous) return records;
    entry = previous;
  }
  const copy = new Map(records);
  copy.delete(next.id);
  copy.set(next.id, entry);
  if (copy.size > MAX_RECORDS) {
    const oldest = copy.keys().next();
    if (!oldest.done) copy.delete(oldest.value);
  }
  return copy;
}

export function commandResult(records: Activity, code: number | null, duration: number): Activity {
  if (code === null || (code === 0 && duration < 5000)) return records;
  return put(records, {
    ...EMPTY,
    id: '@shell',
    state: code === 0 ? 'done' : 'error',
    title: code === 0 ? 'Command finished' : `Command exited with ${code}`,
    message: duration >= 1000 ? `${Math.round(duration / 1000)}s elapsed` : '',
  });
}

/** Finished jobs stay visible across a new prompt, until acknowledged. */
export function atPrompt(records: Activity): Activity {
  return without(
    records,
    (entry) =>
      entry.state === 'working' ||
      entry.state === 'blocked' ||
      entry.state === 'paused' ||
      entry.state === 'idle',
  );
}

export function needsAttention(entry: Entry): boolean {
  return (
    entry.state === 'blocked' ||
    entry.state === 'error' ||
    entry.state === 'done' ||
    entry.state === 'notice' ||
    entry.state === 'paused'
  );
}

export function finished(entry: Entry): boolean {
  return entry.state === 'done' || entry.state === 'error' || entry.state === 'notice';
}

export function dismissed(records: Activity): Activity {
  return without(records, finished);
}

/** Resolve when reading so renaming a parent changes all descendants immediately. */
export function program(records: Activity, entry: Entry): string {
  if (entry.app || entry.id.startsWith('@')) return entry.app;
  let id = entry.id;
  while (id !== '') {
    id = id.slice(0, Math.max(0, id.lastIndexOf('/')));
    const app = records.get(id)?.app;
    if (app) return app;
  }
  return '';
}

const priority = { blocked: 5, error: 4, paused: 3, notice: 3, done: 2, working: 1, idle: 0 };
export function headline(records: Activity): Entry | undefined {
  let best: Entry | undefined;
  for (const item of records.values()) {
    if (!best || priority[item.state] >= priority[best.state]) best = item;
  }
  return best;
}

const labels = {
  idle: 'Idle',
  working: 'Running',
  blocked: 'Waiting',
  paused: 'Paused',
  done: 'Done',
  error: 'Failed',
  notice: 'Message',
};
const reasons = { permission: 'Approval', question: 'Question', auth: 'Sign in' };
export function stateLabel(item: Entry): string {
  const label = item.kind ? reasons[item.kind] : labels[item.state];
  return item.percent === null ? label : `${label} ${item.percent}%`;
}
