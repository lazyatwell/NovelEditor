// An IndexedDB transaction, rather than localStorage, owns each complete workspace write.
export function createWorkspaceDB(appId, indexedDB = globalThis.indexedDB) {
  let connection;
  const connect = () => connection ??= new Promise((resolve, reject) => {
    if (!indexedDB) { reject(new Error('当前浏览器不支持 IndexedDB，无法保存工作区。')); return; }
    let blocked = false;
    const request = indexedDB.open(`${appId}.workspace-v2`, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onerror = () => { connection = undefined; reject(request.error ?? new Error('无法打开工作区数据库。')); };
    request.onblocked = () => { blocked = true; connection = undefined; reject(new Error('工作区数据库被其他页面占用，请关闭旧页面后重试。')); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
  });
  const transact = async (text) => {
    const db = await connect();
    return new Promise((resolve, reject) => {
      const writing = text !== undefined;
      const transaction = db.transaction('workspace', writing ? 'readwrite' : 'readonly', { durability: 'strict' });
      const object = transaction.objectStore('workspace');
      const request = writing ? object.put(text, 'current') : object.get('current');
      let result = null;
      request.onsuccess = () => { result = request.result ?? null; };
      transaction.oncomplete = () => resolve(writing ? undefined : result);
      transaction.onabort = () => reject(transaction.error ?? new Error('工作区事务未完成，原保存仍保留。'));
      transaction.onerror = () => {}; // The abort event reports the final transaction result.
    });
  };
  return {
    read: () => transact(),
    // Small vault records use read-modify-write so two opening tabs share one key
    // and an older tab cannot erase a newer mobile login.
    async vaultRecord(key, update) {
      const db = await connect();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workspace', update ? 'readwrite' : 'readonly');
        const store = tx.objectStore('workspace'), read = store.get(key);
        let value;
        read.onsuccess = () => {
          const old = read.result ?? null;
          value = update ? update(old) : old;
          if (value !== old) {
            if (value === null) store.delete(key);
            else store.put(value, key);
          }
        };
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error ?? new Error('浏览器会话存储失败'));
      });
    },
    async profile({ scope, operation, generation, text }) {
      if (!/^[a-f0-9]{32}$/.test(scope) || !['read','write'].includes(operation)) throw new Error('账号存储参数无效');
      const writing = operation === 'write', db = await connect();
      if (writing && (typeof text !== 'string' || !Number.isSafeInteger(generation))) throw new Error('账号数据无效');
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workspace', writing ? 'readwrite' : 'readonly', { durability: 'strict' });
        const store = tx.objectStore('workspace'), key = 'account-' + scope, req = store.get(key);
        let result, error;
        req.onsuccess = () => {
          result = req.result ?? null;
          if (!writing) return;
          if ((result?.generation ?? 0) !== generation) {
            error = new Error('另一页面已保存此账号，请先导出本页改动，再重新打开。'); tx.abort(); return;
          }
          result = generation + 1; store.put({ generation: result, text }, key);
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(error ?? tx.error ?? new Error('账号保存失败'));
      });
    },
    async write(text) {
      if (typeof text !== 'string') throw new Error('工作区数据无效。');
      await transact(text);
      // Best effort only: refusal cannot invalidate a successfully committed transaction.
      void globalThis.navigator?.storage?.persist?.().catch(() => {});
    },
  };
}


