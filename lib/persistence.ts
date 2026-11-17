/** Serialize writes so slow saves can never overwrite newer edits. Retain the latest failed draft for retry. */
export function createSaveQueue(write: (text: string) => Promise<void>, onState: (state: 'saving' | 'saved' | 'error', error?: unknown) => void) {
  let pending: string | undefined;
  let running: Promise<boolean> | undefined;
  const drain = async () => {
    while (pending !== undefined) {
      const text = pending;
      pending = undefined;
      onState('saving');
      try { await write(text); }
      catch (error) {
        onState('error', error);
        // A newer explicit save must not be stranded behind an older failed write.
        if (pending !== undefined && pending !== text) continue;
        pending = text;
        return false;
      }
    }
    onState('saved');
    return true;
  };
  const start = (): Promise<boolean> => {
    if (!running && pending === undefined) return Promise.resolve(true);
    if (!running) running = drain().then((succeeded) => {
      running = undefined;
      // A second flush can arrive after drain finished but before this promise settled.
      if (succeeded && pending !== undefined) return start();
      return succeeded;
    });
    return running;
  };
  return {
    save(text: string) { pending = text; return start(); },
    retry() { return start(); },
  };
}

export const AUTOSAVE_INTERVAL_MS = 60_000;
export type SaveState = 'pending' | 'saving' | 'saved' | 'error';

/** Keep the live draft in memory; serialize it only at the deadline or an explicit save boundary. */
export function createAutosave(snapshot: () => string, write: (text: string) => Promise<void>,
  onState: (state: SaveState, error?: unknown) => void) {
  let dirty = false;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue = createSaveQueue(write, (state, error) => {
    if (state === 'error') failed = true;
    if (state === 'saved') failed = false;
    onState(state === 'saved' && dirty ? 'pending' : state, error);
  });
  const flush = () => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    if (!dirty) return queue.retry();
    // Snapshot before clearing dirty, so a serialization failure cannot discard the draft.
    let text: string;
    try { text = snapshot(); }
    catch (error) { failed = true; onState('error', error); return Promise.resolve(false); }
    dirty = false;
    return queue.save(text);
  };
  return {
    changed() {
      dirty = true;
      if (!failed) onState('pending');
      // This is a fixed deadline, not a debounce: continued typing never postpones saving.
      if (timer === undefined) timer = setTimeout(() => { timer = undefined; void flush(); }, AUTOSAVE_INTERVAL_MS);
    },
    flush,
  };
}
