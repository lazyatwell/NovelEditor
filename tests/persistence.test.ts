import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveQueue, createAutosave, AUTOSAVE_INTERVAL_MS } from '../lib/persistence.ts';

test('slow saves are serialized and superseded intermediate drafts are coalesced', async () => {
  const writes: string[] = [];
  const states: string[] = [];
  let finish!: () => void;
  const first = new Promise<void>((resolve) => { finish = resolve; });
  const queue = createSaveQueue(async (text) => { writes.push(text); if (text === 'one') await first; }, (state) => states.push(state));
  const completion = queue.save('one'); queue.save('two'); queue.save('latest');
  assert.deepEqual(writes, ['one']); finish(); await completion;
  assert.deepEqual(writes, ['one', 'latest']); assert.equal(states.at(-1), 'saved');
});
test('failed saves are visible and retry retains the latest draft', async () => {
  let fail = true; let saved = ''; const states: string[] = [];
  const queue = createSaveQueue(async (text) => { if (fail) throw new Error('quota'); saved = text; }, (state) => states.push(state));
  await queue.save('important draft'); assert.equal(states.at(-1), 'error'); assert.equal(saved, '');
  fail = false; await queue.retry(); assert.equal(saved, 'important draft'); assert.equal(states.at(-1), 'saved');
});
test('newer draft survives an older failed write', async () => {
  let reject!: (error: Error) => void; let calls = 0; let saved = '';
  const waiting = new Promise<void>((_, rejectPromise) => { reject = rejectPromise; });
  const queue = createSaveQueue(async (text) => { if (calls++ === 0) await waiting; saved = text; }, () => {});
  const completion = queue.save('old'); queue.save('new'); reject(new Error('disk error')); await completion;
  await queue.retry(); assert.equal(saved, 'new');
});

test('a new draft submitted while an idle flush is settling is not stranded', async () => {
  const writes: string[] = [];
  const queue = createSaveQueue(async text => { writes.push(text); }, () => {});
  void queue.retry();
  await queue.save('latest exit draft');
  assert.deepEqual(writes, ['latest exit draft']);
});

test('autosave serializes once at 60 seconds even when editing continues', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let draft = 'first', snapshots = 0;
  const writes: string[] = [], states: string[] = [];
  const autosave = createAutosave(() => { snapshots++; return draft; }, async text => { writes.push(text); }, state => states.push(state));
  autosave.changed();
  t.mock.timers.tick(AUTOSAVE_INTERVAL_MS - 1);
  draft = 'latest'; autosave.changed();
  assert.equal(snapshots, 0); assert.deepEqual(writes, []); assert.equal(states.at(-1), 'pending');
  t.mock.timers.tick(1); await autosave.flush();
  assert.equal(snapshots, 1); assert.deepEqual(writes, ['latest']); assert.equal(states.at(-1), 'saved');
  t.mock.timers.tick(120_000); assert.deepEqual(writes, ['latest']);
  draft = 'next interval'; autosave.changed(); t.mock.timers.tick(60_000); await autosave.flush();
  assert.deepEqual(writes, ['latest', 'next interval']);
});

test('leaving flushes the latest draft immediately and cancels the scheduled duplicate', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let draft = 'text and cursor'; const writes: string[] = [];
  const autosave = createAutosave(() => draft, async text => { writes.push(text); }, () => {});
  autosave.changed(); t.mock.timers.tick(500);
  await autosave.flush(); assert.deepEqual(writes, ['text and cursor']);
  t.mock.timers.tick(60_000); await autosave.flush(); assert.equal(writes.length, 1);
  draft = 'reopened'; autosave.changed(); t.mock.timers.tick(59_999); assert.equal(writes.length, 1);
  t.mock.timers.tick(1); await autosave.flush(); assert.deepEqual(writes, ['text and cursor', 'reopened']);
});

test('completion of an older slow write cannot mark newer unsaved edits as saved', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let draft = 'old', finish!: () => void;
  const writes: string[] = [], states: string[] = [];
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  const autosave = createAutosave(() => draft, async text => { writes.push(text); await waiting; }, state => states.push(state));
  autosave.changed(); const first = autosave.flush();
  draft = 'new'; autosave.changed(); finish(); await first;
  assert.equal(states.at(-1), 'pending'); assert.deepEqual(writes, ['old']);
  t.mock.timers.tick(60_000); await autosave.flush();
  assert.deepEqual(writes, ['old', 'new']); assert.equal(states.at(-1), 'saved');
});

test('leaving while a write is in flight saves the newest draft in order', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let draft = 'old', finish!: () => void;
  const writes: string[] = [];
  const waiting = new Promise<void>(resolve => { finish = resolve; });
  const autosave = createAutosave(() => draft, async text => { writes.push(text); await waiting; }, () => {});
  autosave.changed(); const first = autosave.flush();
  draft = 'latest on exit'; autosave.changed(); const exit = autosave.flush();
  assert.deepEqual(writes, ['old']); finish(); await first; await exit;
  assert.deepEqual(writes, ['old', 'latest on exit']);
  t.mock.timers.tick(60_000); assert.equal(writes.length, 2);
});

test('retry saves the latest draft after failure and keeps the error visible until retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let draft = 'failed', fail = true, saved = ''; const states: string[] = [];
  const autosave = createAutosave(() => draft, async text => { if (fail) throw new Error('disk'); saved = text; }, state => states.push(state));
  autosave.changed(); await autosave.flush(); assert.equal(states.at(-1), 'error');
  draft = 'latest'; autosave.changed(); assert.equal(states.at(-1), 'error');
  fail = false; await autosave.flush(); assert.equal(saved, 'latest'); assert.equal(states.at(-1), 'saved');
});

test('retry with no further edits retains the failed timed snapshot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fail = true, saved = '';
  const autosave = createAutosave(() => 'timed draft', async text => { if (fail) throw new Error('disk'); saved = text; }, () => {});
  autosave.changed(); t.mock.timers.tick(60_000); await autosave.flush();
  fail = false; await autosave.flush(); assert.equal(saved, 'timed draft');
});

test('save results distinguish failure from success and a newer queued save proceeds after failure', async () => {
  let reject!: (error: Error) => void, count = 0;
  const writes: string[] = [];
  const queue = createSaveQueue(async text => {
    writes.push(text);
    if (count++ === 0) await new Promise<void>((_, fail) => { reject = fail; });
  }, () => {});
  const first = queue.save('old'); const second = queue.save('new');
  reject(new Error('quota'));
  assert.equal(await first, true); assert.equal(await second, true);
  assert.deepEqual(writes, ['old', 'new']);
  const failed = createSaveQueue(async () => { throw new Error('full'); }, () => {});
  assert.equal(await failed.save('draft'), false); assert.equal(await failed.retry(), false);
});

test('serialization failure retains dirty content and exposes a retryable error', async () => {
  let fail = true; const writes: string[] = [], states: string[] = [];
  const autosave = createAutosave(() => { if (fail) throw new Error('snapshot failed'); return 'latest'; },
    async text => { writes.push(text); }, state => states.push(state));
  autosave.changed(); assert.equal(await autosave.flush(), false);
  assert.equal(states.at(-1), 'error'); assert.deepEqual(writes, []);
  fail = false; assert.equal(await autosave.flush(), true); assert.deepEqual(writes, ['latest']);
});
