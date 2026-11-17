// Use NSH's official playground compiler. Native builds continue to use the NSH CLI.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const bytes = await readFile(new URL('../.tools/nsh-playground.wasm', import.meta.url)).catch(() => { throw new Error('缺少 NSH Web 编译器。请先运行 npm run setup。'); });
if (createHash('sha256').update(bytes).digest('hex') !== 'b55ba8b235ba3734de1e50eb51b200d107988bc2ed9f9b5480797afbde11f922') throw new Error('NSH Web 编译器 SHA256 与项目锁定版本不一致。');
const module = await WebAssembly.compile(bytes);
const imports = {};
let wasm;
const decoder = new TextDecoder();
for (const entry of WebAssembly.Module.imports(module)) {
  imports[entry.module] ??= {};
  imports[entry.module][entry.name] = (...args) => {
    if (entry.name === 'date_now_ms') return Date.now();
    if (entry.name === 'now_ms') return performance.now();
    if (entry.name === 'local_offset') return -new Date().getTimezoneOffset() * 60;
    if (entry.name === 'report_panic' || entry.name === 'report_error') {
      throw new Error(decoder.decode(new Uint8Array(wasm.memory.buffer, args[0], args[1])));
    }
    throw new Error(`Compiler unexpectedly called ${entry.module}.${entry.name}`);
  };
}
wasm = (await WebAssembly.instantiate(module, imports)).exports;
export function compile(source, name) {
  const encode = (text) => {
    const bytes = new TextEncoder().encode(text);
    const ptr = wasm.nsh_alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  };
  const filename = encode(name);
  const input = encode(source);
  try {
    const ok = wasm.nsh_compile(...filename, ...input);
    const result = decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.nsh_compiled_ptr(), wasm.nsh_compiled_len()));
    if (!ok) throw new Error(result);
    return result;
  } finally {
    wasm.nsh_dealloc(...filename);
    wasm.nsh_dealloc(...input);
  }
}
