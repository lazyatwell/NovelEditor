import { signal } from 'nsh';
import type { TextStorage } from './file-storage.ts';
import type { Book, Workspace } from './model.ts';
import { backup, clone, id, validateWorkspace } from './model.ts';
import { deserializeWorkspace, serializeWorkspace } from './workspace-storage.ts';
import { retainWorkspaceHistory } from './history-retention.ts';
import { accountStorage, readGuestWorkspace, workspaceStorage } from './storage.ts';
import {
  contentHash,
  deviceLabel,
  isMobileSession,
  localDevice,
  readSession,
  transport,
  writeSession,
} from './account-platform.ts';
import type { Session } from './account-platform.ts';
import { ApiError, pullVersions, randomId, sendOperation } from './sync-api.ts';
import { conflictPlan, preferLocal } from './sync-conflicts.ts';
import type { BlockChoice, ConflictBlock } from './sync-conflicts.ts';
import {
  acknowledgedBase,
  canonical,
  copyBook,
  emptyShelf,
  flatten,
  guards,
  hydrate,
  objectKey,
  pending,
  previousValues,
  reconcile,
  reconcileFirstPull,
  resumeBookmark,
  safePosition,
} from './sync-model.ts';
import type { Bookmark, Profile, SavedConflict } from './sync-model.ts';

export interface ManualConflict {
  blocks: ConflictBlock[];
  submit(choices: (BlockChoice | undefined)[]): Promise<void>;
}
interface Resolution {
  conflict: SavedConflict;
  source: Workspace;
  choice: 'cloud' | 'local' | Workspace;
}
const conflictMessage = '有同步冲突，请选择处理方式';
const needsChoice = (a: Active) => a.state.conflicts.length > 0 && !a.state.flight;

