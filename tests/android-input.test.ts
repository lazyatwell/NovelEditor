import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('Android IME policy isolates composition/ordinary fields and bounds repeated backspace without a queue', (context) => {
  const root = path.resolve(import.meta.dirname, '..');
  const jdk = process.env.JAVA_HOME || path.join(root, '.tools/android/jdk/jdk-21.0.13.0.2+1');
  const exe = process.platform === 'win32' ? '.exe' : '';
  if (!fs.existsSync(path.join(jdk, `bin/javac${exe}`))) { context.skip('Requires the Android project JDK (JAVA_HOME)'); return; }
  const output = path.join(root, 'test-results/native-input-policy');
  fs.mkdirSync(output, { recursive: true });
  const harness = path.join(output, 'EditorInputPolicyTest.java');
  fs.writeFileSync(harness, `package com.longbridge.nsh;
public class EditorInputPolicyTest {
  static void check(boolean condition) { if (!condition) throw new AssertionError(); }
  public static void main(String[] args) {
    for (int amount : new int[] {1, 2, 100, Integer.MAX_VALUE}) {
      check(EditorInputPolicy.routesBackspace(true, false, amount, 0));
      check(!EditorInputPolicy.routesBackspace(true, true, amount, 0));
      check(!EditorInputPolicy.routesBackspace(false, false, amount, 0));
      check(!EditorInputPolicy.routesBackspace(true, false, amount, 1));
    }
    check(!EditorInputPolicy.routesBackspace(true, false, 0, 0));
    check(!EditorInputPolicy.routesBackspace(true, false, -1, 0));
    EditorInputPolicy input = new EditorInputPolicy();
    check(input.acceptBackspace(0));
    check(!input.acceptBackspace(0));
    check(!input.acceptBackspace(64));
    check(input.acceptBackspace(65));
    check(input.acceptBackspace(1000));
    int accepted = 0;
    for (int time = 1001; time <= 2000; time++) if (input.acceptBackspace(time)) accepted++;
    check(accepted == 15);
    check(input.acceptBackspace(5000)); // no queued tail after a pause
    check(new EditorInputPolicy().acceptBackspace(5000)); // independent editor
    System.out.println("composition, scope, range and 65ms repeat policy passed");
  }
}`);
  const compile = spawnSync(path.join(jdk, `bin/javac${exe}`), ['-encoding', 'UTF-8', '-d', output,
    path.join(root, 'native/android/EditorInputPolicy.java'), harness], { encoding: 'utf8' });
  assert.equal(compile.status, 0, compile.stderr);
  const run = spawnSync(path.join(jdk, `bin/java${exe}`), ['-cp', output, 'com.longbridge.nsh.EditorInputPolicyTest'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /policy passed/);
});
