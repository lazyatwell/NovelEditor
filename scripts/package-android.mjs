import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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
};
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const upstreamHash = (bytes) => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const exactReplace = (source, before, after) => {
  if (source.split(before).length !== 2) throw new Error('Pinned Android runtime patch no longer matches');
  return source.replace(before, after);
};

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
  run(process.execPath, [path.join(root, 'scripts/nsh.mjs'), 'package', ...process.argv.slice(2), '--target', 'android'], {
    env: { ...process.env, NSH_BIN: path.join(customRuntime, `bin/nsh${exe}`) },
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
