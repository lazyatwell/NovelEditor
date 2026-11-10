/** Serialize writes so slow saves can never overwrite newer edits. Retain the latest failed draft for retry. */
export function createSaveQueue(write: (text: string) => Promise<void>, onState: (state: 'saving' | 'saved' | 'error', error?: unknown) => void) {
  let pending: string | undefined;
  let running: Promise<void> | undefined;
  const drain = async () => {
    while (pending !== undefined) {
      const text = pending;
      pending = undefined;
      onState('saving');
      try { await write(text); }
      catch (error) { if (pending === undefined) pending = text; onState('error', error); return; }
    }
    onState('saved');
  };
  const start = () => {
    if (!running) running = drain().finally(() => { running = undefined; });
    return running;
  };
  return {
    save(text: string) { pending = text; return start(); },
    retry() { return start(); },
  };
}
