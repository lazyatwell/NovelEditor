import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('Android private file adapter restricts paths, preserves the published index on failure, and handles Unicode chunks', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const jdk = process.env.JAVA_HOME || path.join(root, '.tools/android/jdk/jdk-21.0.13.0.2+1');
  const exe = process.platform === 'win32' ? '.exe' : '';
  const output = path.join(root, 'test-results/android-workspace'); fs.mkdirSync(output, { recursive: true });
  const harness = path.join(output, 'WorkspaceFilesTest.java');
  fs.writeFileSync(harness, `package com.longbridge.nsh;
import java.io.*; import java.nio.file.*;
public class WorkspaceFilesTest {
  static void check(boolean ok) { if (!ok) throw new AssertionError(); }
  static void rejects(WorkspaceFiles io, String op, String name, String to, String text) throws Exception {
    try { io.execute(op,name,to,text); throw new AssertionError(op + " should fail"); } catch (IOException expected) {}
  }
  public static void main(String[] args) throws Exception {
    File dir=Files.createTempDirectory(Paths.get(args[0]),"data-").toFile(); WorkspaceFiles io=new WorkspaceFiles(dir);
    check(io.execute("read","workspace.json",null,null)==null);
    io.execute("mkdir",null,null,null);
    String large="甲𠀀".repeat(200000);
    io.execute("write","part-a-0.json",null,large);
    check(large.equals(io.execute("read","part-a-0.json",null,null)));
    io.execute("write","manifest-old.tmp",null,"old"); io.execute("rename","manifest-old.tmp","workspace.json",null);
    rejects(io,"rename","manifest-missing.tmp","workspace.json",null);
    check("old".equals(io.execute("read","workspace.json",null,null)));
    rejects(io,"write","../outside",null,"bad"); rejects(io,"write","workspace.json",null,"bad");
    rejects(io,"remove","workspace.json",null,null); rejects(io,"rename","part-a-0.json","workspace.json",null);
    rejects(io,"write","part-big-0.json",null,"甲".repeat(800000));
    io.execute("write","manifest-new.tmp",null,"new"); io.execute("rename","manifest-new.tmp","workspace.json",null);
    check("new".equals(io.execute("read","workspace.json",null,null)));
    io.execute("remove","part-a-0.json",null,null); check(io.execute("read","part-a-0.json",null,null)==null);
    System.out.println("workspace adapter passed");
  }
}`);
  const compile = spawnSync(path.join(jdk, `bin/javac${exe}`), ['-encoding', 'UTF-8', '-d', output, path.join(root, 'native/android/WorkspaceFiles.java'), harness], { encoding: 'utf8' });
  assert.equal(compile.status, 0, compile.stderr);
  const run = spawnSync(path.join(jdk, `bin/java${exe}`), ['-cp', output, 'com.longbridge.nsh.WorkspaceFilesTest', output], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); assert.match(run.stdout, /adapter passed/);
});
