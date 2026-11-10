import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveQueue } from '../lib/persistence.ts';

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
