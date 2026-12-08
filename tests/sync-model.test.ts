import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clone, createChapter, document, initialWorkspace, plainText } from '../lib/model.ts';
import {
  canonical,
  copyBook,
  emptyShelf,
  flatten,
  hydrate,
  objectKey,
  pending,
  reconcile,
  reconcileFirstPull,
  resumeBookmark,
} from '../lib/sync-model.ts';
import type { Versions, Flight } from '../lib/sync-model.ts';
const device = 'a'.repeat(32);
function baseline(ws: ReturnType<typeof initialWorkspace>, label = 'Windows') {
  return Object.fromEntries(
    Object.entries(flatten(ws, {}, device, label)).map(([k, value]) => [k, { value, rev: 1, at: 0 }]),
  ) as Versions;
}
test('first automatic pull restores the cloud shelf and its device bookmark without a false conflict', () => {
  const cloud = initialWorkspace();
  const nextChapter = createChapter();
  cloud.books[0]!.chapters.push(nextChapter);
  cloud.position.chapterId = nextChapter.id;
  cloud.theme = 'oriental';
  const first = reconcileFirstPull(emptyShelf(), baseline(cloud), device, 'Windows');
  assert.deepEqual(first.clashes, []);
  assert.equal(first.workspace.books[0]!.id, cloud.books[0]!.id);
  assert.equal(first.workspace.position.chapterId, nextChapter.id);
  assert.equal(first.workspace.theme, 'oriental');
  const retired = baseline(cloud);
  retired[objectKey('theme')]!.value = canonical('creative');
  assert.equal(hydrate(retired, device).theme, 'oriental');
  assert.equal(emptyShelf().theme, 'oriental');
});
test('first pull keeps edits made while offline and detects concurrent changes to the same shelf', () => {
  const local = initialWorkspace();
  local.books[0]!.title = '同步途中写的作品';
  const first = reconcileFirstPull(local, {}, device, 'Windows');
  assert.deepEqual(first.clashes, []);
  assert.equal(first.workspace.books[0]!.title, local.books[0]!.title);
  const cloud = initialWorkspace();
  const both = reconcileFirstPull(local, baseline(cloud), device, 'Windows');
  assert.ok(both.clashes.includes(objectKey('shelf')));
  assert.equal(both.workspace.books[0]!.id, cloud.books[0]!.id);
  const prefs = emptyShelf();
  prefs.theme = 'light';
  const remote = reconcileFirstPull(prefs, baseline(cloud), device, 'Windows');
  assert.deepEqual(remote.clashes, []);
  assert.equal(remote.workspace.books[0]!.id, cloud.books[0]!.id);
  assert.equal(remote.workspace.theme, 'light');
});
test('a later edit survives the receipt of its own earlier chapter upload', () => {
  const ws = initialWorkspace(),
    book = ws.books[0]!,
    ch = book.chapters[0]!,
    key = objectKey('chapter', book.id, ch.id);
  ch.doc = document('旧稿');
  const old = baseline(ws);
  ch.doc = document('已在途中');
  const flight: Flight = {
    opId: device,
    epoch: 'fixture',
    books: {},
    changes: pending(flatten(ws, old, device, 'Windows'), old, device),
  };
  const fresh = { ...old, [key]: { rev: 3, at: 0, value: canonical(ch) } };
  ch.doc = document('等待回执时继续写');
  const next = reconcile(ws, old, fresh, device, 'Windows', flight);
  assert.equal(next.clashes.length, 0);
  assert.equal(plainText(next.workspace.books[0]!.chapters[0]!.doc), '等待回执时继续写');
  assert.equal(
    pending(flatten(next.workspace, fresh, device, 'Windows'), fresh, device).find((c) => c.key === key)
      ?.base,
    3,
  );
});
test('conflicts retain keys for both halves of a move and stable foreign bookmarks', () => {
  const ws = initialWorkspace(),
    b = ws.books[0]!;
  b.chapters.push(createChapter());
  const old = baseline(ws),
    peer = clone(ws);
  peer.books[0]!.chapters[0]!.doc = document('远端');
  const fresh = baseline(peer),
    remoteKey = objectKey('position', 'b'.repeat(32));
  fresh[remoteKey] = { rev: 4, value: fresh[objectKey('position', device)]!.value, at: 1 };
  b.chapters[0]!.doc = document('本机一');
  b.chapters[1]!.doc = document('本机二');
  const conflict = reconcile(ws, old, fresh, device, 'Windows');
  assert.ok(b.chapters.every((c) => conflict.clashes.includes(objectKey('chapter', b.id, c.id))));
  assert.ok(!pending(flatten(ws, old, device, 'Windows'), fresh, device).some((c) => c.key === remoteKey));
  assert.equal(hydrate(fresh, device).books[0]!.chapters[0]!.doc.content![0]!.content![0]!.text, '远端');
  assert.equal(
    resumeBookmark(ws.books, {
      source: 'old hash',
      label: 'other',
      position: { ...ws.position, anchor: 100, head: 100 },
    }).anchor,
    1,
  );
});
test('ID collisions copy the manuscript, history links and annotation references together', () => {
  const ws = initialWorkspace(),
    b = ws.books[0]!,
    ch = b.chapters[0]!;
  ch.doc = document('文');
  ch.doc.content![0]!.content![0]!.marks = [{ type: 'annotation', attrs: { id: 'note' } }];
  ch.comments = [{ id: 'note', text: '注', quote: '文', createdAt: b.updatedAt }];
  b.outline = clone(ch.doc);
  b.ideaMoveCounts[ch.id] = 5;
  b.snapshots = [{ id: 'history', label: '草稿', createdAt: b.updatedAt, chapters: [clone(ch)] }];
  const copied = copyBook(b),
    next = copied.chapters[0]!,
    newId = next.comments[0]!.id;
  assert.notEqual(copied.id, b.id);
  assert.notEqual(next.id, ch.id);
  assert.notEqual(newId, 'note');
  assert.equal(copied.outline.content![0]!.content![0]!.marks![0]!.attrs!.id, newId);
  assert.equal(copied.snapshots[0]!.chapters[0]!.id, next.id);
  assert.equal(copied.ideaMoveCounts[next.id], 5);
});
