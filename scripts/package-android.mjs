import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'native/android/runtime-sources.json'), 'utf8'));
const originalRuntime = path.join(root, '.tools/nsh');
const cache = path.join(root, `.tools/nsh-android-java-${metadata.version}`);
const customRuntime = path.join(root, '.tools/nsh-android-editor');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(root, '.tools/android/sdk');
const jdk = process.env.JAVA_HOME || path.join(root, '.tools/android/jdk/jdk-21.0.13.0.2+1');
const exe = process.platform === 'win32' ? '.exe' : '';
const run = (binary, args, options = {}) => {
  const result = spawnSync(binary, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(binary)} failed (${result.status})`);
  return result.stdout;
};
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const upstreamHash = (bytes) => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const exactReplace = (source, before, after) => {
  if (source.split(before).length !== 2) throw new Error('Pinned Android runtime patch no longer matches');
  return source.replace(before, after);
};

function packageApk(args, tools) {
  const invoke = flags => run(process.execPath, [path.join(root, 'scripts/nsh.mjs'), 'package', ...flags, '--target', 'android'], {
    env: { ...process.env, NSH_BIN: path.join(customRuntime, `bin/nsh${exe}`) },
  });
  const string = { type: 'string' };
  const { values, tokens } = parseArgs({ args, strict: false, tokens: true, options: {
    out: { ...string, short: 'o' }, format: string, keystore: string, 'key-alias': string, 'keystore-password': string,
  } });
  // NSH installs --run directly, before returning. Keep that development path and AAB intact.
  if (values.run || values.help || values.h || values['no-compress'] || values.format === 'aab')
    return invoke(args.filter(arg => arg !== '--no-compress'));
  const output = path.resolve(root, values.out || '.nsh/out');
  fs.mkdirSync(output, { recursive: true });
  const work = fs.mkdtempSync(path.join(output, '.apk-'));
  try {
    const raw = path.join(work, 'raw');
    const out = tokens.find(token => token.kind === 'option' && token.name === 'out');
    if (out) args.splice(out.index, out.inlineValue ? 1 : 2);
    invoke([...args, '--out', raw]);
    const files = fs.readdirSync(raw).filter(file => file.endsWith('.apk'));
    if (files.length !== 1) throw new Error('Expected exactly one NSH APK');
    const original = path.join(raw, files[0]), destination = path.join(output, files[0]);
    const java = path.join(jdk, `bin/java${exe}`), align = path.join(tools, `zipalign${exe}`);
    const signer = ['-jar', path.join(tools, 'lib/apksigner.jar')];
    const quiet = { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' };
    const certificate = file => {
      const report = run(java, [...signer, 'verify', '--verbose', '--print-certs', file], quiet);
      const digest = report.match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})/i);
      if (!digest || !/Verified using v2 .*: true/.test(report) || !/Verified using v3 .*: true/.test(report))
        throw new Error('APK requires v2 and v3 signatures');
      return digest[1];
    };
    const before = certificate(original);
    const zipflinger = path.join(sdk, 'cmdline-tools/latest/lib/zipflinger/zipflinger.jar');
    if (!fs.existsSync(zipflinger)) throw new Error('Install Android SDK command-line tools (latest) or use --no-compress');
    run(java, ['-cp', zipflinger, 'native/android/packaging/OptimizeApk.java', original, work, path.join(cache, 'zopfli'), align]);
    const aligned = path.join(work, 'aligned.apk'), signed = path.join(work, 'signed.apk');
    run(align, ['-P', '16', '4', path.join(work, 'unsigned.apk'), aligned]);
    const tree = file => run(path.join(tools, `aapt${exe}`), ['dump', 'xmltree', file, 'AndroidManifest.xml'], quiet);
    const extraction = 'android:extractNativeLibs(0x010104ea)=(type 0x12)';
    const expected = exactReplace(tree(original), extraction + '0x0', extraction + '0xffffffff');
    if (tree(aligned) !== expected) throw new Error('Unexpected Android manifest change');
    const keystore = values.keystore || path.join(homedir(), '.android/debug.keystore');
    const password = values.keystore ? values['keystore-password'] ?? process.env.NSH_KEYSTORE_PASSWORD : 'android';
    if (password == null) throw new Error('Set NSH_KEYSTORE_PASSWORD for the release keystore');
    run(java, [...signer, 'sign', '--ks', keystore, '--ks-pass', 'env:NSH_KEYSTORE_PASSWORD',
      ...(values['key-alias'] ? ['--ks-key-alias', values['key-alias']] : []),
      '--v4-signing-enabled', 'false', '--out', signed, aligned], { env: { ...process.env, NSH_KEYSTORE_PASSWORD: password } });
    if (certificate(signed) !== before) throw new Error('APK signing certificate changed');
    run(align, ['-c', '-P', '16', '4', signed]);
    const size = fs.statSync(signed).size, previous = fs.statSync(original).size;
    if (size >= previous) throw new Error('APK compression did not reduce size');
    fs.renameSync(signed, destination);
    console.log(`Verified ${destination} (${previous} -> ${size} bytes, -${((1 - size / previous) * 100).toFixed(1)}%)`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

try {
  const installed = JSON.parse(fs.readFileSync(path.join(originalRuntime, 'components/android.json'), 'utf8'));
  if (installed.version !== metadata.version) throw new Error(`Android runtime ${installed.version} does not match pinned Java ${metadata.version}; update and verify the native patches before packaging`);
  fs.mkdirSync(path.join(cache, 'original'), { recursive: true });
  const sources = [];
  for (const file of metadata.files) {
    const local = path.join(cache, 'original', file.name);
    let source;
    if (fs.existsSync(local)) source = fs.readFileSync(local, 'utf8').replace(/\r\n/g, '\n');
    else {
      const url = `https://raw.githubusercontent.com/${metadata.repository}/${metadata.ref}/${metadata.path}/${file.name}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`Cannot fetch ${file.name}: ${response.status}`);
      source = await response.text();
    }
    if (upstreamHash(Buffer.from(source)) !== file.sha) throw new Error(`Upstream integrity mismatch: ${file.name}`);
    if (!fs.existsSync(local)) fs.writeFileSync(local, source);
    if (file.name === 'AppActivity.java') {
      source = exactReplace(source, '    private NshView view;', '    private NshView view;\n    private NovelEditorFiles files;\n    boolean keepEditorKeyboard() { return files != null && files.keepKeyboard; }\n    boolean customEditorMenu() { return files != null && files.customMenu; }\n    boolean mayShowEditorKeyboard(android.view.View input) { return files == null || files.mayShowEditorKeyboard(input); }');
      source = exactReplace(source, '        setContentView(view);', '        files = new NovelEditorFiles(this, view);\n        setContentView(view);');
      source = exactReplace(source, '        view.destroy();', '        files.close();\n        view.destroy();');
      source = exactReplace(source, '    /** Android 12 and older:', '    @Override\n    protected void onActivityResult(int request, int result, android.content.Intent data) {\n        super.onActivityResult(request, result, data);\n        if (files != null) files.onActivityResult(request, result, data);\n    }\n\n    /** Android 12 and older:');
    }
    if (file.name === 'ScrollBox.java') {
      source = exactReplace(source, '    private int tapMode(MotionEvent e) {', '    private int tapMode(MotionEvent e) {\n        // Novel Editor keeps cursor taps, including its internal rich-editor scroll, while editing.\n        if (getContext() instanceof AppActivity && ((AppActivity)getContext()).keepEditorKeyboard()) return -1;');
    }
    if (file.name === 'InputBox.java') {
      source = exactReplace(source, '    private final class KeyConnection extends InputConnectionWrapper {',
        fs.readFileSync(path.join(root, 'native/android/input-box-methods.java.inc'), 'utf8') + '\n    private final class KeyConnection extends InputConnectionWrapper {');
      source = exactReplace(source, '        public boolean deleteSurroundingText(int before, int after) {',
        '        public boolean deleteSurroundingText(int before, int after) {\n            if (routeEditorBackspace(before, after) && editorBackspace()) return true;');
      source = exactReplace(source, '        public boolean endBatchEdit() {',
        '        public boolean deleteSurroundingTextInCodePoints(int before, int after) {\n            if (routeEditorBackspace(before, after) && editorBackspace()) return true;\n            boolean done = super.deleteSurroundingTextInCodePoints(before, after);\n            syncComposition();\n            return done;\n        }\n\n        @Override\n        public boolean sendKeyEvent(android.view.KeyEvent event) {\n            if (event.getKeyCode() == android.view.KeyEvent.KEYCODE_DEL && event.hasNoModifiers() && routeEditorBackspace(1, 0)) {\n                if (event.getAction() == android.view.KeyEvent.ACTION_UP) return true;\n                if (event.getAction() == android.view.KeyEvent.ACTION_DOWN && editorBackspace()) return true;\n            }\n            return super.sendKeyEvent(event);\n        }\n\n        @Override\n        public boolean endBatchEdit() {');
      source = exactReplace(source, '    void openEditMenu(float x, float y, float width, float height, int actions) {',
        '    void openEditMenu(float x, float y, float width, float height, int actions) {\n        // Only the manuscript uses the application selection toolbar.\n        if (pointerEvents == 1 && getContext() instanceof AppActivity && ((AppActivity)getContext()).customEditorMenu()) { closeEditMenu(); return; }');
      source = exactReplace(source, '    void focus() {\n        edit.requestFocus();',
        '    void focus() {\n        if (pointerEvents == 1 && getContext() instanceof AppActivity && ((AppActivity)getContext()).keepEditorKeyboard()) edit.setShowSoftInputOnFocus(false);\n        edit.requestFocus();');
      source = exactReplace(source, '    private void showKeyboard() {',
        '    private boolean allowKeyboard() {\n        return pointerEvents != 1 || !(getContext() instanceof AppActivity) || ((AppActivity)getContext()).mayShowEditorKeyboard(edit);\n    }\n\n    private void showKeyboard() {\n        if (!allowKeyboard()) return;');
      source = exactReplace(source, '            if (!edit.hasFocus()) return;', '            if (!edit.hasFocus() || !allowKeyboard()) return;');
    }
    sources.push({ name: file.name, source });
  }
  sources.push({ name: 'NovelEditorFiles.java', source: fs.readFileSync(path.join(root, 'native/android/NovelEditorFiles.java'), 'utf8') });
  sources.push({ name: 'EditorInputPolicy.java', source: fs.readFileSync(path.join(root, 'native/android/EditorInputPolicy.java'), 'utf8') });
  sources.push({ name: 'WorkspaceFiles.java', source: fs.readFileSync(path.join(root, 'native/android/WorkspaceFiles.java'), 'utf8') });
  sources.push({ name: 'AccountVault.java', source: fs.readFileSync(path.join(root, 'native/android/AccountVault.java'), 'utf8') });
  const androidJar = path.join(sdk, 'platforms/android-35/android.jar');
  const tools = path.join(sdk, 'build-tools/35.0.1');
  const fingerprint = hash(Buffer.from(JSON.stringify({ sources, androidJar: hash(fs.readFileSync(androidJar)) })));
  const build = path.join(cache, 'build', fingerprint);
  const dex = path.join(build, 'dex/classes.dex');
  if (!fs.existsSync(dex)) {
    for (const sub of ['src', 'classes', 'dex']) fs.mkdirSync(path.join(build, sub), { recursive: true });
    for (const source of sources) fs.writeFileSync(path.join(build, 'src', source.name), source.source);
    run(path.join(jdk, `bin/javac${exe}`), ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-classpath', androidJar, '-d', path.join(build, 'classes'), ...sources.map(source => path.join(build, 'src', source.name))]);
    const classFiles = fs.readdirSync(path.join(build, 'classes'), { recursive: true }).filter(file => file.endsWith('.class')).map(file => path.join(build, 'classes', file));
    // Java argument files avoid Windows command-line limits and shell quoting.
    const args = ['--lib', androidJar, '--min-api', '26', '--output', path.join(build, 'dex'), ...classFiles];
    const argsFile = path.join(build, 'd8-args.txt');
    // Use the JVM's argument-file parser (D8's own @ parser keeps quote marks).
    const javaArgs = ['-cp', path.join(tools, 'lib/d8.jar'), 'com.android.tools.r8.D8', ...args];
    fs.writeFileSync(argsFile, javaArgs.map(arg => {
      const local = path.isAbsolute(arg) && arg.startsWith(root) ? path.relative(root, arg) : arg;
      return `"${local.replaceAll('\\', '/')}"`;
    }).join('\n'));
    run(path.join(jdk, `bin/java${exe}`), [`@${argsFile}`]);
  }
  // Keep the upstream runtime untouched. Only the Java DEX changes; use the
  // same signed packaging path, native libraries and storage/application ID.
  const mirror = (relative) => {
    const from = path.join(originalRuntime, relative), to = path.join(customRuntime, relative);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to) || hash(fs.readFileSync(from)) !== hash(fs.readFileSync(to))) fs.copyFileSync(from, to);
  };
  mirror(`bin/nsh${exe}`); mirror('components/android.json');
  for (const file of fs.readdirSync(path.join(originalRuntime, 'runtime/android/release/lib'), { recursive: true })) {
    if (file.endsWith('.so')) mirror(path.join('runtime/android/release/lib', file));
  }
  fs.copyFileSync(dex, path.join(customRuntime, 'runtime/android/release/classes.dex'));
  fs.writeFileSync(path.join(customRuntime, 'native-build.json'), JSON.stringify({ nsh: metadata.version, fingerprint, dexSha256: hash(fs.readFileSync(dex)), sources: metadata.files }, null, 2));
  // Verify Java/DEX without replacing the released APK or requiring signing.
  if (process.argv.includes('--check-native')) {
    console.log(`Android Java/DEX verified: ${fingerprint}`);
    process.exit(0);
  }
  packageApk(process.argv.slice(2), tools);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
