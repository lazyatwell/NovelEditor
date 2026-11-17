import { Storage } from 'nsh';
import { STORAGE_KEY } from '../lib/model.ts';
import { configureWorkspaceStorage } from '../lib/storage.ts';

// Preserve nsh/test's portable storage snapshots and failure injection for editor tests.
// Real file/IndexedDB persistence and migration have separate integration tests.
configureWorkspaceStorage({ read: () => Storage.getItem(STORAGE_KEY), write: text => Storage.setItem(STORAGE_KEY, text) });