function createSessionVault(workspace, appId) {
  const agent = globalThis.navigator;
  const mobile = agent?.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(agent?.userAgent ?? '') ||
    (agent?.platform === 'MacIntel' && agent.maxTouchPoints > 1);
  const slot = appId + '.session.v1';
  const keySlot = 'session-key-v1';
  async function key(create) {
    const saved = await workspace.vaultRecord(keySlot);
    if (saved) return saved;
    if (!create) throw new Error('浏览器登录密钥已清除，请重新登录');
    const candidate = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return workspace.vaultRecord(keySlot, previous => previous ?? candidate);
  }
  return async ({ operation, value, session }) => {
    if (operation === 'mobile') return mobile;
    const tabRecord = () => JSON.parse(sessionStorage.getItem(slot) ?? 'null');
    if (operation === 'clear') {
      if (mobile) await workspace.vaultRecord(slot, old => !session || old?.id === session ? null : old);
      else if (!session || tabRecord()?.id === session) sessionStorage.removeItem(slot);
      return null;
    }
    if (operation === 'read') {
      const saved = mobile ? await workspace.vaultRecord(slot) : tabRecord();
      if (!saved) return null;
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(saved.iv) },
        await key(false), Uint8Array.from(atob(saved.data), c => c.charCodeAt(0)));
      return new TextDecoder().decode(plain);
    }
    if (operation !== 'write' || typeof value !== 'string' || value.length > 8192)
      throw new Error('浏览器会话参数无效');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(true), new TextEncoder().encode(value));
    const saved = { id: session, iv: Array.from(iv), data: btoa(String.fromCharCode(...new Uint8Array(cipher))) };
    if (mobile) await workspace.vaultRecord(slot, () => saved);
    else sessionStorage.setItem(slot, JSON.stringify(saved));
    return null;
  };
}

export function createHost(playerOrId = 'app.noveleditor.shimo') {
  // NSH's published loader passes the player. Development and storage tests pass an app id.
  const appId = typeof playerOrId === 'string' ? playerOrId : 'app.noveleditor.shimo';
  if (typeof playerOrId !== 'string')
    globalThis.window?.addEventListener('online', () => playerOrId.hostEvent('account.online', null));
  const workspace = createWorkspaceDB(appId);
  const session = createSessionVault(workspace, appId);
  return {
    async call(name, args) {
      if (name === 'appearance.apply') {
        document.documentElement.style.backgroundColor = args.background;
        document.documentElement.style.colorScheme = args.scheme;
        const meta = document.querySelector('meta[name="theme-color"]') ?? document.head.appendChild(document.createElement('meta'));
        meta.name = 'theme-color';
        meta.content = args.background;
        return null;
      }
      if (name === 'updates.reload') { window.location.reload(); return null; }
      if (name === 'account.vault') return session(args);
      if (name === 'workspace.profile') return workspace.profile(args);
      if (name === 'account.hash') {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(args.text));
        return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
      }
      if (name === 'account.request') {
        const url = new URL(args.path, location.origin);
        if (!args.path.startsWith('/v1/') || url.origin !== location.origin || !url.pathname.startsWith('/v1/')) throw new Error('同步请求地址无效');
        const controller = new AbortController();
        const expired = new Error(args.timeoutMessage || '请求超时，请稍后重试');
        const timer = setTimeout(() => controller.abort(expired), args.timeout ?? 30000);
        try {
          const response = await fetch(url, { method: args.method, body: args.body ?? undefined, credentials: 'omit', redirect: 'error', cache: 'no-store',
            signal: controller.signal, headers: { 'Content-Type': args.method === 'PUT' ? 'text/plain;charset=utf-8' : 'application/json',
              ...(args.token ? { Authorization: 'Bearer ' + args.token } : {}) } });
          return { status: response.status, text: await response.text() };
        } catch (error) {
          if (controller.signal.aborted) throw expired;
          throw error;
        } finally { clearTimeout(timer); }
      }
      if (name === 'workspace.read') return workspace.read();
      if (name === 'workspace.write') return workspace.write(args?.text);
      if (name === 'files.save') {
        const url = URL.createObjectURL(new Blob([args.content], { type: args.mime }));
        const a = document.createElement('a');
        a.href = url; a.download = args.filename;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return args.filename;
      }
      if (name === 'files.open') {
        return new Promise((resolve, reject) => {
          const input = document.createElement('input');
          input.type = 'file'; input.accept = '.json,application/json'; input.style.display = 'none';
          input.addEventListener('cancel', () => { input.remove(); resolve(null); }, { once: true });
          input.addEventListener('change', async () => {
            try {
              const file = input.files?.[0];
              if (!file) { resolve(null); return; }
              if (file.size > 64 * 1024 * 1024) throw new Error('备份文件超过 64 MiB 的单次导入上限。');
              resolve(await file.text());
            } catch (error) { reject(error); }
            finally { input.remove(); }
          }, { once: true });
          document.body.append(input); input.click();
        });
      }
      throw new Error(`不支持的文件操作：${name}`);
    },
  };
}
