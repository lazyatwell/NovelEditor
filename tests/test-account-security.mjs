import assert from 'node:assert/strict';
import { argon2Sync, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { randomId } from '../lib/sync-api.ts';
import { fixture } from './sync-service.mjs';

const host = await fixture();
const db = new DatabaseSync(host.db);
db.exec('PRAGMA busy_timeout=5000');
const ip = '127.0.0.1';
const seconds = () => Math.floor(Date.now() / 1000);
const row = (kind) =>
  db.prepare('SELECT failures, blocked_until FROM access_failures WHERE ip=? AND kind=?').get(ip, kind);
const register = (name, code, password = 'fixture-password') =>
  fetch(host.origin + '/v1/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: name, password, code, device: randomId(), label: 'test' }),
  });
async function checkBan(response) {
  assert.equal(response.status, 429);
  assert.equal(response.headers.has('Retry-After'), false);
  assert.deepEqual(await response.json(), { error: '此 IP 已临时封禁' });
}
const health = () => fetch(host.origin + '/v1/health', { headers: { 'X-Forwarded-For': '192.0.2.1' } });
// Move the isolated database clock forward without waiting fifteen minutes or touching the service policy.
function age(seconds) {
  db.prepare('UPDATE access_events SET occurred=occurred-?').run(seconds);
  db.prepare('UPDATE access_failures SET since=since-?, blocked_until=max(0,blocked_until-?)').run(
    seconds,
    seconds,
  );
}
try {
  // Upgrade a build-11 database containing a live ban and no event timestamps.
  await host.stop();
  db.exec('DROP TABLE access_events');
  db.prepare('INSERT INTO access_failures VALUES(?,?,?,?,?)').run(
    ip,
    'auth',
    seconds() - 400,
    8,
    seconds() + 90,
  );
  await host.start(host.db, 429);
  await checkBan(await health());
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
  age(901);
  assert.equal((await health()).status, 200);

  const code = host.cli('invite'),
    expired = host.cli('invite');
  db.prepare('UPDATE codes SET expires=? WHERE digest=?').run(
    seconds() - 1,
    createHash('sha256').update(expired).digest('hex'),
  );
  assert.equal((await register('missing', '')).status, 400);
  assert.equal((await register('unknown', '0'.repeat(40))).status, 400);
  assert.equal((await health()).status, 200);
  const before = seconds();
  await checkBan(await register('expired', expired));
  assert.equal(row('auth').failures, 3);
  assert.ok(row('auth').blocked_until >= before + 900 && row('auth').blocked_until <= seconds() + 900);
  await host.stop();
  await host.start(host.db, 429);
  await checkBan(await health());
  assert.equal(db.prepare('SELECT count(*) AS n FROM access_failures WHERE ip<>?').get(ip).n, 0);
  age(901);
  assert.equal((await health()).status, 200);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  assert.equal((await register('a'.repeat(51), code)).status, 400);
  assert.equal((await register('bad-password', code, '汉'.repeat(51))).status, 400);
  age(301);
  const results = await Promise.all([
    register('a'.repeat(50), code, '汉'.repeat(50)),
    register('b'.repeat(50), code, '文'.repeat(50)),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.ok([400, 429].includes(results.find((r) => !r.ok)?.status));
  assert.equal((await register('reused', code)).status, 400);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  const auth = await results.find((r) => r.ok).json();
  const legacyName = 'legacy-' + 'x'.repeat(44),
    legacyPassword = 'preserved-' + 'x'.repeat(45);
  const { salt } = db.prepare('SELECT salt FROM users WHERE id=?').get(auth.user);
  const legacyHash = argon2Sync('argon2id', {
    message: legacyPassword,
    nonce: salt,
    parallelism: 1,
    tagLength: 32,
    memory: 65536,
    passes: 3,
  });
  db.prepare('UPDATE users SET name=?,password=? WHERE id=?').run(legacyName, legacyHash, auth.user);
  const login = () =>
    host.api()(
      '/v1/auth/login',
      'POST',
      JSON.stringify({
        username: legacyName,
        password: legacyPassword,
        device: randomId(),
        label: 'existing client',
      }),
    );
  const legacy = JSON.parse(await login());
  await host.api(legacy.token)(
    '/v1/auth/reset',
    'POST',
    JSON.stringify({
      code: host.cli('reset-code', '-user', legacyName),
      password: 'current-example-password',
    }),
  );
  age(301);
  await assert.rejects(login(), (e) => e.status === 401);
  assert.equal((await fetch(host.origin + '/v1/me')).status, 401);
  assert.equal((await fetch(host.origin + '/favicon.ico')).status, 404);
  assert.equal(row('api'), undefined);

  // A failure 301 seconds ago drops out; the recent failure survives the old fixed-window boundary.
  const event = db.prepare('INSERT INTO access_events(ip,kind,occurred) VALUES(?,?,?)');
  age(301);
  event.run(ip, 'auth', seconds() - 301);
  event.run(ip, 'auth', seconds() - 40);
  assert.equal((await register('missing', '')).status, 400);
  assert.equal(row('auth').failures, 2);
  await checkBan(await register('missing', ''));
  age(901);
  assert.equal((await health()).status, 200);
  event.run(ip, 'api', seconds() - 301);
  for (let i = 0; i < 8; i++) event.run(ip, 'api', seconds() - 10);
  const missing = () => fetch(host.origin + '/fixture-missing-route');
  assert.equal((await missing()).status, 404);
  assert.equal(row('api').failures, 9);
  await checkBan(await missing());
  assert.equal(row('api').failures, 10);
  await checkBan(await health());
  console.log(
    'Verified both rolling-window limits, threshold replies without a countdown, restart, expiry, legacy bans, invites and authenticated password reset.',
  );
} finally {
  db.close();
  await host.stop();
}
