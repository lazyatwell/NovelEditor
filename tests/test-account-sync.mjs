import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fixture } from './sync-service.mjs';
import { clone, createChapter, document, initialWorkspace, plainText, snapshot } from '../lib/model.ts';
import { canonical, flatten, guards, hydrate, objectKey, pending, reconcile } from '../lib/sync-model.ts';
import { pullVersions, randomId, sendOperation, shaText } from '../lib/sync-api.ts';

const host = await fixture(),
  password = 'test-only-' + randomId(),
  noAuth = host.api();
const status = (code) => (err) => err.status === code;
const device = randomId(),
  second = randomId();
function form(name, dev, code, pass = password) {
  return JSON.stringify({ username: name, password: pass, device: dev, label: 'Windows QA', code });
}
async function auth(action, body) {
  return JSON.parse(await noAuth('/v1/auth/' + action, 'POST', body));
}
function plan(ws, cloud, dev = device) {
  const changes = pending(flatten(ws, cloud.base, dev, 'Windows QA'), cloud.base, dev);
  return { opId: randomId(), epoch: cloud.epoch, books: guards(changes, cloud.base), changes };
}
const head = (api, cloud) => pullVersions(api, cloud?.base ?? {}, cloud?.epoch ?? '', cloud?.cursor ?? 0);
try {
  assert.equal(JSON.parse(await noAuth('/v1/health')).protocol, 1);
  await assert.rejects(noAuth('/v1/me'), status(401));
  const invite = host.cli('invite'),
    a = await auth('register', form('author-a', device, invite));
  const b = await auth('login', form('author-a', second)),
    outsider = await auth('register', form('author-b', randomId(), host.cli('invite')));
  const stats = { puts: 0, bytes: 0 },
    api = host.api(a.token, stats),
    peer = host.api(b.token),
    separate = host.api(outsider.token);
  const empty = await head(api);
  assert.equal(empty.cursor, 0);
  const shelf = initialWorkspace(),
    book = shelf.books[0],
    first = book.chapters[0];
  const big = Array.from({ length: 141 }, (_, i) => {
    const ch = createChapter();
    ch.doc = document(i + ' 合成稿 ' + randomBytes(60000).toString('base64') + '🖋');
    return ch;
  });
  book.chapters.push(...big);
  const split = createChapter();
  split.doc = document('片𠀀'.repeat(80000));
  book.chapters.push(split);
  shelf.theme = 'light';
  const initial = plan(shelf, empty);
  assert.equal(await sendOperation(api, initial), 1);
  assert.ok(stats.bytes > 10 * 1024 * 1024);
  const initialBytes = stats.bytes;
  const cloud = await head(api);
  const cloned = hydrate(cloud.base, second);
  assert.equal(cloned.theme, 'light');
  assert.equal(cloned.books[0].chapters.length, 143);
  assert.equal(plainText(cloned.books[0].chapters.at(-1).doc), plainText(split.doc));
  assert.equal(canonical(cloned.books[0].chapters), canonical(book.chapters));
  const digest = await shaText(initial.changes[0].value);
  await assert.rejects(separate('/v1/blocks/' + digest), status(404));
  assert.deepEqual(
    JSON.parse(await separate('/v1/blocks/missing', 'POST', JSON.stringify({ hashes: [digest] }))),
    [digest],
  );
  assert.equal((await head(separate)).cursor, 0);
  const invalidShelf = {
    epoch: cloud.epoch,
    opId: randomId(),
    books: {},
    changes: [{ key: objectKey('shelf'), base: 1, value: canonical(['missing-book']) }],
  };
  await assert.rejects(sendOperation(api, invalidShelf), status(400));
  assert.equal((await head(api, cloud)).cursor, cloud.cursor);
  const one = hydrate(cloud.base, device),
    two = hydrate(cloud.base, second);
  one.books[0].chapters[0].doc = document('第一台的修改');
  two.books[0].chapters[1].doc = document('第二台的修改');
  const firstOp = plan(one, cloud),
    secondOp = plan(two, cloud, second);
  stats.puts = stats.bytes = 0;
  assert.equal(await sendOperation(api, firstOp), 2);
  const smallBytes = stats.bytes;
  assert.ok(smallBytes < 1024);
  assert.equal(await sendOperation(peer, secondOp), 3);
  const sent = stats.puts;
  assert.equal(await sendOperation(api, firstOp), 2);
  assert.equal(stats.puts, sent);
  await assert.rejects(sendOperation(api, { ...firstOp, changes: initial.changes }), status(400));
  const stage = await head(api, cloud);
  const concurrentA = hydrate(stage.base, device),
    concurrentB = hydrate(stage.base, second);
  concurrentA.books[0].chapters[0].doc = document('已提交的新稿');
  concurrentB.books[0].chapters[0].doc = document('离线的本机稿');
  concurrentB.books[0].chapters[2].doc = document('同一操作的另一半');
  await sendOperation(api, plan(concurrentA, stage));
  const collision = plan(concurrentB, stage, second);
  await assert.rejects(sendOperation(peer, collision), status(409));
  const newer = await head(peer, stage);
  const merged = reconcile(concurrentB, stage.base, newer.base, second, 'Windows QA');
  assert.ok(merged.clashes.includes(objectKey('chapter', book.id, first.id)));
  assert.equal(plainText(merged.workspace.books[0].chapters[2].doc), plainText(book.chapters[2].doc));
  const deletion = clone(concurrentB);
  deletion.books = [];
  await assert.rejects(sendOperation(peer, plan(deletion, stage, second)), status(409));
  const snap1 = JSON.parse(await peer('/v1/sync/bootstrap'));
  assert.ok(snap1.nextKey);
  const keep = hydrate(newer.base, device);
  keep.theme = 'oriental';
  await sendOperation(api, plan(keep, newer));
  const snap2 = JSON.parse(
    await peer(
      '/v1/sync/bootstrap?through=' +
        snap1.through +
        '&epoch=' +
        snap1.epoch +
        '&key=' +
        encodeURIComponent(snap1.nextKey),
    ),
  );
  assert.equal(snap2.through, snap1.through);
  assert.ok(snap2.changes.every((c) => c.rev <= snap1.through));
  const beforeHistory = await head(api, newer),
    historical = hydrate(beforeHistory.base, device);
  assert.equal(historical.theme, 'oriental');
  // Released two-theme clients can read the same revision and leave its real preference intact.
  const legacyPage = JSON.parse(await peer('/v1/sync/changes?after=' + newer.cursor));
  const legacyTheme = legacyPage.changes.find(c => c.key === objectKey('theme'));
  assert.equal(legacyTheme.blocks[0], await shaText(canonical('light')));
  assert.equal(await peer('/v1/blocks/' + legacyTheme.blocks[0]), canonical('light'));
  await assert.rejects(separate('/v1/blocks/' + legacyTheme.blocks[0]), status(404));
  const cached = { ...beforeHistory.base, [objectKey('theme')]: { ...beforeHistory.base[objectKey('theme')], value: canonical('light') } };
  const upgraded = await pullVersions(peer, cached, beforeHistory.epoch, beforeHistory.cursor, shaText, true);
  assert.equal(upgraded.cursor, beforeHistory.cursor);
  assert.equal(hydrate(upgraded.base, second).theme, 'oriental');
  for (let i = 0; i < 12; i++) {
    const s = snapshot({ ...book, chapters: [first] }, '第' + i + '次');
    s.createdAt = new Date(1700000000000 + i * 1000).toISOString();
    historical.books[0].snapshots.push(s);
    historical.deletedBooks.push({ ...s, bookTitle: '历史' });
  }
  await sendOperation(api, plan(historical, beforeHistory));
  const histories = await head(api, beforeHistory),
    read = hydrate(histories.base, device);
  assert.equal(read.books[0].snapshots.length, 10);
  assert.equal(read.deletedBooks.length, 10);
  assert.equal(read.books[0].snapshots[0].label, '第11次');
  const deleteIt = clone(read);
  deleteIt.books[0].chapters.pop();
  await sendOperation(api, plan(deleteIt, histories));
  const latest = await head(peer, histories);
  assert.equal(latest.base[objectKey('chapter', book.id, split.id)].value, null);
  await assert.rejects(peer('/v1/sync/changes?after=0&epoch=' + randomId()), status(410));
  await api('/v1/sessions/' + b.session, 'DELETE');
  await assert.rejects(peer('/v1/me'), status(401));
  const code = host.cli('reset-code', '-user', 'author-a'),
    newPass = 'reset-' + randomId();
  await assert.rejects(
    noAuth('/v1/auth/reset', 'POST', form('author-a', device, code, newPass)),
    status(401),
  );
  await assert.rejects(
    separate('/v1/auth/reset', 'POST', JSON.stringify({ password: newPass, code })),
    status(400),
  );
  await api('/v1/auth/reset', 'POST', JSON.stringify({ password: newPass, code }));
  await assert.rejects(api('/v1/me'), status(401));
  const reset = await auth('login', form('author-a', device, undefined, newPass));
  const saved = join(host.directory, 'backup.sqlite');
  host.cli('backup', '-out', saved);
  const sql = new DatabaseSync(saved, { readOnly: true });
  assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(sql.prepare('PRAGMA user_version').get().user_version, 1);
  sql.close();
  await host.stop();
  await host.start(saved);
  assert.equal((await head(host.api(reset.token))).cursor, latest.cursor);
  await host.stop();
  host.cli('restore-epoch', '-db', saved);
  await host.start(saved);
  await assert.rejects(host.api(reset.token)('/v1/me'), status(401));
  const restored = await auth('login', form('author-a', device, undefined, newPass));
  const recovery = await head(host.api(restored.token));
  assert.notEqual(recovery.epoch, latest.epoch);
  assert.equal(canonical(hydrate(recovery.base, device)), canonical(hydrate(latest.base, device)));
  await host.api(restored.token)('/v1/auth/logout', 'POST');
  await assert.rejects(host.api(restored.token)('/v1/me'), status(401));
  const report = {
    chapters: book.chapters.length,
    initialUploadBytes: initialBytes,
    oneChapterUploadBytes: smallBytes,
    restoredRevision: latest.cursor,
    history: 10,
  };
  await writeFile('test-results/account-sync/integration.json', JSON.stringify(report, null, 2));
  console.log(
    'SQLite WAL, accounts, two devices, interrupted reply, scoped blocks, fixed pages, conflicts, history, deletion and restore passed.',
    report,
  );
} finally {
  await host.stop();
}