interface Hooks {
  view(): Workspace;
  flush(): Promise<boolean>;
  display(value: Workspace, switching: boolean): void;
  editing(): boolean;
}
interface Active {
  session: Session;
  disk: TextStorage;
  state: Profile;
  serial: Promise<void>;
  sync?: Promise<void>;
  expired: boolean;
}
interface Device {
  id: string;
  label: string;
  seen: number;
  current: boolean;
}
function unpack(text: string) {
  return validateWorkspace(deserializeWorkspace(text));
}
function freshProfile(): Profile {
  return {
    format: 1,
    workspace: serializeWorkspace(emptyShelf()),
    base: {},
    epoch: '',
    cursor: 0,
    flight: null,
    conflicts: [],
    imported: {},
    lastSync: '',
  };
}
function restoreProfile(text: string): Profile {
  const p: Profile = JSON.parse(text);
  if (
    p.format !== 1 ||
    !p.base ||
    !Array.isArray(p.conflicts) ||
    !p.imported ||
    !Number.isSafeInteger(p.cursor)
  )
    throw new Error('账号数据格式无效，请保留本机数据。');
  return p;
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
function serial<T>(a: Active, work: () => Promise<T>): Promise<T> {
  const task = a.serial.then(work);
  a.serial = task.then(
    () => {},
    () => {},
  );
  return task;
}
async function persist(a: Active, next: Profile) {
  await a.disk.write(JSON.stringify(next));
  a.state = next;
}
const bookEqual = (a: Book, b: Book) =>
  canonical({ ...a, updatedAt: '' }) === canonical({ ...b, updatedAt: '' });

export function createAccountController(hooks: Hooks) {
  const username = signal(''),
    status = signal('本机书架'),
    syncing = signal(false),
    synced = signal(false),
    busy = signal(false),
    expired = signal(false);
  const conflicts = signal<SavedConflict[]>([]),
    confirming = signal(false),
    bookmarks = signal<Bookmark[]>([]),
    devices = signal<Device[]>([]);
  const guestBooks = signal<Book[]>([]),
    guestArchives = signal<number>(0);
  let active: Active | null = null,
    switching = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    retry = 2000;
  function publish(a: Active) {
    conflicts.set(a.state.conflicts);
    confirming.set(!!a.state.flight?.resolves);
    bookmarks.set(
      Object.entries(a.state.base)
        .filter(([key, v]) => {
          const [kind, device] = JSON.parse(key);
          return kind === 'position' && device !== a.session.device && v.value !== null;
        })
        .sort((a, b) => b[1].at - a[1].at)
        .map(([, v]) => JSON.parse(v.value!) as Bookmark),
    );
  }
  function schedule(delay: number) {
    if (timer) clearTimeout(timer);
    if (active && !active.expired && !switching && !needsChoice(active))
      timer = setTimeout(() => {
        void synchronize();
      }, delay);
  }
  async function open(s: Session, allowCreate: boolean) {
    const disk = accountStorage(s.user),
      raw = await disk.read();
    if (raw === null && !allowCreate) throw new Error('该账号的本机书架缺失，请联网重新登录。');
    const state = raw === null ? freshProfile() : restoreProfile(raw);
    if (raw === null) await disk.write(JSON.stringify(state));
    return { account: { session: s, disk, state, serial: Promise.resolve(), expired: false } as Active,
      workspace: unpack(state.workspace) };
  }
  function activate({ account: a, workspace }: Awaited<ReturnType<typeof open>>) {
    active = a;
    syncing.set(false);
    synced.set(false);
    username.set(a.session.username);
    expired.set(false);
    devices.set([]);
    guestBooks.set([]);
    guestArchives.set(0);
    publish(a);
    hooks.display(workspace, true);
    status.set(needsChoice(a) ? conflictMessage : '正在核对云端书架');
    retry = 2000;
  }
  async function restore() {
    try {
      const s = await readSession();
      if (!s) return false;
      activate(await open(s, false));
      schedule(1000);
      return true;
    } catch (e) {
      status.set('上次会话需要重新登录 · ' + message(e));
      return false;
    }
  }
  async function save(text: string) {
    const a = active;
    if (!a) {
      await workspaceStorage().write(text);
      return;
    }
    await serial(a, async () => {
      if (a !== active) throw new Error('写入时账号已切换');
      // A queued autosave can outlive a cloud merge; take the live, account-bound draft at the writer.
      const latest = serializeWorkspace(hooks.view());
      await persist(a, { ...a.state, workspace: latest });
    });
    if (a === active) {
      status.set(a.expired ? '已保存到本机 · 请重新登录' : needsChoice(a) ? conflictMessage : '已保存到本机 · 待同步');
      schedule(1800);
    }
  }
  async function authenticate(mode: 'login' | 'register', name: string, password: string, code: string) {
    if (switching) throw new Error('正在切换账号');
    switching = true;
    busy.set(true);
    try {
      if (!(await hooks.flush())) throw new Error('本机改动尚未保存，请先重试保存。');
      const device = await localDevice(),
        api = transport();
      const result = await api(
        '/v1/auth/' + mode,
        'POST',
        JSON.stringify({ username: name, password, code, device, label: deviceLabel(), mobile: await isMobileSession() }),
      );
      const s: Session = JSON.parse(result);
      if (active && s.user !== active.session.user) throw new Error('请先退出当前账号');
      if (active) await active.serial;
      const next = await open(s, true);
      // Keep a login usable on development hosts without a native secure store. Never persist plaintext.
      let remembered = true;
      try {
        await writeSession(s);
      } catch {
        remembered = false;
      }
      activate(next);
      if (!remembered) status.set('已登录 · 当前宿主仅在本次打开期间保留登录');
    } finally {
      switching = false;
      busy.set(false);
      schedule(0);
    }
  }
  async function resetPassword(password: string, code: string) {
    const a = active;
    if (!a || a.expired || switching) throw new Error('请先登录当前账号');
    switching = true;
    busy.set(true);
    try {
      if (!(await hooks.flush())) throw new Error('请先保存本机改动');
      await a.serial;
      await transport(a.session.token)('/v1/auth/reset', 'POST', JSON.stringify({ password, code }));
      a.expired = true;
      expired.set(true);
      status.set('密码已重设，请重新登录');
      await writeSession(null, a.session.session);
    } finally {
      switching = false;
      busy.set(false);
      schedule(500);
    }
  }
  async function logout() {
    const a = active;
    if (!a || switching) return;
    switching = true;
    busy.set(true);
    if (timer) clearTimeout(timer);
    try {
      if (!(await hooks.flush())) throw new Error('本机改动尚未保存，请先重试保存。');
      const guest = await readGuestWorkspace() ?? emptyShelf();
      await a.serial;
      await writeSession(null, a.session.session);
      active = null;
      syncing.set(false);
      synced.set(false);
      username.set('');
      expired.set(false);
      conflicts.set([]);
      confirming.set(false);
      bookmarks.set([]);
      devices.set([]);
      guestBooks.set([]);
      guestArchives.set(0);
      hooks.display(guest, true);
      status.set('已退出本机账号');
      void transport(a.session.token)('/v1/auth/logout', 'POST').catch(() => {
        if (!active) status.set('本机已退出 · 远端会话可在其他设备撤销');
      });
    } finally {
      switching = false;
      busy.set(false);
      schedule(500);
    }
  }
  function check(a: Active) {
    if (active !== a || switching) throw new Error('账号状态已变化');
  }
  async function download(a: Active, prev: Profile, reset = false) {
    const api = transport(a.session.token);
    try {
      const cloud = await pullVersions(
        api, reset ? {} : prev.base, reset ? '' : prev.epoch, reset ? 0 : prev.cursor,
        contentHash, !prev.fullThemeSync && !!prev.epoch,
      );
      return { cloud, reset };
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 410) throw e;
      return { cloud: await pullVersions(api, {}, '', 0, contentHash), reset: true };
    }
  }
  async function round(a: Active) {
    if (needsChoice(a)) return false;
    const api = transport(a.session.token),
      device = a.session.device,
      label = deviceLabel();
    if (!(await hooks.flush())) throw new Error('请先保存本机改稿');
    check(a);
    await serial(a, async () => {
      check(a);
      if (a.state.flight || !a.state.epoch) return;
      const source = unpack(a.state.workspace),
        changes = pending(flatten(source, a.state.base, device, label), a.state.base, device);
      if (changes.length)
        await persist(a, {
          ...a.state,
          flight: { opId: randomId(), epoch: a.state.epoch, changes, books: guards(changes, a.state.base) },
        });
    });
    const prev = a.state,
      flight = prev.flight;
    let accepted = false,
      reset = false;
    if (flight)
      try {
        await sendOperation(api, flight, contentHash);
        accepted = true;
      } catch (e) {
        if (!(e instanceof ApiError) || ![409, 410].includes(e.status)) throw e;
        reset = e.status === 410;
      }
    check(a);
    // A two-theme client may have cached the light projection of an Oriental preference.
    const refreshTheme = !prev.fullThemeSync && !!prev.epoch;
    const incoming = await download(a, prev, reset);
    const cloud = incoming.cloud;
    reset = incoming.reset;
    check(a);
    if (!flight && !reset && !refreshTheme && cloud.cursor === prev.cursor && cloud.epoch === prev.epoch) {
      return false;
    }
    await serial(a, async () => {
      for (;;) {
        check(a);
        const original = hooks.view(),
          local = serializeWorkspace(original);
        const merged = reset
          ? { workspace: hydrate(cloud.base, device), clashes: ['同步基线已重建'] }
          : prev.epoch
            ? reconcile(original, prev.base, cloud.base, device, label, accepted ? flight : null)
            : reconcileFirstPull(original, cloud.base, device, label);
        if (flight?.resolves && !accepted && !merged.clashes.length)
          merged.clashes = flight.changes.map(c => c.key);
        const blocked = merged.clashes.length > 0;
        const nextDraft = blocked ? local : serializeWorkspace(merged.workspace);
        if (
          !blocked && hooks.editing() &&
          canonical(flattenPosition(original)) !== canonical(flattenPosition(merged.workspace))
        )
          throw new Error('云端有更新，离开编辑页后核对');
        const list = a.state.conflicts.filter(c => c.id !== flight?.resolves);
        if (blocked) {
          // Keep the live manuscript editable. Only the baseline advances. No further
          // automatic push may use that baseline until the author has chosen a version.
          list.push({
            id: randomId(), when: new Date().toISOString(), draft: local, keys: merged.clashes,
            before: reset ? null : previousValues(acknowledgedBase(prev.base, accepted ? flight : null), cloud.base),
          });
        }
        const next = {
          ...a.state,
          ...cloud,
          fullThemeSync: true,
          flight: null,
          conflicts: list,
          workspace: nextDraft,
          lastSync: list.length ? a.state.lastSync : new Date().toISOString(),
        };
        await a.disk.write(JSON.stringify(next));
        if (active !== a) break;
        if (hooks.view() !== original) continue;
        a.state = next;
        publish(a);
        if (nextDraft !== local) hooks.display(merged.workspace, !prev.epoch && !original.books.length);
        break;
      }
    });
    return true;
  }
  async function synchronize(resolution?: Resolution) {
    const a = active;
    if (!a || a.expired || switching) return;
    if (a.sync) return a.sync;
    if (!resolution && needsChoice(a)) {
      synced.set(false);
      status.set(conflictMessage);
      return;
    }
    if (timer) clearTimeout(timer);
    a.sync = (async () => {
      syncing.set(true);
      try {
        if (resolution) await stageResolution(a, resolution);
        for (let i = 0; i < 3; i++) if (!(await round(a))) break;
        check(a);
        const pendingNow = !needsChoice(a) && pending(
          flatten(hooks.view(), a.state.base, a.session.device, deviceLabel()),
          a.state.base,
          a.session.device,
        ).length;
        synced.set(!pendingNow && !a.state.conflicts.length && !a.state.flight);
        status.set(
          a.state.conflicts.length
            ? conflictMessage
            : pendingNow
              ? '已保存到本机 · 待同步'
              : '已同步 · ' + new Date().toLocaleTimeString(),
        );
        retry = 2000;
        schedule(pendingNow ? 1800 : 60000);
      } catch (e) {
        if (a !== active || switching) return;
        synced.set(false);
        if (e instanceof ApiError && e.status === 401) {
          a.expired = true;
          expired.set(true);
          status.set('本机稿已保留 · 请重新登录');
          await writeSession(null, a.session.session).catch(() => {});
        } else {
          status.set('待同步 · ' + message(e));
          schedule(retry);
          retry = Math.min(300000, retry * 2);
        }
      } finally {
        a.sync = undefined;
        if (active === a) syncing.set(false);
      }
    })();
    return a.sync;
  }
  async function loadGuest() {
    const a = active;
    if (!a) return;
    const guest = await readGuestWorkspace() ?? emptyShelf();
    check(a);
    guestBooks.set(guest.books.filter((b) => !a.state.imported[objectKey('book', b.id)]));
    guestArchives.set(guest.deletedBooks.filter((h) => !a.state.imported[objectKey('archive', h.id)]).length);
    return guest;
  }
  async function editProfile(a: Active, edit: (ws: Workspace, p: Profile) => void) {
    if (!(await hooks.flush())) throw new Error('请先保存本机稿');
    await serial(a, async () => {
      for (;;) {
        check(a);
        const before = hooks.view(),
          ws = clone(before),
          next = {
            ...a.state,
            imported: { ...a.state.imported },
            conflicts: a.state.conflicts.map((c) => ({ ...c })),
          };
        edit(ws, next);
        const normalized = validateWorkspace(retainWorkspaceHistory(ws));
        next.workspace = serializeWorkspace(normalized);
        await a.disk.write(JSON.stringify(next));
        check(a);
        if (hooks.view() !== before) continue;
        a.state = next;
        synced.set(false);
        hooks.display(normalized, false);
        publish(a);
        break;
      }
    });
    status.set(needsChoice(a) ? conflictMessage : '已保存到本机 · 待同步');
    schedule(200);
  }
  async function adopt(selected: string[], archives: boolean) {
    const a = active;
    if (!a) return;
    const guest = await loadGuest();
    if (!guest) return;
    await editProfile(a, (ws, p) => {
      const empty = !ws.books.length;
      for (const b of guest.books)
        if (selected.includes(b.id) && !p.imported[objectKey('book', b.id)]) {
          const other = ws.books.find((x) => x.id === b.id);
          const book = other && !bookEqual(other, b) ? copyBook(b) : clone(b);
          if (!other || other.id !== book.id) ws.books.push(book);
          p.imported[objectKey('book', b.id)] = book.id;
        }
      if (archives)
        for (const h of guest.deletedBooks) {
          const k = objectKey('archive', h.id);
          if (p.imported[k]) continue;
          const other = ws.deletedBooks.find((x) => x.id === h.id);
          const copy = clone(h);
          if (other && canonical(other) !== canonical(h)) copy.id = id();
          if (!other || other.id !== copy.id) ws.deletedBooks.push(copy);
          p.imported[k] = copy.id;
        }
      if (empty && ws.books.length) {
        ws.theme = guest.theme;
        ws.showComments = guest.showComments;
        ws.position = safePosition(ws.books, guest.position);
      }
    });
    await loadGuest();
  }
  function resolutionSource(cid: string) {
    const a = active;
    if (!a || a.expired || switching) throw new Error('请先登录当前账号。');
    if (a.sync || a.state.flight) throw new Error('请等待上次同步完成。');
    const conflict = a.state.conflicts.find(c => c.id === cid);
    if (!conflict) throw new Error('冲突稿已处理。');
    return { a, conflict, source: hooks.view() };
  }
  function versions(a: Active, c: SavedConflict, source: Workspace) {
    return {
      local: c.before === undefined ? unpack(c.draft) : source,
      base: c.before ? hydrate({ ...a.state.base, ...c.before }, a.session.device) : undefined,
    };
  }
  function manualConflict(cid: string): ManualConflict {
    const { a, conflict, source } = resolutionSource(cid);
    const { base, local } = versions(a, conflict, source);
    const plan = conflictPlan(base, local, hydrate(a.state.base, a.session.device));
    return {
      blocks: plan.blocks,
      async submit(choices) {
        const current = resolutionSource(cid);
        if (a !== current.a || source !== current.source || conflict !== current.conflict)
          throw new Error('稿件已变化，请取消后重新核对。');
        await synchronize({ conflict, source, choice: plan.finish(choices) });
      },
    };
  }
  function resolveConflict(cid: string, choice: 'cloud' | 'local') {
    const { conflict, source } = resolutionSource(cid);
    return synchronize({ conflict, source, choice });
  }
  async function stageResolution(a: Active, { conflict, source, choice }: Resolution) {
    if (!(await hooks.flush())) throw new Error('请先保存本机稿。');
    check(a);
    const device = a.session.device;
    // A manual decision is tied to exactly the displayed revisions. The server
    // rejects stale writes atomically. Whole-version choices read the latest first.
    const fresh = typeof choice === 'string' ? await download(a, a.state) : undefined;
    const { base, cursor, epoch } = fresh?.cloud ?? a.state;
    await serial(a, async () => {
      check(a);
      if (source !== hooks.view() || !a.state.conflicts.includes(conflict) || a.state.flight)
        throw new Error('稿件已变化，请重新核对。');
      let result: Workspace;
      if (choice === 'cloud') result = hydrate(base, device);
      else if (choice === 'local') {
        const original = versions(a, conflict, source);
        result = preferLocal(fresh?.reset ? undefined : original.base, original.local, hydrate(base, device));
      } else result = choice;
      const next: Profile = {
        ...a.state, base, cursor, epoch, fullThemeSync: true, workspace: serializeWorkspace(result),
      };
      if (choice === 'cloud') {
        next.conflicts = next.conflicts.filter(c => c.id !== conflict.id);
        if (!next.conflicts.length) next.lastSync = new Date().toISOString();
      } else {
        const values = flatten(result, base, device, deviceLabel());
        const changes = pending(values, base, device);
        // Even a block resolved to its cloud value must participate in revision
        // checks. Otherwise a concurrent edit to that object could go unnoticed.
        const included = new Set(changes.map(change => change.key));
        for (const key of conflict.keys) {
          if (included.has(key) || values[key] === undefined || key === objectKey('position', device) ||
            (conflict.before && !conflict.before[key])) continue;
          changes.push({ key, base: base[key]?.rev ?? 0, value: values[key] });
          included.add(key);
        }
        if (!changes.length) {
          // A rebuilt baseline can have no conflicting live entries left.
          const key = objectKey('shelf');
          changes.push({ key, base: base[key]?.rev ?? 0, value: values[key] });
        }
        next.flight = {
          opId: randomId(), epoch, changes, books: guards(changes, base), resolves: conflict.id,
        };
      }
      await persist(a, next);
      check(a);
      hooks.display(result, false);
      publish(a);
    });
  }
  async function listDevices() {
    const a = active;
    if (!a) return;
    const list: Device[] = JSON.parse(await transport(a.session.token)('/v1/sessions'));
    check(a);
    devices.set(list);
  }
  async function revoke(sid: string) {
    const a = active;
    if (!a) return;
    if (sid === a.session.session) {
      await logout();
      return;
    }
    await transport(a.session.token)('/v1/sessions/' + encodeURIComponent(sid), 'DELETE');
    await listDevices();
  }
  return {
    username,
    status,
    syncing: () => syncing() && !expired(),
    synced: () => synced() && !expired(),
    markChanged: () => synced.set(false),
    busy,
    expired,
    conflicts,
    confirming,
    bookmarks,
    devices,
    guestBooks,
    guestArchives,
    restore,
    save,
    authenticate,
    resetPassword,
    logout,
    synchronize: () => synchronize(),
    loadGuest,
    adopt,
    resolveConflict,
    manualConflict,
    listDevices,
    revoke,
    wake: () => {
      if (active && !active.expired) schedule(100);
    },
    usingAccount: () => !!active,
    conflictBackup: (c: SavedConflict) => backup(unpack(c.draft)),
    async jump(point: Bookmark) {
      const a = active;
      if (a)
        await editProfile(a, (ws) => {
          ws.position = resumeBookmark(ws.books, point);
        });
    },
    async recover() {
      return active ? active.state.workspace : null;
    },
  };
}

function flattenPosition(ws: Workspace) {
  const p = ws.position,
    book = ws.books.find((b) => b.id === p.bookId);
  const entry =
    p.section === 'writing'
      ? book?.chapters.find((c) => c.id === p.chapterId)
      : p.section === 'ideas'
        ? book?.ideas.find((c) => c.id === p.ideaId)
        : p.section === 'characters'
          ? book?.characters.find((c) => c.id === p.characterId)
          : undefined;
  return [p.bookId, p.section, entry?.id, p.section === 'outline' ? book?.outline : entry?.doc];
}
